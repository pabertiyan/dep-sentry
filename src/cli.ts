#!/usr/bin/env node
import path from "node:path";
import { auditProject, type AuditItem } from "./audit.js";

interface Options {
  directory: string;
  format: "text" | "json";
  failOnOutdated: boolean;
}

function parseArgs(args: string[]): Options {
  let directory = process.cwd();
  let format: Options["format"] = "text";
  let failOnOutdated = false;

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--json") format = "json";
    else if (arg === "--fail-on-outdated") failOnOutdated = true;
    else if (arg === "--help" || arg === "-h") {
      printHelp();
      process.exit(0);
    } else if (arg === "--path") {
      const value = args[index + 1];
      if (!value) throw new Error("--path requires a directory");
      directory = path.resolve(value);
      index += 1;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return { directory, format, failOnOutdated };
}

function printHelp(): void {
  console.log(`depcheck-ts — audit npm dependency versions\n\nUsage: depcheck-ts [options]\n\nOptions:\n  --path <directory>   Project directory (default: current directory)\n  --json               Print machine-readable JSON\n  --fail-on-outdated   Exit with code 1 if outdated or deprecated packages are found\n  -h, --help           Show this help`);
}

function printText(items: AuditItem[]): void {
  if (items.length === 0) {
    console.log("No dependencies found in package.json.");
    return;
  }

  console.log("Dependency audit\n");
  for (const item of items) {
    const status = item.error
      ? `CHECK FAILED: ${item.error}`
      : item.deprecated
        ? `DEPRECATED: ${item.deprecated}`
        : item.status === "update-available"
          ? `UPDATE AVAILABLE → ${item.latest}`
          : item.status === "new-major-available"
            ? `NEW MAJOR AVAILABLE → ${item.latest}`
            : item.status === "unknown-range"
              ? "UNKNOWN RANGE"
              : "UP TO DATE";
    console.log(`${item.name.padEnd(32)} ${item.current.padEnd(16)} wanted ${item.wanted.padEnd(12)} ${status}`);
  }

  const updates = items.filter((item) => item.status === "update-available").length;
  const newMajors = items.filter((item) => item.status === "new-major-available").length;
  const deprecated = items.filter((item) => item.deprecated).length;
  const errors = items.filter((item) => item.error).length;
  console.log(`\n${items.length} checked · ${updates} updates available · ${newMajors} new majors · ${deprecated} deprecated · ${errors} failed to check`);
}

try {
  const options = parseArgs(process.argv.slice(2));
  const items = await auditProject(options.directory);
  if (options.format === "json") console.log(JSON.stringify({ directory: options.directory, dependencies: items }, null, 2));
  else printText(items);

  if (options.failOnOutdated && items.some((item) => item.status === "update-available" || item.deprecated)) process.exitCode = 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
