import { readFile } from "node:fs/promises";
import path from "node:path";

export type DependencyKind = "dependencies" | "devDependencies" | "optionalDependencies";

export interface AuditItem {
  name: string;
  /** Exact version resolved in package-lock.json, or the manifest spec when no lock entry exists. */
  current: string;
  /** Version range or tag declared in package.json. */
  wanted: string;
  latest: string | null;
  kind: DependencyKind;
  deprecated: string | null;
  status: "up-to-date" | "update-available" | "new-major-available" | "unknown-range";
  error?: string;
}

interface PackageJson {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

interface PackageLock {
  lockfileVersion?: number;
  packages?: Record<string, { version?: string }>;
  dependencies?: Record<string, { version?: string }>;
}

interface NpmPackument {
  "dist-tags"?: { latest?: string };
  versions?: Record<string, { deprecated?: string }>;
}

interface Version {
  major: number;
  minor: number;
  patch: number;
}

const sections: DependencyKind[] = ["dependencies", "devDependencies", "optionalDependencies"];

export async function auditProject(directory: string): Promise<AuditItem[]> {
  const manifestPath = path.join(directory, "package.json");
  let manifest: PackageJson;

  try {
    manifest = JSON.parse(await readFile(manifestPath, "utf8")) as PackageJson;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not read ${manifestPath}: ${reason}`);
  }

  const lock = await readPackageLock(directory);
  const dependencies = sections.flatMap((kind) =>
    Object.entries(manifest[kind] ?? {}).map(([name, wanted]) => ({
      name,
      wanted,
      current: findLockedVersion(lock, name) ?? wanted,
      kind,
    })),
  );

  return Promise.all(dependencies.map(async ({ name, current, wanted, kind }) => {
    try {
      const metadata = await fetchMetadata(name);
      const latest = metadata["dist-tags"]?.latest ?? null;
      const deprecated = metadata.versions?.[current]?.deprecated ?? null;
      return { name, current, wanted, latest, kind, deprecated, status: latest ? getUpdateStatus(wanted, current, latest) : "unknown-range" };
    } catch (error) {
      return {
        name,
        current,
        wanted,
        latest: null,
        kind,
        deprecated: null,
        status: "unknown-range",
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }));
}

async function readPackageLock(directory: string): Promise<PackageLock | null> {
  try {
    const parsed = JSON.parse(await readFile(path.join(directory, "package-lock.json"), "utf8")) as PackageLock;
    return parsed.lockfileVersion === 1 || parsed.packages || parsed.dependencies ? parsed : null;
  } catch {
    return null;
  }
}

function findLockedVersion(lock: PackageLock | null, name: string): string | null {
  if (!lock) return null;
  const packageEntry = lock.packages?.[`node_modules/${name}`]?.version;
  if (packageEntry) return packageEntry;
  const legacyEntry = lock.dependencies?.[name]?.version;
  return legacyEntry ?? null;
}

function parseVersion(value: string): Version | null {
  const match = value.trim().replace(/^v/, "").match(/^(\d+)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/i);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: match[2] && !/[x*]/i.test(match[2]) ? Number(match[2]) : 0,
    patch: match[3] && !/[x*]/i.test(match[3]) ? Number(match[3]) : 0,
  };
}

function compareVersions(left: Version, right: Version): number {
  return left.major - right.major || left.minor - right.minor || left.patch - right.patch;
}

export function getUpdateStatus(range: string, currentValue: string, latestValue: string): AuditItem["status"] {
  const current = parseVersion(currentValue);
  const latest = parseVersion(latestValue);
  if (!current || !latest) return "unknown-range";

  const trimmed = range.trim();
  if (!trimmed || /^(latest|next|beta|alpha|canary|workspace:|file:|link:|git\+|https?:)/i.test(trimmed)) return "unknown-range";
  if (trimmed.includes("||") || trimmed.includes(" - ")) return "unknown-range";

  const operator = trimmed.match(/^(\^|~|>=|>|<=|<|=)?\s*(.*)$/);
  if (!operator) return "unknown-range";
  const kind = operator[1] ?? "=";
  const base = parseVersion(operator[2]);
  if (!base) return "unknown-range";
  const comparison = compareVersions(latest, base);
  if (kind === "^") {
    const outsideUpperBound = base.major > 0
      ? latest.major > base.major
      : base.minor > 0
        ? latest.major > 0
        : latest.major > 0 || latest.minor > 0;
    if (outsideUpperBound) return "new-major-available";
    return compareVersions(latest, current) > 0 ? "update-available" : "up-to-date";
  }
  if (kind === "~") {
    if (latest.major !== base.major || latest.minor !== base.minor) return "new-major-available";
    return compareVersions(latest, current) > 0 ? "update-available" : "up-to-date";
  }
  if (kind === ">=" || kind === ">" || kind === "<=" || kind === "<") return compareVersions(latest, current) > 0 ? "update-available" : "up-to-date";

  const pieces = operator[2].split(".");
  if (pieces.some((piece) => /^(x|\*)$/i.test(piece))) return compareVersions(latest, current) > 0 ? "update-available" : "up-to-date";
  if (pieces.length < 3) {
    if (pieces.length === 1) return latest.major === base.major ? (compareVersions(latest, current) > 0 ? "update-available" : "up-to-date") : "new-major-available";
    return latest.major === base.major && latest.minor === base.minor ? (compareVersions(latest, current) > 0 ? "update-available" : "up-to-date") : "new-major-available";
  }
  if (comparison <= 0) return "up-to-date";
  if (compareVersions(latest, current) <= 0) return "up-to-date";
  return latest.major === base.major ? "update-available" : "new-major-available";
}

async function fetchMetadata(name: string): Promise<NpmPackument> {
  const encodedName = name.startsWith("@")
    ? `@${encodeURIComponent(name.slice(1)).replace("%2F", "/")}`
    : encodeURIComponent(name);
  const response = await fetch(`https://registry.npmjs.org/${encodedName}`, {
    headers: { accept: "application/vnd.npm.install-v1+json" },
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    throw new Error(`npm registry returned HTTP ${response.status}`);
  }

  return await response.json() as NpmPackument;
}
