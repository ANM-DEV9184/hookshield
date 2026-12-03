# Privacy Policy

Last updated: 3 December 2026

hookshield does not collect, store, or send any personal data.

## What hookshield does on your machine

- It runs locally, inside your own repository, as Claude Code hooks.
- It makes no network requests. There is no telemetry, analytics, tracking, or "phone home".
- It reads only what it needs to decide whether to block an action: the command or file path Claude Code is about to use, your repo's `package.json` and similar project files (to detect your stack), and its own config at `.claude/hookshield.json`.
- It never reads the contents of your `.env` files, keys, or credential files. Blocking access to them is one of its jobs.
- It writes only to your repo's `.claude/` folder (its hooks, its config, and a one-time backup of `settings.json`) and a small temporary file in your system's temp folder that records whether files changed in the current session.
- The formatters and checks it runs (for example prettier or `npm test`) are your own project's tools, run on your machine with your settings.

## Marketplaces

If you got hookshield from a marketplace such as Capafy, that marketplace's own privacy policy covers your account, purchases and downloads there. hookshield itself shares nothing with it.

## Contact

Questions or concerns: open an issue at https://github.com/ANM-DEV9184/hookshield/issues
