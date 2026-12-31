# nudge-ai-time

Zero-dependency local CLI that measures your **Claude Code** and **OpenAI Codex** coding hours straight from local JSONL session logs.

100% offline. Zero runtime dependencies. Never reads or prints your prompt text.

## Quick start

```bash
npx github:nikushiks/nudge-ai-time
```

Or install globally:

```bash
npm install -g github:nikushiks/nudge-ai-time
nudge-ai-time --today
```

Requires **Node.js 18+**.

## What it shows

```text
nudge-ai-time — Local AI Coding Time · Last 7 days (2026-12-12 to 2026-12-18)
──────────────────────────────────────────────────────────────────
Total: 11h 42m  (19 sessions, 34 active runs)
  Claude Code: 8h 15m    (71%)
  Codex:       3h 27m    (29%)

Daily Activity
  2026-12-12 Sat  ████░░░░░░░░░░░░░░░░░░░░     42m  [Claude 42m]
  2026-12-13 Sun  ██████████░░░░░░░░░░░░░░  1h 38m  [Claude 1h 12m · Codex 26m]
  2026-12-14 Mon  ██████████████████░░░░░░  2h 54m  [Claude 2h 04m · Codex 50m]
  ...

Top Projects (3 of 3)
  Project       Total   Claude    Codex  Share
  ────────────  ───────  ───────  ───────  ─────
  my-web-app    6h 18m   4h 40m   1h 38m    54%
  api-service   3h 44m   2h 25m   1h 19m    32%
  cli-tools     1h 40m   1h 10m      30m    14%

Want a calm Mac menu bar UI + app/website blocking while coding? https://nudgefocus.app/?utm_source=oss_cli
```

## CLI options

| Flag | Description |
| --- | --- |
| `--days <N>` | Look back `N` calendar days (default: `7`) |
| `--today` | Shortcut for `--days 1` |
| `--month` | Shortcut for `--days 30` |
| `--by-project` | Show all projects instead of the top 10 |
| `--json` | Emit structured JSON for scripts and dashboards |
| `--share` | Emit a clean Markdown / plain-text card ready for X, Reddit, or Slack |
| `--claude-dir <path>` | Override Claude Code logs directory (default: `~/.claude/projects`) |
| `--codex-dir <path>` | Override Codex logs directory (default: `${CODEX_HOME:-~/.codex}/sessions`) |
| `--skip-prompt-prefix <prefix>` | Exclude sessions whose prompt starts with `<prefix>` (repeatable, or set `NUDGE_SKIP_PROMPT_PREFIX`) |
| `-h`, `--help` | Show CLI help |
| `-v`, `--version` | Show package version |

## How active coding time is calculated

`nudge-ai-time` estimates time the same way as the optional time tracking in [Nudge](https://nudgefocus.app/?utm_source=oss_cli):

1. **Local JSONL scan only:** walks `~/.claude/projects` and `${CODEX_HOME:-~/.codex}/sessions` for `.jsonl` files, safely skipping symlinks, Claude Code `subagents/` sidechain transcripts (`isSidechain: true`), and malformed JSON lines.
2. **Automated run exclusion:** skips headless SDK runs (`entrypoint: "sdk-ts"` or `"sdk-py"`) and any optional prompt prefixes passed via `--skip-prompt-prefix` so background jobs do not inflate your personal coding hours.
3. **Active run clustering & wall-clock merging:** consecutive events strictly less than **10 minutes** apart are merged into one active run, with a **60-second tail** added after the final event of each run. Overlapping runs across parallel sessions are merged (interval union) so reported coding hours never exceed wall-clock time.
4. **Midnight splitting:** runs crossing local midnight are split cleanly across calendar days so daily bars add up to the exact total.
5. **Privacy by design:** project names come only from `cwd` (basename) or the encoded project directory name. Message and prompt text is never stored, returned, or printed.

## Programmatic API

```js
import { analyzeAgentTime } from "nudge-ai-time";
import { formatTerminalReport, formatShareCard } from "nudge-ai-time/format";

const report = analyzeAgentTime({ days: 7 });
console.log(formatTerminalReport(report));
```

## The Mac app from the same maker

This CLI is open source (MIT). I also make [Nudge](https://nudgefocus.app/?utm_source=oss_cli), a paid Mac app with four tools:

- **Focus:** blocks distracting apps and websites while a session runs. Its optional time tracking lists Claude Code and Codex time by project.
- **Voice:** offline dictation with six on-device models.
- **Clipboard:** searchable clipboard history with pins and Paste Stack.
- **Capture:** screenshots with solid redaction, useful for hiding keys before you share an image.

Nudge costs $12.99 once after a 7-day trial, with no card to start. It needs Apple silicon and macOS 14 or later. You do not need it to use this CLI.

Not related to nudgeformac.com, the usage coach for Claude Code and Codex.

## License

MIT — see [LICENSE](./LICENSE).
