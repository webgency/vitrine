import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildCommitMessage,
  classifyPaths,
  parseArgs,
  parsePorcelain,
  run,
  stableStringify,
  summarizeWatchChanges,
} from "./commit-data.mjs";

const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => {
  await Promise.all(cleanup.splice(0).map((fn) => fn()));
});

function watch(overrides: Record<string, unknown> = {}) {
  return {
    id: "w1",
    brand: "Example",
    model: "Diver",
    status: "wishlist",
    price: { amount: 400, currency: "USD" },
    specs: {},
    tags: [],
    dateAdded: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

/** A working tree the script can stat and read, with no git repo involved. */
async function workingTree(watches: unknown[] = [watch()], alerts = { version: 1, events: [] as unknown[] }) {
  const cwd = await mkdtemp(join(tmpdir(), "vitrine-commit-"));
  cleanup.push(() => rm(cwd, { recursive: true, force: true }));
  await mkdir(join(cwd, "data"), { recursive: true });
  await writeFile(join(cwd, "data", "watches.json"), JSON.stringify(watches, null, 2));
  await writeFile(join(cwd, "data", "alerts.json"), JSON.stringify(alerts, null, 2));
  return cwd;
}

/**
 * Fake git: matches on the joined argument list, longest prefix first, and
 * records every call so a test can assert that no commit or push happened.
 */
function fakeGit(overrides: Record<string, unknown> = {}) {
  const calls: string[][] = [];
  const staged = () => calls.some((args) => args[0] === "add");
  const defaults: Record<string, unknown> = {
    "rev-parse --abbrev-ref HEAD": "main",
    "rev-parse --git-dir": ".git",
    "rev-parse --short HEAD": "abc1234",
    // Empty until `git add` runs, so the pre-flight check sees a clean index
    // and the post-staging check sees what the pathspecs picked up.
    "diff --cached --name-only -z": () => (staged() ? "data/watches.json\0" : ""),
    "status --porcelain -z": " M data/watches.json\0",
    "hash-object": "hash-unchanged",
    show: { code: 1, stdout: "" },
    add: "",
    commit: "",
    fetch: "",
    "ls-remote": { code: 0, stdout: "sha\trefs/heads/main" },
    "merge-base": { code: 0, stdout: "" },
    push: { code: 0, stdout: "" },
    reset: { code: 0, stdout: "" },
    rebase: { code: 0, stdout: "" },
  };
  const table = { ...defaults, ...overrides };
  const git = async (args: string[], options: { allowFailure?: boolean } = {}) => {
    calls.push(args);
    const key = Object.keys(table)
      .filter((candidate) => args.join(" ").startsWith(candidate))
      .sort((a, b) => b.length - a.length)[0];
    const value = key === undefined ? "" : table[key];
    if (typeof value === "function") return (value as (a: string[]) => unknown)(args);
    if (options.allowFailure) return typeof value === "object" ? value : { code: 0, stdout: String(value) };
    if (value && typeof value === "object") throw new Error(`git ${args.join(" ")} failed`);
    return value;
  };
  return { git, calls, ran: (command: string) => calls.some((args) => args.join(" ").startsWith(command)) };
}

const passingGates = async () => ({ ok: true, output: "" });
const silent = { log: () => {}, error: () => {} };

describe("parseArgs", () => {
  it("defaults to committing and pushing", () => {
    expect(parseArgs([])).toEqual({ dry: false, push: true, quiet: false });
  });

  it("rejects an unknown flag rather than silently committing", () => {
    expect(() => parseArgs(["--force"])).toThrow(/Unknown option/);
  });
});

describe("parsePorcelain", () => {
  it("reads NUL-separated entries", () => {
    expect(parsePorcelain(" M data/watches.json\0?? data/new.json\0")).toEqual([
      { status: " M", path: "data/watches.json" },
      { status: "??", path: "data/new.json" },
    ]);
  });

  it("reports both sides of a rename", () => {
    const entries = parsePorcelain("R  public/listings/b.jpg\0public/listings/a.jpg\0");
    expect(entries.map((entry) => entry.path)).toEqual(["public/listings/b.jpg", "public/listings/a.jpg"]);
  });
});

describe("classifyPaths", () => {
  it("separates committable data paths from everything else", () => {
    const { data, other } = classifyPaths([
      "data/watches.json",
      "public/listings/w1/front.jpg",
      "src/lib/store.ts",
      "database/schema.sql",
    ]);
    expect(data).toEqual(["data/watches.json", "public/listings/w1/front.jpg"]);
    expect(other).toEqual(["database/schema.sql", "src/lib/store.ts"]);
  });
});

describe("summarizeWatchChanges", () => {
  it("ignores a key reorder, because the forms rewrite the whole file", () => {
    const before = [{ id: "w1", brand: "A", model: "B" }];
    const after = [{ model: "B", id: "w1", brand: "A" }];
    const summary = summarizeWatchChanges(before, after);
    expect(summary).toEqual({ added: [], removed: [], priceMoves: [], edits: [] });
  });

  it("counts a price-only change as a price move, not an edit", () => {
    const summary = summarizeWatchChanges(
      [watch()],
      [watch({ price: { amount: 350, currency: "USD" }, priceUpdatedAt: "2026-12-04T07:00:00Z" })]
    );
    expect(summary.priceMoves).toHaveLength(1);
    expect(summary.edits).toHaveLength(0);
    expect(summary.priceMoves[0].fields).toEqual(["price", "priceUpdatedAt"]);
  });

  it("counts a spec change as an edit", () => {
    const summary = summarizeWatchChanges([watch()], [watch({ specs: { caliber: "NH35" } })]);
    expect(summary.edits.map((entry) => entry.fields)).toEqual([["specs"]]);
  });

  it("names added and removed watches", () => {
    const summary = summarizeWatchChanges([watch()], [watch({ id: "w2", brand: "Other", model: "GMT" })]);
    expect(summary.added.map((entry) => entry.label)).toEqual(["Other GMT"]);
    expect(summary.removed.map((entry) => entry.label)).toEqual(["Example Diver"]);
  });
});

describe("stableStringify", () => {
  it("sorts keys at every depth", () => {
    expect(stableStringify({ b: 1, a: { d: 2, c: 3 } })).toBe(stableStringify({ a: { c: 3, d: 2 }, b: 1 }));
  });
});

describe("buildCommitMessage", () => {
  it("summarizes the counts in the subject", () => {
    const summary = summarizeWatchChanges(
      [watch(), watch({ id: "w2" })],
      [watch({ price: { amount: 1, currency: "USD" } }), watch({ id: "w2", specs: { caliber: "NH35" } }), watch({ id: "w3" })]
    );
    const { subject } = buildCommitMessage({ watchSummary: summary, newAlerts: 2, files: ["data/watches.json"] });
    expect(subject).toBe("data: auto-sync (1 price move, 1 edit, 1 added, 2 alerts)");
  });

  it("names the files when nothing countable moved", () => {
    const { subject } = buildCommitMessage({ files: ["data/scoring-benchmarks.json"] });
    expect(subject).toBe("data: auto-sync (data/scoring-benchmarks.json)");
  });

  it("adds no co-author trailer: these are the collector's own commits", () => {
    const { body } = buildCommitMessage({ files: ["data/watches.json"] });
    expect(body).not.toMatch(/Co-Authored-By/i);
  });
});

describe("run", () => {
  it("commits and pushes the data paths", async () => {
    const cwd = await workingTree();
    const { git, calls, ran } = fakeGit();
    const result = await run([], { cwd, git, runGate: passingGates, logger: silent });

    expect(result).toMatchObject({ ok: true, committed: true, pushed: true });
    expect(ran("add -- data/watches.json")).toBe(true);
    expect(ran("push origin HEAD:main")).toBe(true);
    const commit = calls.find((args) => args[0] === "commit");
    expect(commit?.join(" ")).toContain("data: auto-sync");
  });

  it("stages the paths it found, not the pathspecs: public/listings may not exist yet", async () => {
    const cwd = await workingTree();
    const { git, calls } = fakeGit({ "status --porcelain -z": " M data/watches.json\0 M data/alerts.json\0" });
    await run([], { cwd, git, runGate: passingGates, logger: silent });

    const add = calls.find((args) => args[0] === "add");
    expect(add).toEqual(["add", "--", "data/alerts.json", "data/watches.json"]);
  });

  it("stays off any branch but main, the only branch that publishes", async () => {
    const cwd = await workingTree();
    const { git, ran } = fakeGit({ "rev-parse --abbrev-ref HEAD": "claude/some-work" });
    const result = await run([], { cwd, git, runGate: passingGates, logger: silent });

    expect(result).toMatchObject({ ok: true, committed: false });
    expect(ran("commit")).toBe(false);
  });

  it("refuses to run when a code change is already staged", async () => {
    const cwd = await workingTree();
    const { git, ran } = fakeGit({ "diff --cached --name-only -z": "src/lib/store.ts\0" });
    const result = await run([], { cwd, git, runGate: passingGates, logger: silent });

    expect(result).toMatchObject({ ok: false, committed: false });
    expect(result.reason).toContain("src/lib/store.ts");
    expect(ran("commit")).toBe(false);
  });

  it("commits nothing when an audit fails", async () => {
    const cwd = await workingTree();
    const { git, ran } = fakeGit();
    const failing = async (gate: string) =>
      gate === "audit:data" ? { ok: false, output: "missing category" } : { ok: true, output: "" };
    const result = await run([], { cwd, git, runGate: failing, logger: silent });

    expect(result).toMatchObject({ ok: false, committed: false });
    expect(result.reason).toContain("audit:data failed");
    expect(ran("add")).toBe(false);
    expect(ran("commit")).toBe(false);
  });

  it("defers when a write lands while the audits run", async () => {
    const cwd = await workingTree();
    let seen = 0;
    const { git, ran } = fakeGit({
      "hash-object": () => {
        seen += 1;
        return seen === 1 ? "before" : "after";
      },
    });
    const result = await run([], { cwd, git, runGate: passingGates, logger: silent });

    expect(result).toMatchObject({ ok: true, committed: false });
    expect(result.reason).toContain("changed while the audits ran");
    expect(ran("commit")).toBe(false);
  });

  it("refuses to commit private data that has become tracked", async () => {
    const cwd = await workingTree();
    const { git, ran } = fakeGit({ "status --porcelain -z": " M data/private.json\0" });
    const result = await run([], { cwd, git, runGate: passingGates, logger: silent });

    expect(result).toMatchObject({ ok: false, committed: false });
    expect(result.reason).toContain("private data");
    expect(ran("commit")).toBe(false);
  });

  it("keeps the commit local when origin is unreachable", async () => {
    const cwd = await workingTree();
    const { git, ran } = fakeGit({ "ls-remote": { code: 128, stdout: "", stderr: "could not resolve host" } });
    const result = await run([], { cwd, git, runGate: passingGates, logger: silent });

    expect(result).toMatchObject({ ok: false, committed: true, pushed: false });
    expect(ran("push")).toBe(false);
  });

  it("aborts a conflicting rebase instead of leaving the tree mid-rebase", async () => {
    const cwd = await workingTree();
    const { git, calls, ran } = fakeGit({
      "merge-base": { code: 1, stdout: "" },
      rebase: { code: 1, stdout: "", stderr: "conflict" },
    });
    const result = await run([], { cwd, git, runGate: passingGates, logger: silent });

    expect(result).toMatchObject({ ok: false, committed: true, pushed: false });
    expect(calls.some((args) => args.join(" ") === "rebase --abort")).toBe(true);
    expect(ran("push origin")).toBe(false);
  });

  it("changes nothing on a dry run", async () => {
    const cwd = await workingTree();
    const { git, ran } = fakeGit();
    const result = await run(["--dry"], { cwd, git, runGate: passingGates, logger: silent });

    expect(result).toMatchObject({ ok: true, committed: false });
    expect(result.subject).toContain("data: auto-sync");
    expect(ran("add")).toBe(false);
    expect(ran("commit")).toBe(false);
  });

  it("commits without pushing when asked", async () => {
    const cwd = await workingTree();
    const { git, ran } = fakeGit();
    const result = await run(["--no-push"], { cwd, git, runGate: passingGates, logger: silent });

    expect(result).toMatchObject({ ok: true, committed: true, pushed: false });
    expect(ran("commit")).toBe(true);
    expect(ran("push")).toBe(false);
  });
});
