#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeAgentTime, getDefaultClaudeDir, getDefaultCodexDir } from "../lib/parser.mjs";
import { formatJsonReport, formatShareCard, formatTerminalReport } from "../lib/format.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgPath = path.resolve(__dirname, "..", "package.json");
const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));

function printHelp() {
  const lines = [
    `nudge-ai-time v${pkg.version}`,
    "Track your local Claude Code & OpenAI Codex coding hours from JSONL session logs (100% offline).",
    "",
    "Usage:",
    "  nudge-ai-time [options]",
    "",
    "Options:",
    "  --days <N>            Look back N calendar days (default: 7)",
    "  --today               Shortcut for --days 1",
    "  --month               Shortcut for --days 30",
    "  --by-project          Show every project in the breakdown table",
    "  --json                Output machine-readable JSON",
    "  --share               Output a clean Markdown/plain-text summary card for X/Reddit/Slack",
    `  --claude-dir <path>            Override Claude Code projects dir (default: ${getDefaultClaudeDir()})`,
    `  --codex-dir <path>             Override Codex sessions dir (default: ${getDefaultCodexDir()})`,
    "  --skip-prompt-prefix <prefix>  Exclude sessions whose prompt starts with <prefix> (repeatable)",
    "  -h, --help                     Show this help message",
    "  -v, --version                  Show CLI version",
    "",
    "Privacy:",
    "  Reads local JSONL files only, skips symlinks, subagent sidechains, and automated SDK logs,",
    "  and never transmits or prints prompt/message bodies."
  ];
  process.stdout.write(`${lines.join("\n")}\n`);
}

function parseCliArgs(argv) {
  const options = {
    days: 7,
    byProject: false,
    json: false,
    share: false,
    claudeDir: undefined,
    codexDir: undefined,
    skipPromptPrefixes: process.env.NUDGE_SKIP_PROMPT_PREFIX
      ? [process.env.NUDGE_SKIP_PROMPT_PREFIX]
      : [],
    now: undefined,
    help: false,
    version: false
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      options.help = true;
    } else if (arg === "-v" || arg === "--version") {
      options.version = true;
    } else if (arg === "--today") {
      options.days = 1;
    } else if (arg === "--month") {
      options.days = 30;
    } else if (arg === "--by-project") {
      options.byProject = true;
    } else if (arg === "--json") {
      options.json = true;
    } else if (arg === "--share") {
      options.share = true;
    } else if (arg === "--days" || arg.startsWith("--days=")) {
      const rawVal = arg.includes("=") ? arg.slice("--days=".length) : argv[++i];
      const parsed = Number(rawVal);
      if (!rawVal || !Number.isInteger(parsed) || parsed < 1 || parsed > 3650) {
        throw new Error(`Invalid --days value "${rawVal ?? ""}". Expected an integer between 1 and 3650.`);
      }
      options.days = parsed;
    } else if (arg === "--claude-dir" || arg.startsWith("--claude-dir=")) {
      const rawVal = arg.includes("=") ? arg.slice("--claude-dir=".length) : argv[++i];
      if (!rawVal) throw new Error("Missing path after --claude-dir.");
      options.claudeDir = path.resolve(rawVal);
    } else if (arg === "--codex-dir" || arg.startsWith("--codex-dir=")) {
      const rawVal = arg.includes("=") ? arg.slice("--codex-dir=".length) : argv[++i];
      if (!rawVal) throw new Error("Missing path after --codex-dir.");
      options.codexDir = path.resolve(rawVal);
    } else if (arg === "--skip-prompt-prefix" || arg.startsWith("--skip-prompt-prefix=")) {
      const rawVal = arg.includes("=") ? arg.slice("--skip-prompt-prefix=".length) : argv[++i];
      if (!rawVal) throw new Error("Missing prefix after --skip-prompt-prefix.");
      options.skipPromptPrefixes.push(rawVal);
    } else if (arg === "--now" || arg.startsWith("--now=")) {
      const rawVal = arg.includes("=") ? arg.slice("--now=".length) : argv[++i];
      const parsedDate = new Date(rawVal);
      if (!rawVal || Number.isNaN(parsedDate.getTime())) {
        throw new Error(`Invalid --now timestamp "${rawVal ?? ""}".`);
      }
      options.now = parsedDate;
    } else {
      throw new Error(`Unknown argument: ${arg}. Run with --help to see available options.`);
    }
  }

  return options;
}

function main() {
  let options;
  try {
    options = parseCliArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`Error: ${err.message}\n`);
    process.exit(1);
  }

  if (options.help) {
    printHelp();
    process.exit(0);
  }

  if (options.version) {
    process.stdout.write(`${pkg.version}\n`);
    process.exit(0);
  }

  const report = analyzeAgentTime({
    days: options.days,
    claudeDir: options.claudeDir,
    codexDir: options.codexDir,
    skipPromptPrefixes: options.skipPromptPrefixes,
    now: options.now || new Date()
  });

  if (options.json) {
    process.stdout.write(`${formatJsonReport(report)}\n`);
  } else if (options.share) {
    process.stdout.write(`${formatShareCard(report)}\n`);
  } else {
    process.stdout.write(`${formatTerminalReport(report, { byProject: options.byProject })}\n`);
  }
}

main();
