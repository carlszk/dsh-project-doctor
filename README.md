# DSH Project Doctor

`Project Doctor` is a read-only DeepSeek Harness plugin that adds the
`project_doctor` tool. It audits the current session workspace before an agent
makes changes and returns a structured 0–100 health report.

## Checks

- unresolved Git conflicts and existing worktree changes;
- sensitive filenames accidentally tracked by Git;
- root `.gitignore` and dependency lock/checksum files;
- standard test, lint, typecheck, check, and build scripts;
- README, license, and common CI configuration;
- unusually large tracked files.

The tool reads metadata only. It never edits files, installs dependencies,
runs project scripts, or uploads repository content.

## Install locally

```powershell
dsh plugin --profile web add link:D:/path/to/dsh-project-doctor
```

Restart `dsh web`, then ask the agent to “run Project Doctor”.

## Development

```powershell
npm test
npm run check
```

## License

MIT
