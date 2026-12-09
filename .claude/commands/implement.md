---
description: Work agent-ready issues in dependency order: implement → simplify → review + verify → PR → land on green CI
argument-hint: <issue#…> [--dry] [--loop] [--max N]
---
Run the Mangalore Bus agent harness on: $ARGUMENTS

0. Clean up finished runs: for each worktree under `.claude/worktrees/` whose branch is `agent/<n>-…` and has no open PR (`gh pr list -R 2002Bishwajeet/mangalore-bus --state open --head <branch> --json number`), run `git worktree remove --force <path>` and `git branch -D <branch>` — only while no `implement-epic` run is active, and skip any worktree with a dirty tree or unpushed commits. Then `git pull --ff-only` and `npm install` in this checkout: worktrees share its `node_modules`, so it must match main's lockfile.
1. Run `node scripts/harness/select.mjs <issue numbers> --json` and print the table `issue | title | size | area | ready/skip reason`.
2. If `--dry` was given, or nothing is ready, stop here.
3. Build the run: the ready rows, plus each row skipped for "open PR #n" with `pr` (its URL) and `branch` (`gh pr view <n> --json url,headRefName`) added — the workflow lands those directly, plus every skipped row whose reason is "waiting on …" when all the issues it waits on are themselves in this run (repeat until stable). Cap at `--max N` issues (default 14), lowest Size first among the ready ones; list the rest as "skipped: over --max". Run the saved workflow `implement-epic` (or `scriptPath: .claude/workflows/implement-epic.js` if the registry doesn't list it) with args `{ "issues": <those rows exactly as select.mjs printed them, including dependsOn>, "repoRoot": "<absolute path of this checkout>" }`. Invoking this command is the owner's opt-in to that workflow.
   The workflow starts each issue as soon as its dependencies merge (3 lanes), and lands its own PRs: a fresh agent waits for CI, opens every e2e screenshot for UI issues, reads the diff, squash-merges and removes the worktree and branch. Failed CI gets up to 2 fix rounds. It never merges a draft or a `hold` PR; unchecked owner-only boxes are copied to the owner checklist (#30) instead of blocking.
4. When it finishes, print `issue | merged PR / not merged: reason / skipped: reason`. Follow up on anything not merged: read its reason, then fix, re-run, or leave it for the owner with a comment.
5. With `--loop`: re-run from step 0 until select.mjs reports nothing ready and no `agent-harness` PR is open.

Never push to `main` directly, never edit other issues' bodies. Check `git status` in this checkout before and after each run; if it changed, an agent wrote outside its worktree — stop and report it.
