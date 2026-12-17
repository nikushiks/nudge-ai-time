import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Maximum inactivity gap between consecutive session events to remain inside
 * the same active coding run (10 minutes, matching Nudge Focus 1.5).
 */
export const MAX_RUN_GAP_MS = 10 * 60 * 1000;

/**
 * Tail added after the last event of each active coding run (60 seconds,
 * matching Nudge Focus 1.5).
 */
export const TAIL_MS = 60 * 1000;

const MIN_VALID_EPOCH_MS = Date.UTC(2020, 0, 1);
const MAX_VALID_EPOCH_MS = Date.UTC(2100, 0, 1);
const AUTOMATED_ENTRYPOINTS = new Set(["sdk-ts", "sdk-py"]);

export function getDefaultClaudeDir() {
  return path.join(os.homedir(), ".claude", "projects");
}

export function getDefaultCodexDir() {
  const codexHome = process.env.CODEX_HOME && process.env.CODEX_HOME.trim()
    ? process.env.CODEX_HOME.trim()
    : path.join(os.homedir(), ".codex");
  return path.join(codexHome, "sessions");
}

/**
 * Format a Date as local YYYY-MM-DD.
 */
export function formatLocalDateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Parse a single timestamp candidate (ISO string or numeric epoch s/ms).
 * Returns epoch milliseconds or null if invalid.
 */
function parseTimestampValue(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    const ms = value < 1e12 ? Math.round(value * 1000) : Math.round(value);
    if (ms >= MIN_VALID_EPOCH_MS && ms <= MAX_VALID_EPOCH_MS) {
      return ms;
    }
    return null;
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    // Numeric string fallback
    if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
      return parseTimestampValue(Number(trimmed));
    }
    const parsed = Date.parse(trimmed);
    if (Number.isFinite(parsed) && parsed >= MIN_VALID_EPOCH_MS && parsed <= MAX_VALID_EPOCH_MS) {
      return parsed;
    }
  }

  return null;
}

/**
 * Extract an ISO or epoch timestamp from common Claude Code & Codex JSONL shapes.
 */
export function extractTimestampMs(record) {
  if (!record || typeof record !== "object") return null;

  const candidates = [
    record.timestamp,
    record.ts,
    record.created_at,
    record.payload?.timestamp,
    record.snapshot?.timestamp,
    record.message?.timestamp
  ];

  for (const candidate of candidates) {
    const ms = parseTimestampValue(candidate);
    if (ms !== null) return ms;
  }
  return null;
}

function normalizePromptPrefixes(prefixes) {
  if (!prefixes) return [];
  const rawList = Array.isArray(prefixes) ? prefixes : [prefixes];
  return rawList
    .filter((item) => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
}

/**
 * Inspect text fields transiently to detect user-configured automated prompt prefixes.
 * Never returns or stores message text.
 */
function containsAnyPromptPrefix(value, prefixes, depth = 0) {
  if (prefixes.length === 0 || depth > 4 || value == null) return false;
  if (typeof value === "string") {
    const trimmed = value.trimStart();
    return prefixes.some((prefix) => trimmed.startsWith(prefix));
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      if (containsAnyPromptPrefix(item, prefixes, depth + 1)) return true;
    }
    return false;
  }
  if (typeof value === "object") {
    const textKeys = ["text", "content", "prompt", "message", "input"];
    for (const key of textKeys) {
      if (key in value && containsAnyPromptPrefix(value[key], prefixes, depth + 1)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Detect automated SDK entrypoints (sdk-ts, sdk-py) or optional caller-supplied prompt prefixes.
 */
export function isAutomatedRecord(record, { skipPromptPrefixes = [] } = {}) {
  if (!record || typeof record !== "object") return false;

  const entrypoints = [
    record.entrypoint,
    record.payload?.entrypoint,
    record.metadata?.entrypoint,
    record.session?.entrypoint
  ];

  for (const ep of entrypoints) {
    if (typeof ep === "string" && AUTOMATED_ENTRYPOINTS.has(ep.trim().toLowerCase())) {
      return true;
    }
  }

  const prefixes = normalizePromptPrefixes(skipPromptPrefixes);
  if (prefixes.length > 0) {
    if (
      containsAnyPromptPrefix(record.prompt, prefixes) ||
      containsAnyPromptPrefix(record.content, prefixes) ||
      containsAnyPromptPrefix(record.message, prefixes) ||
      containsAnyPromptPrefix(record.payload, prefixes)
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Detect whether a JSONL path belongs to a Claude Code subagent sidechain directory.
 */
export function isSubagentPath(filePath) {
  if (typeof filePath !== "string" || !filePath) return false;
  return filePath.split(/[\\/]+/).includes("subagents");
}

function extractCwd(record) {
  if (!record || typeof record !== "object") return null;
  const candidates = [
    record.cwd,
    record.payload?.cwd,
    record.session?.cwd,
    record.context?.cwd,
    record.metadata?.cwd
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim().length > 0) {
      return candidate.trim();
    }
  }
  return null;
}

function sanitizeProjectLabel(raw) {
  const cleaned = String(raw || "")
    .replace(/[\x00-\x1f\x7f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "Unknown project";
  return cleaned.length > 80 ? `${cleaned.slice(0, 77)}...` : cleaned;
}

/**
 * Derive a clean project display name from cwd or encoded project folder name.
 * Never leaks raw user paths or message bodies.
 */
export function deriveProjectName({ cwd, filePath, rootDir, provider }) {
  if (cwd && typeof cwd === "string") {
    const normalized = cwd.replace(/\\/g, "/").replace(/\/+$/, "");
    if (!normalized || normalized === "/") {
      return "Root";
    }
    const homeNormalized = os.homedir().replace(/\\/g, "/").replace(/\/+$/, "");
    if (normalized === homeNormalized) {
      return "Home";
    }
    const base = path.posix.basename(normalized);
    if (base && base !== "." && base !== "..") {
      return sanitizeProjectLabel(base);
    }
  }

  if (provider === "claude" && filePath && rootDir) {
    const rel = path.relative(rootDir, filePath);
    const firstSegment = rel.split(path.sep)[0];
    if (firstSegment && !firstSegment.endsWith(".jsonl")) {
      const stripped = firstSegment.replace(/^-+/, "");
      const knownParentMatch = stripped.match(
        /^(?:Users|home)-[^-]+-(?:Documents|Desktop|Code|Projects|Developer|Development|Workspace|Workspaces|Work|Repos|Repositories|GitHub|src|dev)-(.+)$/i
      );
      if (knownParentMatch && knownParentMatch[1]) {
        return sanitizeProjectLabel(knownParentMatch[1]);
      }
      const userRootMatch = stripped.match(/^(?:Users|home)-[^-]+-(.+)$/i);
      if (userRootMatch && userRootMatch[1]) {
        return sanitizeProjectLabel(userRootMatch[1]);
      }
      if (/^(?:Users|home)-[^-]+$/i.test(stripped)) {
        return "Home";
      }
      if (stripped) {
        return sanitizeProjectLabel(stripped);
      }
    }
  }

  return provider === "codex" ? "Codex session" : "Claude session";
}

/**
 * Recursively walk a directory for .jsonl files, safely skipping all symlinks.
 */
export function walkJsonlFiles(rootDir) {
  if (!rootDir) return [];
  let rootStat;
  try {
    rootStat = fs.lstatSync(rootDir);
  } catch {
    return [];
  }
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    return [];
  }

  const results = [];
  const stack = [rootDir];

  while (stack.length > 0) {
    const current = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (entry.isSymbolicLink()) {
        continue;
      }
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        // Claude Code stores subagent sidechain transcripts under <sessionId>/subagents/.
        // Skipping them avoids double-counting sidechains as independent sessions.
        if (entry.name === "subagents") {
          continue;
        }
        stack.push(fullPath);
      } else if (entry.isFile() && entry.name.endsWith(".jsonl")) {
        results.push(fullPath);
      }
    }
  }

  results.sort();
  return results;
}

/**
 * Cluster sorted event timestamps into active runs:
 * messages strictly < maxGapMs apart join the same run; each run ends with +tailMs.
 */
export function clusterTimestamps(
  timestampsMs,
  { maxGapMs = MAX_RUN_GAP_MS, tailMs = TAIL_MS } = {}
) {
  if (!Array.isArray(timestampsMs) || timestampsMs.length === 0) {
    return [];
  }

  const sorted = [...timestampsMs]
    .filter((t) => typeof t === "number" && Number.isFinite(t))
    .sort((a, b) => a - b);

  if (sorted.length === 0) return [];

  const runs = [];
  let runStart = sorted[0];
  let runLast = sorted[0];
  let eventCount = 1;

  for (let i = 1; i < sorted.length; i += 1) {
    const ts = sorted[i];
    if (ts - runLast < maxGapMs) {
      runLast = ts;
      eventCount += 1;
    } else {
      const endMs = runLast + tailMs;
      runs.push({
        startMs: runStart,
        endMs,
        durationMs: endMs - runStart,
        eventCount
      });
      runStart = ts;
      runLast = ts;
      eventCount = 1;
    }
  }

  const finalEndMs = runLast + tailMs;
  runs.push({
    startMs: runStart,
    endMs: finalEndMs,
    durationMs: finalEndMs - runStart,
    eventCount
  });

  return runs;
}

/**
 * Merge overlapping or adjacent [startMs, endMs] intervals into disjoint wall-clock spans.
 */
export function mergeIntervals(intervals) {
  if (!Array.isArray(intervals) || intervals.length === 0) return [];
  const valid = intervals
    .filter(
      (iv) =>
        iv &&
        typeof iv.startMs === "number" &&
        typeof iv.endMs === "number" &&
        Number.isFinite(iv.startMs) &&
        Number.isFinite(iv.endMs) &&
        iv.endMs > iv.startMs
    )
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);

  if (valid.length === 0) return [];

  const merged = [{ startMs: valid[0].startMs, endMs: valid[0].endMs }];
  for (let i = 1; i < valid.length; i += 1) {
    const curr = valid[i];
    const last = merged[merged.length - 1];
    if (curr.startMs <= last.endMs) {
      if (curr.endMs > last.endMs) {
        last.endMs = curr.endMs;
      }
    } else {
      merged.push({ startMs: curr.startMs, endMs: curr.endMs });
    }
  }
  return merged;
}

/**
 * Sum the union duration of possibly overlapping [startMs, endMs] intervals.
 */
export function sumIntervalsMs(intervals) {
  return mergeIntervals(intervals).reduce((sum, iv) => sum + (iv.endMs - iv.startMs), 0);
}

/**
 * Parse a single JSONL session file.
 */
export function parseSessionFile(
  filePath,
  { provider, rootDir, maxGapMs = MAX_RUN_GAP_MS, tailMs = TAIL_MS, skipPromptPrefixes = [] }
) {
  if (isSubagentPath(filePath)) {
    return { skippedAutomated: false, malformedLines: 0, runs: [], project: null };
  }

  let content;
  try {
    const st = fs.lstatSync(filePath);
    if (st.isSymbolicLink() || !st.isFile()) {
      return { skippedAutomated: false, malformedLines: 0, runs: [], project: null };
    }
    content = fs.readFileSync(filePath, "utf8");
  } catch {
    return { skippedAutomated: false, malformedLines: 0, runs: [], project: null };
  }

  const lines = content.split(/\r?\n/);
  const timestamps = [];
  let cwd = null;
  let malformedLines = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    let record;
    try {
      record = JSON.parse(line);
    } catch {
      malformedLines += 1;
      continue;
    }

    if (!record || typeof record !== "object") {
      malformedLines += 1;
      continue;
    }

    if (isAutomatedRecord(record, { skipPromptPrefixes })) {
      return {
        skippedAutomated: true,
        malformedLines,
        runs: [],
        project: null
      };
    }

    if (record.isSidechain === true) {
      continue;
    }

    if (!cwd) {
      cwd = extractCwd(record);
    }

    const ts = extractTimestampMs(record);
    if (ts !== null) {
      timestamps.push(ts);
    }
  }

  const runs = clusterTimestamps(timestamps, { maxGapMs, tailMs });
  const project = deriveProjectName({ cwd, filePath, rootDir, provider });

  return {
    skippedAutomated: false,
    malformedLines,
    runs,
    project
  };
}

/**
 * Split a clipped [startMs, endMs] run across local calendar day boundaries.
 */
function splitRunByLocalDay(startMs, endMs) {
  const segments = [];
  let cursor = startMs;

  while (cursor < endMs) {
    const d = new Date(cursor);
    const nextMidnight = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 0, 0).getTime();
    const segmentEnd = Math.min(endMs, nextMidnight);
    const durationMs = segmentEnd - cursor;
    if (durationMs > 0) {
      segments.push({
        date: formatLocalDateKey(d),
        startMs: cursor,
        endMs: segmentEnd,
        durationMs
      });
    }
    cursor = segmentEnd;
  }

  return segments;
}

/**
 * Analyze local Claude Code and Codex JSONL logs across the last N calendar days.
 * Overlapping runs across parallel sessions are merged (union) so reported coding
 * time never exceeds wall-clock time.
 */
export function analyzeAgentTime({
  days = 7,
  claudeDir = getDefaultClaudeDir(),
  codexDir = getDefaultCodexDir(),
  now = new Date(),
  maxGapMs = MAX_RUN_GAP_MS,
  tailMs = TAIL_MS,
  skipPromptPrefixes = []
} = {}) {
  const safeDays = Math.max(1, Math.min(3650, Math.floor(Number(days) || 7)));
  const nowDate = now instanceof Date ? now : new Date(now);
  const todayStart = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate(), 0, 0, 0, 0);
  const windowStart = new Date(
    todayStart.getFullYear(),
    todayStart.getMonth(),
    todayStart.getDate() - (safeDays - 1),
    0,
    0,
    0,
    0
  );
  const windowEnd = new Date(
    todayStart.getFullYear(),
    todayStart.getMonth(),
    todayStart.getDate() + 1,
    0,
    0,
    0,
    0
  );

  const windowStartMs = windowStart.getTime();
  const windowEndMs = windowEnd.getTime();
  const normalizedPrefixes = normalizePromptPrefixes(skipPromptPrefixes);

  const dailyBuckets = new Map();
  for (let i = 0; i < safeDays; i += 1) {
    const dayDate = new Date(
      windowStart.getFullYear(),
      windowStart.getMonth(),
      windowStart.getDate() + i,
      0,
      0,
      0,
      0
    );
    const key = formatLocalDateKey(dayDate);
    dailyBuckets.set(key, {
      date: key,
      allIntervals: [],
      claudeIntervals: [],
      codexIntervals: [],
      runCount: 0
    });
  }

  const projectBuckets = new Map();
  const allIntervals = [];
  const providerIntervals = {
    claude: [],
    codex: []
  };
  const byProvider = {
    claude: { durationMs: 0, sessionCount: 0, runCount: 0 },
    codex: { durationMs: 0, sessionCount: 0, runCount: 0 }
  };
  const stats = {
    filesScanned: 0,
    filesSkippedAutomated: 0,
    malformedLinesSkipped: 0
  };

  const sources = [
    { provider: "claude", rootDir: claudeDir },
    { provider: "codex", rootDir: codexDir }
  ];

  for (const { provider, rootDir } of sources) {
    const files = walkJsonlFiles(rootDir);
    for (const filePath of files) {
      stats.filesScanned += 1;
      const parsed = parseSessionFile(filePath, {
        provider,
        rootDir,
        maxGapMs,
        tailMs,
        skipPromptPrefixes: normalizedPrefixes
      });
      stats.malformedLinesSkipped += parsed.malformedLines;

      if (parsed.skippedAutomated) {
        stats.filesSkippedAutomated += 1;
        continue;
      }

      if (parsed.runs.length === 0) continue;

      const sessionIntervals = [];
      let sessionRunsInWindow = 0;

      for (const run of parsed.runs) {
        const clippedStart = Math.max(run.startMs, windowStartMs);
        const clippedEnd = Math.min(run.endMs, windowEndMs);
        if (clippedEnd <= clippedStart) continue;

        const interval = { startMs: clippedStart, endMs: clippedEnd };
        sessionIntervals.push(interval);
        allIntervals.push(interval);
        providerIntervals[provider].push(interval);
        sessionRunsInWindow += 1;

        const segments = splitRunByLocalDay(clippedStart, clippedEnd);
        for (const seg of segments) {
          const bucket = dailyBuckets.get(seg.date);
          if (!bucket) continue;
          const dayInterval = { startMs: seg.startMs, endMs: seg.endMs };
          bucket.allIntervals.push(dayInterval);
          if (provider === "claude") {
            bucket.claudeIntervals.push(dayInterval);
          } else {
            bucket.codexIntervals.push(dayInterval);
          }
        }
        // Count the run on the day it started inside the window
        if (segments.length > 0) {
          const startBucket = dailyBuckets.get(segments[0].date);
          if (startBucket) startBucket.runCount += 1;
        }
      }

      if (sessionIntervals.length > 0) {
        byProvider[provider].sessionCount += 1;
        byProvider[provider].runCount += sessionRunsInWindow;

        const projectKey = parsed.project || (provider === "codex" ? "Codex session" : "Claude session");
        let proj = projectBuckets.get(projectKey);
        if (!proj) {
          proj = {
            name: projectKey,
            allIntervals: [],
            claudeIntervals: [],
            codexIntervals: [],
            sessionCount: 0,
            runCount: 0
          };
          projectBuckets.set(projectKey, proj);
        }
        proj.allIntervals.push(...sessionIntervals);
        if (provider === "claude") {
          proj.claudeIntervals.push(...sessionIntervals);
        } else {
          proj.codexIntervals.push(...sessionIntervals);
        }
        proj.sessionCount += 1;
        proj.runCount += sessionRunsInWindow;
      }
    }
  }

  byProvider.claude.durationMs = sumIntervalsMs(providerIntervals.claude);
  byProvider.codex.durationMs = sumIntervalsMs(providerIntervals.codex);

  const daily = Array.from(dailyBuckets.values()).map((bucket) => ({
    date: bucket.date,
    totalMs: sumIntervalsMs(bucket.allIntervals),
    claudeMs: sumIntervalsMs(bucket.claudeIntervals),
    codexMs: sumIntervalsMs(bucket.codexIntervals),
    runCount: bucket.runCount
  }));

  const projects = Array.from(projectBuckets.values())
    .map((proj) => ({
      name: proj.name,
      totalMs: sumIntervalsMs(proj.allIntervals),
      claudeMs: sumIntervalsMs(proj.claudeIntervals),
      codexMs: sumIntervalsMs(proj.codexIntervals),
      sessionCount: proj.sessionCount,
      runCount: proj.runCount
    }))
    .sort((a, b) => b.totalMs - a.totalMs || a.name.localeCompare(b.name));

  const claudeMs = byProvider.claude.durationMs;
  const codexMs = byProvider.codex.durationMs;
  const totalMs = sumIntervalsMs(allIntervals);
  const sessionCount = byProvider.claude.sessionCount + byProvider.codex.sessionCount;
  const runCount = byProvider.claude.runCount + byProvider.codex.runCount;

  return {
    generatedAt: nowDate.toISOString(),
    window: {
      days: safeDays,
      startDate: formatLocalDateKey(windowStart),
      endDate: formatLocalDateKey(todayStart),
      startMs: windowStartMs,
      endMs: windowEndMs
    },
    totals: {
      totalMs,
      claudeMs,
      codexMs,
      sessionCount,
      runCount
    },
    byProvider,
    daily,
    projects,
    stats
  };
}
