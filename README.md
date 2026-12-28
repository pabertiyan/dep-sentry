# depcheck-ts

A small CLI that checks the dependencies in a Node.js project's `package.json` and `package-lock.json` against the npm registry. It reports the resolved version (`current`), declared range (`wanted`), whether an update fits that range, and whether a newer major is available.

## Requirements

- Node.js 20 or newer
- Network access to `registry.npmjs.org`

## Usage

Run it in a project directory:

```bash
npx @pabertiyan/dep-sentry
```

Or point it at a project:

```bash
npx @pabertiyan/dep-sentry --path ./my-app
```

Example output:

```text
Dependency audit

typescript  5.9.3  wanted ^5  NEW MAJOR AVAILABLE → 7.1.2
tailwindcss 4.3.3  wanted 4.3.3  UPDATE AVAILABLE → 4.3.5

2 checked · 1 updates available · 1 new majors · 0 deprecated · 0 failed to check
```

Get JSON for scripts and CI:

```bash
npx @pabertiyan/dep-sentry --json > dependency-report.json
```

Fail CI when an update within the declared range is available or a dependency is deprecated:

```bash
npx @pabertiyan/dep-sentry --fail-on-outdated
```

The command only reads `package.json`, an optional npm `package-lock.json`, and npm registry metadata. It does not install, update, or modify packages. When a lockfile is available, `current` is the resolved version and `wanted` is the declared range. `UPDATE AVAILABLE` means a newer version fits the declared range. `NEW MAJOR AVAILABLE` means the registry's latest version is outside that range. Tags, workspace/file references, and compound ranges that cannot be evaluated are reported as `UNKNOWN RANGE`.

The current range evaluator supports common exact versions, partial versions, caret (`^`), tilde (`~`), and basic comparator ranges. More complex ranges are shown as `UNKNOWN RANGE` to avoid claiming an incorrect result.

## Development

```bash
npm install
npm run build
node dist/cli.js --path ../some-node-project
```

The installed command is `dep-sentry`.

Before publishing, add your GitHub repository URL to the `repository`, `homepage`, and `bugs` fields in `package.json`.

## License

MIT
