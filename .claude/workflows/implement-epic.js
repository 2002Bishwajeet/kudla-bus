export const meta = {
  name: 'implement-epic',
  description: 'Implement → simplify → review + verify → fix → PR → land on green CI, starting each Mangalore Bus issue as soon as its dependencies merge',
  whenToUse: 'Run via /implement; args = { issues: [{number,title,size,area?,model?,effort?,dependsOn?,pr?,branch?}], repoRoot } — rows with pr/branch skip straight to Land',
  phases: [
    { title: 'Implement', detail: 'one worktree per issue, 3 issues at a time; model/effort follow Size' },
    { title: 'Simplify', detail: 'fresh agent trims over-engineering, duplication and comment noise' },
    { title: 'Check', detail: 'fresh reviewer (bugs, spec) and verifier (commands) in parallel; 2 fix rounds' },
    { title: 'Publish', detail: 'PR on pass, STOP comment + blocked label otherwise', model: 'haiku' },
    { title: 'Land', detail: 'wait for CI, check screenshots + diff, squash-merge, clean worktree; CI fix rounds' },
  ],
}

const REPO = '2002Bishwajeet/mangalore-bus'
const MAX_FIX_ROUNDS = 2 // each round re-runs the reviewer + verifier; a third failure needs a human
const OWNER_ISSUE = 30 // owner checklist: unchecked owner-only boxes are copied here instead of blocking
const MAX_CI_ROUNDS = 2 // CI fix attempts per PR before it is left for the owner
const LANES = 3 // 16 GB machine; heavy commands are serialised by serial.sh, agents mostly think
const { issues = [], repoRoot } = args || {}

// Adaptive routing. Implementer model/effort follow the issue's Size unless its Metadata has Model:/Effort: lines.
const EFFORT = { S: 'medium', M: 'high', L: 'xhigh' }
const REVIEW_EFFORT = { S: 'medium', M: 'high', L: 'xhigh' }

const NO_ATTRIBUTION = 'No attribution of any kind: no Co-Authored-By, no "Generated with Claude Code", no session links — in commits, PR bodies and comments.'

const IMPL_SCHEMA = {
  type: 'object',
  properties: {
    status: { type: 'string', enum: ['done', 'stopped'] },
    worktreePath: { type: 'string', description: 'absolute path of the worktree you worked in (pwd)' },
    branch: { type: 'string' },
    summary: { type: 'string' },
    changedFiles: { type: 'array', items: { type: 'string' } },
    linesChanged: { type: 'number', description: 'insertions + deletions from git diff --shortstat origin/main...HEAD' },
    condition: { type: 'string', description: 'the STOP condition that matched, if stopped' },
    details: { type: 'string' },
  },
  required: ['status', 'worktreePath', 'branch', 'summary', 'changedFiles'],
}

const VERIFY_SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['pass', 'fail'] },
    checks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          command: { type: 'string' },
          exitCode: { type: 'string', description: 'number, or "ci" / "owner-run" / "skipped"' },
          tail: { type: 'string', description: 'last 10 lines of output' },
        },
        required: ['command', 'exitCode', 'tail'],
      },
    },
    problems: { type: 'array', items: { type: 'string' } },
    ownerOnly: { type: 'array', items: { type: 'string' }, description: 'acceptance boxes only the owner can check' },
    e2eList: { type: 'string', description: 'verbatim `npx playwright test --list` output for specs the branch adds or touches' },
  },
  required: ['verdict', 'checks', 'problems'],
}

const REVIEW_SCHEMA = {
  type: 'object',
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          file: { type: 'string' },
          line: { type: 'number' },
          severity: { type: 'string', enum: ['blocker', 'should-fix'] },
          problem: { type: 'string', description: 'concrete failure: inputs/state → wrong result, or the spec rule broken' },
          fix: { type: 'string' },
        },
        required: ['file', 'severity', 'problem', 'fix'],
      },
    },
  },
  required: ['findings'],
}

const PUBLISH_SCHEMA = {
  type: 'object',
  properties: { result: { type: 'string', description: 'PR URL, or "stopped: <reason>"' } },
  required: ['result'],
}

const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40).replace(/-$/, '')

// The implementer's worktree may be auto-removed once its tree is clean; the branch survives.
const cdInto = (impl) => `\`cd ${impl.worktreePath}\` first (if it no longer exists: \`git -C ${repoRoot} worktree add ${impl.worktreePath} ${impl.branch}\`, then cd and \`ln -s ${repoRoot}/node_modules node_modules\` if missing)`

const HEAVY = `Run every build/test/typecheck/vitest/size/npm ci command ONLY as \`${repoRoot}/scripts/harness/serial.sh <cmd> > /tmp/kb-agent-<issue>-<step>.log 2>&1; echo exit=$?\` (machine-wide lock), in the foreground with a 600000 ms timeout — never run_in_background. Read only \`tail -40\` of the log, plus \`grep -nE 'FAIL|Error|error|✗|×' <log> | head -40\` when it failed.`

const SCOPE = `Run only what the change touches: \`npm run typecheck\`, the unit tests for changed files (\`npx vitest run <test files>\` or \`npx vitest related --run <changed files>\`), and \`npm run build && npm run size\` when src/, public/ or vite config changed. Never run Playwright tests or anything that starts a browser (CI runs e2e); \`npx playwright test --list <spec>\` is allowed. Never wait for or poll CI.`

const SHOTS = `If the issue asks for screenshots, its e2e spec must take them itself: \`await evidence(page, test.info(), '<what>-<theme>')\` (from e2e/helpers.ts: a viewport shot at the top, plus <what>-<theme>-end when the page scrolls; never fullPage) for every state the issue lists (theme via \`page.emulateMedia({ colorScheme })\`). Write the spec but do not run it: CI runs it and uploads the images as the e2e-evidence artifact.`

// Skill routing by Area: UI work loads the design skills named in AGENTS.md "Design".
function skillsFor(issue) {
  const area = (issue.area || '').toLowerCase()
  const s = []
  if (/ui|pwa/.test(area)) s.push('m3-expressive', 'design-taste-frontend', 'mobile-native', 'emil-design-eng', 'vercel-react-best-practices', 'vercel-composition-patterns')
  if (/ui/.test(area)) s.push('accessibility', 'web-design-guidelines')
  if (/e2e|ui|pwa/.test(area)) s.push('playwright-best-practices')
  if (!s.length) return ''
  return `This issue touches ${area}. Read docs/DESIGN.md first; it overrides the spec's theme. Then, before writing UI or spec code, read these skills and follow them where they do not contradict docs/SPEC.md (the spec wins: no web fonts, no shadows, no gradients, budgets): ${s.map((n) => `\`~/.claude/skills/${n}/SKILL.md\``).join(', ')}, and \`frontend-design\` if listed in your skills. Skip any file that is missing; read only the parts relevant to what you build.`
}

function implementPrompt(issue) {
  const branch = `agent/${issue.number}-${slug(issue.title)}`
  return `You are implementing GitHub issue #${issue.number} of ${REPO}: "${issue.title}".

1. You are in a fresh git worktree. Run \`pwd\` and \`git fetch origin && git checkout -b ${branch} origin/main\`. If \`node_modules\` is missing, \`ln -s ${repoRoot}/node_modules node_modules\`. If the issue adds a dependency, \`rm node_modules\` first and run \`npm install <pkg>\` through serial.sh so the symlinked tree is not changed. If a check fails on a missing module while your branch does not touch package.json, the branch is stale or the shared install is: \`git merge origin/main\` first; if it still fails, \`rm node_modules && bash scripts/harness/serial.sh npm ci\` in this worktree. Never stop on a missing module.
2. Read the issue: \`gh issue view ${issue.number} -R ${REPO} --comments\`. Read the docs/SPEC.md sections it names (\`grep -n '^#' docs/SPEC.md\` first) and the relevant AGENTS.md sections. Follow the issue exactly, including its STOP conditions: if one applies, stop and return status "stopped" with the condition and details — do not improvise around it.
3. ${skillsFor(issue)}
4. Write the tests first where the issue asks for logic, then the code. ${HEAVY} ${SCOPE}
5. Stay inside this worktree — never edit files under ${repoRoot} itself. Stay inside the issue's Scope.
6. ${SHOTS}
7. Commit on the branch (conventional commit referencing #${issue.number}). ${NO_ATTRIBUTION} Do NOT push or open a PR — a later stage does that.

Return the worktree path, branch, summary, changed files, and linesChanged.`
}

// Not the /simplify skill: its forks inherit the task and commit/push over the worktree.
function simplifyPrompt(issue, impl) {
  return `You are the simplifier for issue #${issue.number} of ${REPO}. The implementation is committed on branch ${impl.branch}. ${cdInto(impl)} and work only there. Do NOT invoke any skill and do NOT spawn subagents.

Read \`git diff origin/main...HEAD\`, CLAUDE.md sections 2–4 and \`.claude/agents/comment-sicko.md\`. First, apply comment-sicko's rules to every comment this branch added: delete all but its keep-list exceptions, and where a deleted comment explained our own code, fix the code (rename, extract, type) so it reads without it. Then search the repo (\`rg\`) for logic, components and styles the branch duplicates, and reuse or extract them. Then cut over-engineering in the lines this branch added: unrequested abstractions or options, single-use helpers, re-implemented stdlib, needless useState/useMemo/useCallback, defensive code for impossible cases, dead code, verbose comments, duplicated logic that an existing module already has, bytes in the shell that buy nothing. Keep behaviour, tests and anything the spec requires (storage try/catch, offline handling, a11y attributes).
If you changed anything: ${HEAVY} Re-run typecheck, the related unit tests and (if src/ changed) build + size that way. If anything fails and you can't fix it quickly, \`git checkout -- .\` to drop your edits. Commit passing edits as \`refactor: simplify #${issue.number}\`. ${NO_ATTRIBUTION} Do not push.
Return the same fields as the implementer (status "done"), with summary = what you removed (or "nothing to simplify").`
}

function reviewPrompt(issue, impl) {
  return `You are the code reviewer for issue #${issue.number} of ${REPO}, branch ${impl.branch}. ${cdInto(impl)}. You are READ-ONLY: never edit, commit or push. Do not run builds or tests (a verifier does that in parallel).

Read the issue (\`gh issue view ${issue.number} -R ${REPO}\`), the docs/SPEC.md sections it names, and \`git diff origin/main...HEAD\` with enough surrounding code to judge it. Report only real problems, each with a concrete failure:
- correctness bugs (wrong result for some input or state, crash, race, off-by-one, timezone, empty data, storage blocked, offline, permission denied);
- spec violations (budgets, browser targets es2019/iOS 15, non-goals built, translated stop names, missing empty/error state the issue asks for, a11y: touch target < 48px, text < 14px, missing labels);
- duplication: logic, components or styles that already exist elsewhere in the repo (search with \`rg\`), or near-copies inside the diff;
- React/Preact practice: state synced with effects instead of derived, effects without cleanup, index keys on dynamic lists, business logic in JSX, components doing several jobs;
- comments that narrate code (CLAUDE.md section 4) — as one should-fix finding listing them;
- tests that don't test what they claim, or acceptance criteria with no test;
- files changed outside the issue's Scope that the change does not force (forced changes to callers, tests, e2e, i18n, CSS or docs are fine).
Not findings: formatting or naming taste (a simplifier already ran). blocker = must fix before merge; should-fix = real but minor. Empty list if the diff is sound.
Implementer summary: ${impl.summary}`
}

function verifyPrompt(issue, impl) {
  return `You are the verifier for issue #${issue.number} of ${REPO}, branch ${impl.branch}. ${cdInto(impl)} and work only there. You are READ-ONLY on source files: never edit, commit or push.

- Read the issue: \`gh issue view ${issue.number} -R ${REPO}\`.
- Run the commands in its \`## Verification\` section in order, except e2e/Playwright runs: record those as exitCode "ci" and run none. Instead run \`npx playwright test --list <specs this branch adds or touches>\` once and put the output in e2eList. Where a command is a full-suite run (\`npm test\`), you may run it — the suite is small — but through serial.sh. ${HEAVY}
- Check each \`## Acceptance criteria\` box you can check by command or by reading code; list the ones only the owner can do (field test, real device, native-speaker review, visual taste) in ownerOnly.
- If the issue asks for screenshots, check the spec takes one for every state and theme it lists; a missing one is a problem.
- verdict = "pass" only if every command you ran exited 0 and problems is empty.
Implementer summary: ${impl.summary}`
}

function fixPrompt(issue, impl, verdict, review) {
  const findings = review?.findings || []
  const failed = (verdict?.checks || []).filter((c) => !['0', 'ci', 'owner-run', 'skipped'].includes(String(c.exitCode)))
  return `You implemented issue #${issue.number} of ${REPO} on branch ${impl.branch}. ${cdInto(impl)} and work only there. Independent checks found these problems:

Verifier problems:
${(verdict?.problems || []).map((p) => `- ${p}`).join('\n') || '(none)'}

Failed checks:
${failed.map((c) => `$ ${c.command} (exit ${c.exitCode})\n${c.tail}`).join('\n\n') || '(none)'}

Reviewer findings:
${findings.map((f) => `- [${f.severity}] ${f.file}${f.line ? `:${f.line}` : ''} — ${f.problem} → ${f.fix}`).join('\n') || '(none)'}

Fix each one, should-fix findings included, within the issue's Scope. Files a finding names that the change forces (tests, e2e specs, i18n, docs that describe the changed behaviour) count as in Scope. If you judge a finding wrong or not worth the code, leave it and say why in your summary; the next review sees your reason. Add a test for each real bug. Re-run only the affected commands. ${SCOPE} ${HEAVY} Commit (\`fix: address review on #${issue.number}\`). ${NO_ATTRIBUTION} Files outside the Scope list that the change forces (callers of a function you changed, tests, e2e specs, i18n, CSS for the new markup, docs that describe the changed behaviour) are in Scope: change them and list them in your summary. Stop only for work that is a separate feature. If a STOP condition now applies, return status "stopped". Do not push.`
}

function publishPrompt(issue, impl, verdict, review) {
  if (impl.status === 'stopped') {
    return `Record a STOP for issue #${issue.number} of ${REPO}. Do exactly this and nothing else:
1. \`gh label create blocked --color B60205 --description "Agent hit a STOP condition; see last comment" -R ${REPO} 2>/dev/null || true\`
2. \`gh issue comment ${issue.number} -R ${REPO} --body-file <file>\` where the file says the agent harness stopped, and gives: STOP condition "${impl.condition || 'unspecified'}"; details: ${JSON.stringify(impl.details || impl.summary)}; branch \`${impl.branch}\`; last verifier problems: ${JSON.stringify(verdict?.problems || [])}; open review findings: ${JSON.stringify((review?.findings || []).map((f) => `${f.file}: ${f.problem}`))}.
3. \`gh issue edit ${issue.number} -R ${REPO} --add-label blocked\`
4. ${cdInto(impl)}; if \`git log origin/main..HEAD --oneline\` is non-empty, \`git push -u origin ${impl.branch}\`. Never push to main.
${NO_ATTRIBUTION} No PR. Return result "stopped: <condition>".`
  }
  const shouldFix = (review?.findings || []).filter((f) => f.severity === 'should-fix')
  const ios = /\b(ui|app|pwa)\b/.test((issue.area || '').toLowerCase())
  return `Open the PR for issue #${issue.number} of ${REPO}. ${cdInto(impl)}. Do exactly this:
1. \`gh label create agent-harness --color 5319E7 --description "PR opened by the agent harness" -R ${REPO} 2>/dev/null || true\`${ios ? ` and \`gh label create ios-check --color 0E8A16 --description "Runs the iOS Safari check" -R ${REPO} 2>/dev/null || true\`` : ''}
2. \`git push -u origin ${impl.branch}\` (never push to main).
3. Write the PR body to a file: first line \`Closes #${issue.number}\`; \`## Summary\` for a reviewer — what changed and why, rewritten from the notes below (nothing about commits, pushing or PRs); a markdown table \`command | exit | result\` for every check; each check's tail in a \`<details><summary>command</summary>\` block with a fenced code block; the e2e list verbatim if present; remaining should-fix review notes as a list if any, with a link to the follow-up issue from step 5; owner-only items as unchecked \`- [ ]\` boxes. ${NO_ATTRIBUTION}
4. \`gh pr create -R ${REPO} --base main --head ${impl.branch} --label agent-harness${ios ? ' --label ios-check' : ''} --title ${JSON.stringify(`${issue.title} (#${issue.number})`)} --body-file <file>\`
5. Only if there are should-fix notes below: open one follow-up issue \`gh issue create -R ${REPO} --label agent-ready --title ${JSON.stringify(`Follow-up to #${issue.number}: review notes`)} --body-file <file>\` whose body has \`## Goal\` (fix the notes), \`## Scope\` (the files they name), \`## Details\` (each note), \`## Verification\` (copied from issue #${issue.number}) and \`## Metadata\` (Size: S, Depends on: #${issue.number}, Area: ${issue.area || 'app'}, Model: opus, Effort: high). Then edit the PR body to link it.
Never merge, and do not wait for or poll CI: return the PR URL straight after step 5.

Implementer notes: ${JSON.stringify(impl.summary)}
Checks: ${JSON.stringify(verdict?.checks || [])}
e2e list: ${JSON.stringify(verdict?.e2eList || '')}
Should-fix notes: ${JSON.stringify(shouldFix.map((f) => `${f.file}: ${f.problem}`))}
Owner-only: ${JSON.stringify(verdict?.ownerOnly || [])}`
}

// Simplify unless the issue is S with a small, contained diff.

const LAND_SCHEMA = {
  type: 'object',
  properties: {
    outcome: { type: 'string', enum: ['merged', 'ci-failed', 'held', 'rejected'] },
    pr: { type: 'string', description: 'PR URL' },
    reason: { type: 'string', description: 'why not merged; for ci-failed, the failing job, step and the key error lines' },
    screenshots: {
      type: 'array',
      items: { type: 'string' },
      description: 'one line per screenshot you opened: "<file>: what it shows — matches | wrong: <why>"',
    },
  },
  required: ['outcome', 'reason', 'screenshots'],
}

function landPrompt(issue, impl, prUrl) {
  return `You land PR ${prUrl} (issue #${issue.number} of ${REPO}, branch ${impl.branch}). Work from ${repoRoot} for gh commands. Never edit code. ${NO_ATTRIBUTION}

1. Hold check: \`gh pr view ${prUrl} --json isDraft,labels,body,mergeable,mergeStateStatus\`. If the body has any attribution line (Co-Authored-By, "Generated with", a claude.ai link or any session link), write the body without those lines to a file and \`gh pr edit ${prUrl} --body-file <file>\` before anything else. Only a draft or a \`hold\` label stops you (outcome "held"). Unchecked owner-only boxes in the body (visual taste, field test, real device, native-speaker review, data quality calls) do NOT block: the owner reviews screenshots and data after merge. Copy each one as a \`- [ ]\` line into a comment on the owner checklist (\`gh issue comment ${OWNER_ISSUE} -R ${REPO} --body-file <file>\`, heading "From ${prUrl}"), then continue.
2. Wait for CI: \`gh pr checks ${prUrl} --watch --interval 30\` in the foreground with a 600000 ms timeout; repeat until no check is pending (at most 40 minutes in total). Any failed check → outcome "ci-failed": get the log with \`gh run view <run-id> --log-failed | tail -80\` and put the failing job, step and the decisive error lines in reason. Stop there.
3. Screenshots, for every PR whatever its area: a passing test is not proof, the pictures are. \`gh run download <the CI run id for this PR's head> -n e2e-evidence -D /tmp/kb-land-${issue.number}\` (no artifact: say so in screenshots and go on). Read the issue's Goal, then open with the Read tool every .png whose name or spec relates to the change (the PR's e2e diff names them), and at least one phone and one desktop shot of each screen the diff touches. For each, write one line in screenshots: what it actually shows, then "matches" or "wrong: <why>". Judge against the Goal literally: if the issue says X must be visible, on top, or gone, look for exactly that in the picture (an element hidden behind a bar, a missing control, a blank or error page, clipped or overlapping text, unreadable contrast in light or dark all count). If the PR has the \`ios-check\` label, also \`gh run download <the iOS Safari run id for this PR's head> -n ios-safari -D /tmp/kb-land-${issue.number}-ios\` and judge its screenshots (real iOS Safari) and summary.md the same way. One wrong shot → outcome "rejected" with the file and what is wrong; do not merge. Never merge on green checks while a shot contradicts the Goal.
4. Read \`gh pr diff ${prUrl}\` once, and for UI changes check it follows docs/DESIGN.md (route numbers through RoutePlate, yellow only as a field or plate, one near-black primary). Reject (outcome "rejected", concrete reason) only for: files outside the issue's Scope that the change does not need (forced changes to callers, tests, e2e, i18n, CSS or docs are fine) (\`gh issue view ${issue.number} -R ${REPO}\`), a broken spec hard constraint (docs/SPEC.md), committed secrets, or attribution lines. Taste is not a reason.
5. Merge with auto-merge, so the PR lands the moment its checks pass and no other merge can slip in between: \`gh pr merge ${prUrl} --squash --auto --delete-branch\`. Branch protection requires the PR to be up to date with main; if \`mergeStateStatus\` is BEHIND, run \`gh pr update-branch ${prUrl}\` (auto-merge stays queued). Then wait in the foreground: poll \`gh pr view ${prUrl} --json state,mergeStateStatus\` every 30 s for up to 40 minutes; whenever it is BEHIND again, update the branch again (up to 8 times). A failed check → outcome "ci-failed" as in step 2. A real conflict (DIRTY) → outcome "ci-failed" with reason "merge conflict with main: <files>".
6. When \`state\` is MERGED, clean up: \`git -C ${repoRoot} worktree remove --force ${impl.worktreePath} 2>/dev/null; git -C ${repoRoot} branch -D ${impl.branch} 2>/dev/null; git -C ${repoRoot} worktree prune\`. Outcome "merged".`
}

function ciFixPrompt(issue, impl, prUrl, land) {
  return `CI or landing failed on PR ${prUrl} (issue #${issue.number} of ${REPO}, branch ${impl.branch}). ${cdInto(impl)}; \`git fetch origin && git checkout ${impl.branch} && git pull --ff-only\`.
Problem: ${land.reason}
Fix it within the issue's Scope. For a merge conflict, \`git merge origin/main\` and resolve keeping both sides' intent. For an e2e failure, read the spec and the app code (and \`gh run download <run> -n e2e-evidence\` for traces/screenshots if useful); never run Playwright or a browser locally. ${SCOPE} ${HEAVY} Commit (\`fix: CI for #${issue.number}\`), \`git push\`, and return. ${NO_ATTRIBUTION} Files outside the Scope list that the change forces (callers of a function you changed, tests, e2e specs, i18n, CSS for the new markup, docs that describe the changed behaviour) are in Scope: change them and list them in your summary. Stop only for work that is a separate feature.`
}

async function land(issue, impl, prUrl, model, effort) {
  const tag = `#${issue.number}`
  for (let round = 0; ; round++) {
    const res = await agent(landPrompt(issue, impl, prUrl), {
      label: `land ${tag}${round ? ` (round ${round + 1})` : ''}`, phase: 'Land', schema: LAND_SCHEMA,
      model: 'opus', effort: 'high',
    })
    if (!res) return 'land agent died'
    for (const line of res.screenshots || []) log(`${tag}: screenshot ${line}`)
    if (res.outcome === 'merged' || res.outcome === 'held') return `${res.outcome}: ${prUrl}${res.reason ? ` — ${res.reason}` : ''}`
    if (round === MAX_CI_ROUNDS) return `not merged (${res.outcome}): ${prUrl} — ${res.reason}`
    log(`${tag}: ${res.outcome} — ${res.reason.slice(0, 160)}; fix round ${round + 1}`)
    const fixed = await agent(ciFixPrompt(issue, impl, prUrl, res), {
      label: `ci-fix ${tag} (round ${round + 1})`, phase: 'Land', schema: IMPL_SCHEMA, model, effort,
    })
    if (!fixed || fixed.status === 'stopped') return `not merged: ${prUrl} — CI fix stopped: ${fixed?.condition || 'fixer died'}`
  }
}

async function runIssue(issue) {
  const tag = `#${issue.number}`
  const size = issue.size || 'M'
  const effort = issue.effort || EFFORT[size] || 'high'
  const model = issue.model || (size === 'S' ? 'sonnet' : 'opus')
  if (issue.pr) {
    const impl = { branch: issue.branch, worktreePath: `${repoRoot}/.claude/worktrees/land-${issue.number}` }
    const result = await land(issue, impl, issue.pr, model, effort)
    return { issue: issue.number, merged: result.startsWith('merged'), result }
  }
  let impl = await agent(implementPrompt(issue), {
    label: `implement ${tag}`, phase: 'Implement', schema: IMPL_SCHEMA, isolation: 'worktree', model, effort,
  })
  if (!impl) return { issue: issue.number, result: 'stopped: implementer died' }

  if (impl.status === 'done') {
    const simp = await agent(simplifyPrompt(issue, impl), {
      label: `simplify ${tag}`, phase: 'Simplify', schema: IMPL_SCHEMA, model: 'sonnet', effort: 'medium',
    })
    if (simp?.summary) log(`${tag}: simplify — ${simp.summary}`)
  }

  let verdict = null
  let review = null
  for (let round = 0; impl.status === 'done'; round++) {
    const suffix = round ? ` (round ${round + 1})` : ''
    ;[review, verdict] = await parallel([
      () => agent(reviewPrompt(issue, impl), {
        label: `review ${tag}${suffix}`, phase: 'Check', schema: REVIEW_SCHEMA,
        model: size === 'S' ? 'sonnet' : 'opus', effort: REVIEW_EFFORT[size] || 'high',
      }),
      () => agent(verifyPrompt(issue, impl), {
        label: `verify ${tag}${suffix}`, phase: 'Check', schema: VERIFY_SCHEMA, model: 'sonnet', effort: size === 'S' ? 'medium' : 'high',
      }),
    ])
    if (!verdict) { impl = { ...impl, status: 'stopped', condition: 'verifier died' }; break }
    const blockers = (review?.findings || []).filter((f) => f.severity === 'blocker')
    const shouldFix = (review?.findings || []).filter((f) => f.severity === 'should-fix')
    if (verdict.verdict === 'pass' && !blockers.length && !shouldFix.length) break
    if (round === MAX_FIX_ROUNDS && verdict.verdict === 'pass' && !blockers.length) break
    if (round === MAX_FIX_ROUNDS) {
      impl = { ...impl, status: 'stopped', condition: 'checks still failing', details: [...verdict.problems, ...blockers.map((f) => f.problem)].join('; ') }
      break
    }
    log(`${tag}: ${verdict.problems.length} verify problems, ${blockers.length} review blockers, ${shouldFix.length} should-fix — fix round ${round + 1}`)
    const fixed = await agent(fixPrompt(issue, impl, verdict, review), {
      label: `fix ${tag} (round ${round + 1})`, phase: 'Implement', schema: IMPL_SCHEMA, model, effort,
    })
    impl = fixed ? { ...impl, ...fixed, worktreePath: impl.worktreePath, branch: impl.branch } : { ...impl, status: 'stopped', condition: 'fixer died' }
  }

  const pub = await agent(publishPrompt(issue, impl, verdict, review), {
    label: `publish ${tag}`, phase: 'Publish', schema: PUBLISH_SCHEMA, model: 'haiku', effort: 'low',
  })
  const prUrl = pub?.result?.match(/https:\/\/github\.com\/\S+\/pull\/\d+/)?.[0]
  if (!prUrl) return { issue: issue.number, merged: false, result: pub?.result || `publish failed (${impl.status})` }
  const result = await land(issue, impl, prUrl, model, effort)
  return { issue: issue.number, merged: result.startsWith('merged'), result }
}

if (!repoRoot) throw new Error('args.repoRoot is required')
if (!issues.length) return { report: [] }

// Dependency-aware scheduling: an issue starts once every dependency that is part of this run has merged.
// Dependencies outside the run were already closed when select.mjs checked them.
const inRun = new Set(issues.map((i) => i.number))
const merged = new Set()
const failed = new Set()
const pending = [...issues]
const report = []
let wake = null
const signal = () => { if (wake) { const w = wake; wake = null; w() } }
const depsOf = (i) => (i.dependsOn || []).filter((d) => inRun.has(d))
const blockedBy = (i) => depsOf(i).filter((d) => failed.has(d))

function takeReady() {
  for (let k = 0; k < pending.length; k++) {
    const i = pending[k]
    if (blockedBy(i).length) {
      pending.splice(k--, 1); failed.add(i.number)
      report.push({ issue: i.number, merged: false, result: `skipped: dependency ${blockedBy(i).map((d) => `#${d}`).join(', ')} did not merge` })
      continue
    }
    if (depsOf(i).every((d) => merged.has(d))) return pending.splice(k, 1)[0]
  }
  return null
}

let inFlight = 0
await parallel(Array.from({ length: Math.min(LANES, issues.length) }, () => async () => {
  while (pending.length) {
    const issue = takeReady()
    if (!issue) {
      if (!pending.length) break
      if (!inFlight) { // nothing running and nothing startable: the rest wait on something outside this run
        for (const i of pending.splice(0)) report.push({ issue: i.number, merged: false, result: `skipped: waiting on ${depsOf(i).filter((d) => !merged.has(d)).map((d) => `#${d}`).join(', ')}` })
        signal(); break
      }
      await new Promise((r) => { const prev = wake; wake = () => { prev?.(); r() } })
      continue
    }
    inFlight++
    const row = await runIssue(issue).catch((e) => ({ issue: issue.number, merged: false, result: `error: ${e.message}` }))
    inFlight--
    ;(row.merged ? merged : failed).add(issue.number)
    report.push(row)
    log(`#${row.issue}: ${row.result}`)
    signal()
  }
  signal()
}))
return { report }
