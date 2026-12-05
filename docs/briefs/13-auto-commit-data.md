# 13 — Auto-commit the data the app writes

**Outcome:** what the running app and the daily refresh write to `data/` leaves
this Mac on its own, so git is a backup again and the Pages site stops showing
stale prices. No new hosting, no new auth surface, no change to the app itself.

## Why

Two launch agents write `data/watches.json` and neither commits:

- `com.webgency.watch-researcher.dev` serves the editable app on `:3000`, which
  is how watches get added from the phone over Tailscale.
- `com.webgency.watch-researcher.refresh` runs `enrich-watches.mjs --refresh`
  at 07:00, recording price and ask moves.

On 2026-12-04 that had left `watches.json` and `alerts.json` 834 lines ahead of
the last commit (`3c1e829`, 2026-11-29) — five days of price moves with no
backup, and <https://webgency.github.io/vitrine/> serving November data, since
`deploy-pages.yml` only publishes on a push to `main`.

The friction was never the `git push`. It was that nothing ever made the commit.

## What to build

`scripts/commit-data.mjs`, run every 15 minutes by a third launch agent. One
pass: find data changes → gate them → commit → push. Pages redeploys itself.

### Rules

1. **Data only.** Stage `data/` and `public/listings/` by pathspec, never `-a`.
   Abort if anything outside those paths is already staged, so a half-finished
   code change in the index can't ride along.
2. **The audits are the gate.** `validate:data`, `audit:data` and
   `audit:calibers` must pass on *exactly* the bytes being committed. Hash the
   staged files before and after the gate; if a write from the app or the
   refresh lands in between, abort and let the next run take it. A run that
   commits ungated data is the one failure mode that matters here — the gate is
   what makes an unattended commit to `main` safe.
3. **Never resolve a conflict.** Rebase onto `origin/main` only when the tree is
   otherwise clean; otherwise leave the commit local and log why. No
   force-push, no reset, no stash — ever, on a tree that holds the only copy of
   a day's data.
4. **Only on `main`.** It is the sole publishing branch. On any other branch,
   or mid-rebase/merge, do nothing and say so.
5. **Private data stays put.** `data/private.json`, `data/listing-drafts/` and
   `data/notify-state.json` are git-ignored; assert they are never staged
   rather than trusting `.gitignore` to hold forever.

### Commit message

Compare the watch arrays semantically — by id, with keys sorted — because the
in-app forms rewrite the whole file and a key reorder is not a change. Classify
each changed watch by whether only price-shaped fields moved:

```
data: auto-sync (23 price moves, 1 edit, 2 added, 6 alerts)
```

The body names the added and removed watches and lists the changed fields for
up to eight of the rest. These are Sergio's data commits, not an agent's — no
co-author trailers.

### Flags

`--dry` (gate and report, change nothing), `--no-push` (commit locally),
`--quiet` (drop the per-step notes).

Every run leaves exactly one dated line in the log, whatever happened —
launchd adds no timestamps of its own, and under `--quiet` a healthy no-op
logged nothing at all, so silence meant both "nothing to commit" and "the
agent is not running":

```
2026-12-05T03:15:00Z nothing to do: no data changes
2026-12-05T03:30:00Z committed 2d84218 and pushed to main: data: auto-sync (92 price moves, 4 alerts)
2026-12-05T03:45:00Z aborted: audit:data failed, so nothing was committed
```

Failures go to stderr with the audit's own output on the lines beneath. Times
are UTC, like every date stored in `watches.json`.

## Install

`~/Library/LaunchAgents/com.webgency.watch-researcher.commit.plist`, beside the
dev-server and refresh agents (plists live on the machine, not in the repo —
this is the canonical copy):

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.webgency.watch-researcher.commit</string>
  <key>ProgramArguments</key>
  <array>
    <string>/opt/homebrew/bin/node</string>
    <string>scripts/commit-data.mjs</string>
    <string>--quiet</string>
  </array>
  <key>WorkingDirectory</key>
  <string>/Users/sergio/Apps/watch-researcher</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
  <key>StartInterval</key>
  <integer>900</integer>
  <key>RunAtLoad</key>
  <false/>
  <key>StandardOutPath</key>
  <string>/Users/sergio/Library/Logs/watch-researcher-commit.log</string>
  <key>StandardErrorPath</key>
  <string>/Users/sergio/Library/Logs/watch-researcher-commit.log</string>
</dict>
</plist>
```

```
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.webgency.watch-researcher.commit.plist
launchctl kickstart gui/$(id -u)/com.webgency.watch-researcher.commit   # run now
launchctl bootout   gui/$(id -u)/com.webgency.watch-researcher.commit   # stop
```

launchd will not start a second instance of a label while one is running, so
the 15-minute interval needs no lock file. `RunAtLoad` is false so a login
never races the dev server's first write.

Pushing uses the `osxkeychain` credential already stored for `github.com`
(user `webgency`), which a GUI launch agent can read without a prompt. github.com DNS has been
blocked on this machine before, so check `git ls-remote` before pushing and keep the
commit local on failure instead of retrying in a loop.

## Out of scope

- Hosting the writable app anywhere but this Mac (that was option C, and it
  needs an auth story first).
- Exposing `:3000` beyond the tailnet.
- Committing code. This script touches data paths only.

## Acceptance

- `--dry` on a tree with data changes reports the gate result and the commit it
  would make, and leaves `git status` untouched.
- A real run commits only data paths, pushes to `main`, and the Pages deploy
  publishes the new prices.
- With a deliberately invalid `watches.json`, the run fails, commits nothing,
  and the log says which audit failed.
- With a staged code change present, the run aborts without committing.
- `npm run check` passes.
