// Commits and pushes what the running app and the daily refresh write to
// data/, so git stays a backup and the Pages site stops drifting behind this
// Mac. See docs/briefs/13-auto-commit-data.md.
//
// Two launch agents write watches.json and neither commits: the dev server the
// phone edits over Tailscale, and enrich-watches.mjs --refresh at 07:00. The
// missing step was never the push — nothing made the commit.
//
// Four rules shape every decision below, each because the opposite is the way
// an unattended committer destroys a day's data:
//
//   1. Data only. Staging is by pathspec, never `git add -a`, and a staged
//      change outside those paths aborts the run instead of riding along.
//   2. The audits gate exactly the bytes committed. The files are hashed
//      before and after the audits run; a write that lands in between aborts
//      the run rather than slipping in ungated.
//   3. Conflicts are never resolved here. Rebase only onto a clean tree, and
//      no force-push, reset or stash at any point — this working tree
//      regularly holds the only copy of a morning's price moves.
//   4. Only on main, the sole publishing branch, and never mid-rebase.
import { execFile } from "node:child_process";
import { access, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const PUBLISHING_BRANCH = "main";

// What this script is allowed to commit. public/listings holds the photos a
// published sale listing points at, written beside the listing itself.
const DATA_PATHSPECS = ["data", "public/listings"];

// Git-ignored today. Asserted anyway: a .gitignore edit must not be the only
// thing standing between seller-private data and a public repo.
const PRIVATE_PATHS = ["data/private.json", "data/listing-drafts/", "data/notify-state.json"];

// The documented data gate, run through npm so this list can't drift from
// package.json. `lint` and `build` are deliberately absent: no code changes.
const GATES = ["validate:data", "audit:data", "audit:calibers"];

const WATCHES_FILE = "data/watches.json";
const ALERTS_FILE = "data/alerts.json";

// A refresh run moves these and nothing else. Separating them from real edits
// keeps the commit subject honest about what a morning actually changed.
const PRICE_SHAPED_FIELDS = new Set(["price", "priceUpdatedAt", "priceHistory", "links"]);

const IN_PROGRESS_FILES = ["rebase-merge", "rebase-apply", "MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD"];

export function parseArgs(args) {
  const options = { dry: false, push: true, quiet: false };
  for (const arg of args) {
    if (arg === "--dry") options.dry = true;
    else if (arg === "--no-push") options.push = false;
    else if (arg === "--quiet") options.quiet = true;
    else throw new Error(`Unknown option: ${arg}. Usage: commit-data.mjs [--dry] [--no-push] [--quiet]`);
  }
  return options;
}

/** git runner. Returns trimmed stdout; `allowFailure` returns the code instead. */
export function makeGit(cwd) {
  return async function git(args, { allowFailure = false } = {}) {
    try {
      const { stdout } = await execFileAsync("git", args, { cwd, maxBuffer: 64 * 1024 * 1024 });
      return allowFailure ? { code: 0, stdout } : stdout.replace(/\n$/, "");
    } catch (error) {
      if (allowFailure) return { code: error.code ?? 1, stdout: error.stdout ?? "", stderr: error.stderr ?? "" };
      throw new Error(`git ${args.join(" ")} failed: ${(error.stderr || error.message).trim()}`);
    }
  };
}

/**
 * Parse `git status --porcelain -z`. Renames and copies emit the destination
 * and then the source as separate NUL-terminated fields; both are reported, so
 * a watch photo moved out of public/listings still counts as a data change.
 */
export function parsePorcelain(output) {
  const fields = output.split("\0").filter((field) => field.length > 0);
  const entries = [];
  for (let i = 0; i < fields.length; i += 1) {
    const field = fields[i];
    const status = field.slice(0, 2);
    const path = field.slice(3);
    entries.push({ status, path });
    if (status[0] === "R" || status[0] === "C") {
      const source = fields[i + 1];
      i += 1;
      if (source) entries.push({ status, path: source });
    }
  }
  return entries;
}

export function isDataPath(path) {
  return DATA_PATHSPECS.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

export function classifyPaths(paths) {
  const data = [];
  const other = [];
  for (const path of paths) (isDataPath(path) ? data : other).push(path);
  return { data: [...new Set(data)].sort(), other: [...new Set(other)].sort() };
}

/** Key order is not information: the in-app forms rewrite the whole file. */
export function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function watchLabel(watch) {
  return [watch?.brand, watch?.model].filter(Boolean).join(" ").trim() || watch?.id || "(unnamed)";
}

/**
 * Compare two watch collections by id, semantically. A watch whose only moved
 * fields are price-shaped is a refresh result, not an edit — CLAUDE.md's rule
 * that this file must be diffed field by field rather than by raw patch.
 */
export function summarizeWatchChanges(before, after) {
  const beforeById = new Map((before ?? []).map((watch) => [watch.id, watch]));
  const afterById = new Map((after ?? []).map((watch) => [watch.id, watch]));
  const summary = { added: [], removed: [], priceMoves: [], edits: [] };

  for (const [id, watch] of afterById) {
    const previous = beforeById.get(id);
    if (!previous) {
      summary.added.push({ id, label: watchLabel(watch), fields: [] });
      continue;
    }
    const fields = [...new Set([...Object.keys(previous), ...Object.keys(watch)])]
      .filter((key) => stableStringify(previous[key]) !== stableStringify(watch[key]))
      .sort();
    if (!fields.length) continue;
    const entry = { id, label: watchLabel(watch), fields };
    if (fields.every((field) => PRICE_SHAPED_FIELDS.has(field))) summary.priceMoves.push(entry);
    else summary.edits.push(entry);
  }

  for (const [id, watch] of beforeById) {
    if (!afterById.has(id)) summary.removed.push({ id, label: watchLabel(watch), fields: [] });
  }
  return summary;
}

function plural(count, noun) {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

export function buildCommitMessage({ watchSummary, newAlerts = 0, files = [] }) {
  const parts = [];
  if (watchSummary) {
    if (watchSummary.priceMoves.length) parts.push(plural(watchSummary.priceMoves.length, "price move"));
    if (watchSummary.edits.length) parts.push(plural(watchSummary.edits.length, "edit"));
    if (watchSummary.added.length) parts.push(`${watchSummary.added.length} added`);
    if (watchSummary.removed.length) parts.push(`${watchSummary.removed.length} removed`);
  }
  if (newAlerts > 0) parts.push(plural(newAlerts, "alert"));

  // Nothing countable moved (scoring benchmarks, seller.json, listing photos):
  // name the files instead of claiming a change that isn't there.
  const other = files.filter((file) => file !== WATCHES_FILE && file !== ALERTS_FILE);
  if (!parts.length) parts.push(other.length ? other.join(", ") : "no counted changes");

  const lines = [];
  for (const entry of watchSummary?.added ?? []) lines.push(`+ ${entry.label}`);
  for (const entry of watchSummary?.removed ?? []) lines.push(`- ${entry.label}`);
  for (const entry of (watchSummary?.edits ?? []).slice(0, 8)) lines.push(`~ ${entry.label}: ${entry.fields.join(", ")}`);
  const hiddenEdits = Math.max(0, (watchSummary?.edits.length ?? 0) - 8);
  if (hiddenEdits) lines.push(`~ and ${plural(hiddenEdits, "further edit")}`);
  if (watchSummary?.priceMoves.length) lines.push(`price moves: ${watchSummary.priceMoves.map((entry) => entry.label).slice(0, 12).join(", ")}${watchSummary.priceMoves.length > 12 ? ", …" : ""}`);
  if (other.length) lines.push(`files: ${other.join(", ")}`);
  lines.push("", "Committed by the com.webgency.watch-researcher.commit launch agent (scripts/commit-data.mjs).");

  return { subject: `data: auto-sync (${parts.join(", ")})`, body: lines.join("\n") };
}

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function defaultGateRunner(cwd) {
  return async function runGate(script) {
    try {
      const { stdout } = await execFileAsync("npm", ["run", "--silent", script], { cwd, maxBuffer: 32 * 1024 * 1024 });
      return { ok: true, output: stdout };
    } catch (error) {
      return { ok: false, output: `${error.stdout ?? ""}${error.stderr ?? ""}`.trim() || error.message };
    }
  };
}

async function readJsonAt(git, ref, file) {
  const result = await git(["show", `${ref}:${file}`], { allowFailure: true });
  if (result.code !== 0) return undefined;
  try {
    return JSON.parse(result.stdout);
  } catch {
    return undefined;
  }
}

function countAlerts(value) {
  return Array.isArray(value?.events) ? value.events.length : 0;
}

/** One line per outcome, for a log nobody reads until something looks wrong. */
export function summaryLine(result) {
  if (result.reason === "dry run") return `dry run: would commit ${result.subject}`;
  if (result.committed && result.pushed) return `committed ${result.sha} and pushed to ${PUBLISHING_BRANCH}: ${result.subject}`;
  if (result.committed) return `committed ${result.sha} but did not push: ${result.reason}`;
  if (!result.ok) return `aborted: ${result.reason}`;
  return `nothing to do: ${result.reason}`;
}

/** One pass: find data changes, gate them, commit, push. */
async function pass(options, dependencies) {
  const cwd = dependencies.cwd ?? REPO_ROOT;
  const logger = dependencies.logger ?? console;
  const git = dependencies.git ?? makeGit(cwd);
  const runGate = dependencies.runGate ?? defaultGateRunner(cwd);

  const note = (message) => {
    if (!options.quiet) logger.log(message);
  };
  // Neither of these logs: every outcome is reported once, by run() below.
  const skip = (reason) => ({ ok: true, committed: false, pushed: false, reason });
  const stop = (reason, detail) => ({ ok: false, committed: false, pushed: false, reason, detail });

  const branch = await git(["rev-parse", "--abbrev-ref", "HEAD"]);
  if (branch !== PUBLISHING_BRANCH) {
    return skip(`on ${branch}, not ${PUBLISHING_BRANCH} (the only branch that publishes)`);
  }

  const gitDir = resolve(cwd, await git(["rev-parse", "--git-dir"]));
  for (const marker of IN_PROGRESS_FILES) {
    if (await exists(join(gitDir, marker))) return skip(`a ${marker} is in progress`);
  }

  // A code change already in the index would be swept into the commit below.
  const alreadyStaged = classifyPaths((await git(["diff", "--cached", "--name-only", "-z"])).split("\0").filter(Boolean));
  if (alreadyStaged.other.length) {
    return stop(`${alreadyStaged.other.length} staged change(s) outside the data paths: ${alreadyStaged.other.join(", ")}`);
  }

  const status = classifyPaths(parsePorcelain(await git(["status", "--porcelain", "-z"])).map((entry) => entry.path));
  if (!status.data.length) return skip("no data changes");

  const leaked = status.data.filter((path) => PRIVATE_PATHS.some((p) => path === p || path.startsWith(p)));
  if (leaked.length) return stop(`private data is tracked and would be committed: ${leaked.join(", ")}`);

  note(`${status.data.length} data path(s) changed: ${status.data.join(", ")}`);
  if (status.other.length) note(`Leaving ${status.other.length} non-data change(s) alone: ${status.other.join(", ")}`);

  // Hash before and after the gate so the audits cover exactly what gets
  // committed. The app writes atomically (tmp + rename), so a hash is never
  // of a half-written file — but a whole new write can still land mid-gate.
  const hashOf = async (paths) => {
    const entries = await Promise.all(paths.map(async (path) => {
      if (!(await exists(resolve(cwd, path)))) return [path, "(deleted)"];
      return [path, await git(["hash-object", "--", path])];
    }));
    return new Map(entries);
  };
  const hashesBefore = await hashOf(status.data);

  for (const gate of GATES) {
    const result = await runGate(gate);
    if (!result.ok) return stop(`${gate} failed, so nothing was committed`, result.output);
    note(`${gate}: ok`);
  }

  const hashesAfter = await hashOf(status.data);
  for (const [path, hash] of hashesBefore) {
    if (hashesAfter.get(path) !== hash) {
      return skip(`${path} changed while the audits ran; the next run will take it`);
    }
  }
  const appeared = [...hashesAfter.keys()].filter((path) => !hashesBefore.has(path));
  if (appeared.length) return skip(`${appeared.join(", ")} appeared while the audits ran; the next run will take it`);

  const watchesBefore = status.data.includes(WATCHES_FILE) ? await readJsonAt(git, "HEAD", WATCHES_FILE) : undefined;
  const alertsBefore = status.data.includes(ALERTS_FILE) ? await readJsonAt(git, "HEAD", ALERTS_FILE) : undefined;
  let watchSummary;
  let newAlerts = 0;
  if (status.data.includes(WATCHES_FILE)) {
    const watchesAfter = JSON.parse(await readFile(resolve(cwd, WATCHES_FILE), "utf8"));
    watchSummary = summarizeWatchChanges(watchesBefore ?? [], watchesAfter);
  }
  if (status.data.includes(ALERTS_FILE)) {
    const alertsAfter = JSON.parse(await readFile(resolve(cwd, ALERTS_FILE), "utf8"));
    newAlerts = countAlerts(alertsAfter) - countAlerts(alertsBefore);
  }
  const { subject, body } = buildCommitMessage({ watchSummary, newAlerts, files: status.data });

  if (options.dry) {
    note(`[dry] would commit:\n${subject}\n\n${body}`);
    return { ok: true, committed: false, pushed: false, reason: "dry run", subject, body };
  }

  // Stage the exact paths the scan found, not the pathspecs themselves: a
  // pathspec that matches nothing is a fatal error to git, and
  // public/listings only exists once a sale listing has been published.
  await git(["add", "--", ...status.data]);

  // Last line of defence: whatever staging did, refuse to commit a path this
  // script has no business touching.
  const staged = classifyPaths((await git(["diff", "--cached", "--name-only", "-z"])).split("\0").filter(Boolean));
  if (staged.other.length) {
    await git(["reset", "--quiet", "--", ...status.data], { allowFailure: true });
    return stop(`staging picked up non-data paths: ${staged.other.join(", ")}`);
  }
  if (!staged.data.length) return skip("nothing staged after all (the changes were reverted)");

  await git(["commit", "--quiet", "-m", subject, "-m", body]);
  const sha = await git(["rev-parse", "--short", "HEAD"]);

  if (!options.push) return { ok: true, committed: true, pushed: false, reason: "--no-push", sha, subject };

  // github.com DNS has been blocked on this machine before, which turns a push
  // into a long retry. Check cheaply first and keep the commit if it's down.
  const reachable = await git(["ls-remote", "--exit-code", "--heads", "origin", PUBLISHING_BRANCH], { allowFailure: true });
  if (reachable.code !== 0) {
    return { ok: false, committed: true, pushed: false, reason: "origin is unreachable", detail: "It will push on a later run.", sha, subject };
  }

  await git(["fetch", "--quiet", "origin", PUBLISHING_BRANCH]);
  const behind = await git(["merge-base", "--is-ancestor", `origin/${PUBLISHING_BRANCH}`, "HEAD"], { allowFailure: true });
  if (behind.code !== 0) {
    if (status.other.length) {
      return { ok: false, committed: true, pushed: false, reason: `origin/${PUBLISHING_BRANCH} moved and the tree has other changes, so it did not rebase`, detail: "Push it by hand.", sha, subject };
    }
    const rebase = await git(["rebase", `origin/${PUBLISHING_BRANCH}`], { allowFailure: true });
    if (rebase.code !== 0) {
      // Never leave a half-finished rebase behind: the app keeps writing here.
      await git(["rebase", "--abort"], { allowFailure: true });
      return { ok: false, committed: true, pushed: false, reason: `rebasing onto origin/${PUBLISHING_BRANCH} conflicted, so the rebase was aborted`, detail: "Resolve it by hand.", sha, subject };
    }
    note(`Rebased onto origin/${PUBLISHING_BRANCH}.`);
  }

  const push = await git(["push", "origin", `HEAD:${PUBLISHING_BRANCH}`], { allowFailure: true });
  if (push.code !== 0) {
    return { ok: false, committed: true, pushed: false, reason: "the push failed", detail: `It will retry on a later run.\n${push.stderr ?? ""}`.trim(), sha: await git(["rev-parse", "--short", "HEAD"]), subject };
  }
  return { ok: true, committed: true, pushed: true, sha, subject };
}

/**
 * Run one pass and report it in a single dated line, whatever happened.
 * launchd writes no timestamps of its own, and under --quiet a healthy no-op
 * used to log nothing at all — leaving silence to mean both "nothing to
 * commit" and "the agent is not running".
 */
export async function run(args = process.argv.slice(2), dependencies = {}) {
  const options = parseArgs(args);
  const logger = dependencies.logger ?? console;
  const now = dependencies.now ?? new Date();
  const result = await pass(options, dependencies);

  const line = `${now.toISOString().replace(/\.\d{3}Z$/, "Z")} ${summaryLine(result)}`;
  if (result.ok) logger.log(line);
  else logger.error(line);
  if (result.detail) logger.error(result.detail);
  return result;
}

const isDirect = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isDirect) {
  run()
    .then((result) => {
      if (!result.ok) process.exitCode = 1;
    })
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
}
