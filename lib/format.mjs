export const NUDGE_FOOTER_LINE =
  "Want a calm Mac menu bar UI + app/website blocking while coding? https://nudgefocus.app/?utm_source=oss_cli";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function formatDuration(ms) {
  const safeMs = Math.max(0, Math.round(Number(ms) || 0));
  const totalSeconds = Math.round(safeMs / 1000);
  if (totalSeconds === 0) return "0m";
  if (totalSeconds < 60) return `${totalSeconds}s`;

  const totalMinutes = Math.round(safeMs / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${String(minutes).padStart(2, "0")}m`;
}

function formatPct(part, total) {
  if (!total || total <= 0) return "0%";
  return `${Math.round((part / total) * 100)}%`;
}

function weekdayForDateKey(dateKey) {
  const [y, m, d] = dateKey.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return WEEKDAYS[date.getDay()] || "";
}

function renderBar(valueMs, maxMs, width = 24) {
  if (maxMs <= 0 || valueMs <= 0) {
    return "░".repeat(width);
  }
  const filled = Math.max(1, Math.min(width, Math.round((valueMs / maxMs) * width)));
  return "█".repeat(filled) + "░".repeat(width - filled);
}

function padRight(text, len) {
  const str = String(text);
  return str.length >= len ? str : str + " ".repeat(len - str.length);
}

function padLeft(text, len) {
  const str = String(text);
  return str.length >= len ? str : " ".repeat(len - str.length) + str;
}

function truncate(text, maxLen) {
  const str = String(text);
  if (str.length <= maxLen) return str;
  return `${str.slice(0, Math.max(1, maxLen - 1))}…`;
}

/**
 * Render the crisp terminal report with Unicode daily bars, provider split,
 * and top projects table.
 */
export function formatTerminalReport(report, { byProject = false, maxProjects = 10 } = {}) {
  const lines = [];
  const { window, totals, daily, projects } = report;

  const rangeLabel = window.days === 1
    ? `Today (${window.endDate})`
    : `Last ${window.days} days (${window.startDate} to ${window.endDate})`;

  lines.push(`nudge-ai-time — Local AI Coding Time · ${rangeLabel}`);
  lines.push("─".repeat(66));

  if (totals.totalMs === 0) {
    lines.push("No local Claude Code or Codex coding sessions found in this window.");
    lines.push("Checked local JSONL logs only (100% offline, nothing uploaded).");
    lines.push("");
    lines.push(NUDGE_FOOTER_LINE);
    return lines.join("\n");
  }

  const providerSumMs = totals.claudeMs + totals.codexMs;
  lines.push(
    `Total: ${formatDuration(totals.totalMs)}  ` +
      `(${totals.sessionCount} ${totals.sessionCount === 1 ? "session" : "sessions"}, ` +
      `${totals.runCount} active ${totals.runCount === 1 ? "run" : "runs"})`
  );
  lines.push(
    `  Claude Code: ${padRight(formatDuration(totals.claudeMs), 9)} (${formatPct(totals.claudeMs, providerSumMs)})`
  );
  lines.push(
    `  Codex:       ${padRight(formatDuration(totals.codexMs), 9)} (${formatPct(totals.codexMs, providerSumMs)})`
  );

  // Daily breakdown (show all days for <= 14 days, or active/recent summary for 30d+)
  const maxDayMs = daily.reduce((max, d) => Math.max(max, d.totalMs), 0);
  const daysToShow = daily.length > 14 ? daily.filter((d) => d.totalMs > 0) : daily;

  lines.push("");
  lines.push(daily.length > 14 ? "Active Days" : "Daily Activity");
  if (daysToShow.length === 0) {
    lines.push("  (no activity)");
  } else {
    for (const day of daysToShow) {
      const wd = weekdayForDateKey(day.date);
      const bar = renderBar(day.totalMs, maxDayMs, 24);
      const dur = padLeft(formatDuration(day.totalMs), 7);
      const splitParts = [];
      if (day.claudeMs > 0) splitParts.push(`Claude ${formatDuration(day.claudeMs)}`);
      if (day.codexMs > 0) splitParts.push(`Codex ${formatDuration(day.codexMs)}`);
      const splitSuffix = splitParts.length > 0 ? `  [${splitParts.join(" · ")}]` : "";
      lines.push(`  ${day.date} ${wd}  ${bar}  ${dur}${splitSuffix}`);
    }
  }

  // Projects table
  const limit = byProject ? projects.length : Math.min(maxProjects, projects.length);
  const shownProjects = projects.slice(0, limit);

  lines.push("");
  lines.push(byProject ? `All Projects (${projects.length})` : `Top Projects (${shownProjects.length} of ${projects.length})`);

  const nameWidth = Math.min(
    32,
    Math.max(12, ...shownProjects.map((p) => p.name.length))
  );
  lines.push(
    `  ${padRight("Project", nameWidth)}  ${padLeft("Total", 7)}  ${padLeft("Claude", 7)}  ${padLeft("Codex", 7)}  ${padLeft("Share", 5)}`
  );
  lines.push(
    `  ${"─".repeat(nameWidth)}  ${"─".repeat(7)}  ${"─".repeat(7)}  ${"─".repeat(7)}  ${"─".repeat(5)}`
  );

  const projectSumMs = projects.reduce((sum, p) => sum + p.totalMs, 0);
  for (const proj of shownProjects) {
    lines.push(
      `  ${padRight(truncate(proj.name, nameWidth), nameWidth)}  ` +
        `${padLeft(formatDuration(proj.totalMs), 7)}  ` +
        `${padLeft(formatDuration(proj.claudeMs), 7)}  ` +
        `${padLeft(formatDuration(proj.codexMs), 7)}  ` +
        `${padLeft(formatPct(proj.totalMs, projectSumMs), 5)}`
    );
  }

  if (!byProject && projects.length > shownProjects.length) {
    lines.push(`  … and ${projects.length - shownProjects.length} more (run with --by-project to show all)`);
  }

  lines.push("");
  lines.push(NUDGE_FOOTER_LINE);
  return lines.join("\n");
}

/**
 * Render clean plain-text / Markdown summary card ready to paste into X, Reddit, or Slack.
 */
export function formatShareCard(report) {
  const { window, totals, daily, projects } = report;
  const heading = window.days === 1
    ? `AI Coding Time — Today (${window.endDate})`
    : `AI Coding Time — Last ${window.days} Days (${window.startDate} to ${window.endDate})`;

  const providerSumMs = totals.claudeMs + totals.codexMs;
  const lines = [
    `**${heading}**`,
    `Total: **${formatDuration(totals.totalMs)}** · Claude Code ${formatDuration(totals.claudeMs)} (${formatPct(totals.claudeMs, providerSumMs)}) · Codex ${formatDuration(totals.codexMs)} (${formatPct(totals.codexMs, providerSumMs)})`
  ];

  const activeDays = daily.filter((d) => d.totalMs > 0);
  if (activeDays.length > 0) {
    const maxDayMs = activeDays.reduce((max, d) => Math.max(max, d.totalMs), 0);
    const sparkBlocks = ["▁", "▂", "▃", "▄", "▅", "▆", "▇", "█"];
    const spark = daily
      .map((d) => {
        if (d.totalMs <= 0) return "·";
        const idx = Math.min(
          sparkBlocks.length - 1,
          Math.floor((d.totalMs / maxDayMs) * (sparkBlocks.length - 1))
        );
        return sparkBlocks[idx];
      })
      .join("");
    lines.push(`Daily: \`${spark}\` (${activeDays.length}/${window.days} active days)`);
  }

  if (projects.length > 0) {
    const top = projects
      .slice(0, 5)
      .map((p) => `${p.name} (${formatDuration(p.totalMs)})`)
      .join(", ");
    lines.push(`Top projects: ${top}`);
  }

  lines.push("Measured 100% locally via `npx github:nikushiks/nudge-ai-time` (zero cloud, zero telemetry).");
  lines.push(NUDGE_FOOTER_LINE);
  return lines.join("\n");
}

/**
 * Render structured JSON output for scripts and dashboards.
 */
export function formatJsonReport(report) {
  return JSON.stringify(
    {
      ...report,
      formatted: {
        total: formatDuration(report.totals.totalMs),
        claude: formatDuration(report.totals.claudeMs),
        codex: formatDuration(report.totals.codexMs)
      }
    },
    null,
    2
  );
}
