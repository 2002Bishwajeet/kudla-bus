---
description: Work agent-ready issues: implement → simplify → review + verify → PR, then merge on green CI
argument-hint: <issue#…> [--dry] [--loop] [--max N] [--no-merge]
---
Run the Kudla Bus agent harness on: $ARGUMENTS

0. Clean up finished runs: for each worktree under `.claude/worktrees/` whose branch is `agent/<n>-…` and has no open PR (`gh pr list -R 2002Bishwajeet/kudla-bus --state open --head <branch> --json number`), run `git worktree remove --force <path>` and `git branch -D <branch>` — only while no `implement-epic` run is active, and skip any worktree with a dirty tree or unpushed commits.
1. Run `node scripts/harness/select.mjs <issue numbers> --json` and print the table `issue | title | size | area | ready/skip reason`.
2. If `--dry` was given, or nothing is ready, stop here.
3. Take at most N ready issues (`--max N`, default 4), lowest Size first (S, M, L, unknown); list the rest as "skipped: over --max". Run the saved workflow `implement-epic` with args `{ "issues": <the ready rows exactly as select.mjs printed them>, "repoRoot": "<absolute path of this checkout>" }`. Invoking this command is the owner's opt-in to that workflow.
4. When it finishes, print `issue | PR link / stopped: reason`. With `--no-merge`, stop here.
5. Merge what is done. Never merge a draft or a PR labelled `hold`. For each open `agent-harness` PR: wait for CI (`gh pr checks <n> --watch` in a Monitor or background command, not a sleep loop). When every check passed and it is `MERGEABLE`:
   - If the issue asks for screenshots, download the `e2e-evidence` artifact (`gh run download <run> -n e2e-evidence -D <scratch dir>`) and open every image: a missing, blank or wrong screenshot means no merge and a fix agent goes out.
   - Read the diff once yourself. Anything that breaks docs/SPEC.md or CLAUDE.md is a fix agent, not a merge.
   - `gh pr merge <n> -R 2002Bishwajeet/kudla-bus --squash --delete-branch`. The squash message carries no attribution lines.
   When a check fails, send one fix agent for that PR (it reads the CI log and the `e2e-evidence` artifact, fixes in the PR's branch, pushes, exits; never runs Playwright locally). A PR behind main after another merge: `gh pr update-branch <n>`.
6. With `--loop`: after merging, go back to step 0 with the same arguments until a run selects nothing and no `agent-harness` PR is pending. Print the report after each wave.

Never push to `main` directly, never edit other issues' bodies. Check `git status` in this checkout before and after each run; if it changed, an agent wrote outside its worktree — stop and report it.
