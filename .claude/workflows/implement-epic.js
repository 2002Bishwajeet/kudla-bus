export const meta = {
  name: 'implement-epic',
  description: 'Implement → simplify → review + verify → fix → PR for agent-ready Kudla Bus issues picked by scripts/harness/select.mjs',
  whenToUse: 'Run via /implement; args = { issues: [{number,title,size,area?,model?,effort?}], repoRoot }',
  phases: [
    { title: 'Implement', detail: 'one worktree per issue, 3 issues at a time; model/effort follow Size' },
    { title: 'Simplify', detail: 'fresh agent trims over-engineering in the diff' },
    { title: 'Check', detail: 'fresh reviewer (bugs, spec) and verifier (commands) in parallel; 2 fix rounds' },
    { title: 'Publish', detail: 'PR on pass, STOP comment + blocked label otherwise', model: 'haiku' },
  ],
}

const REPO = '2002Bishwajeet/kudla-bus'
const MAX_FIX_ROUNDS = 2 // each round re-runs the reviewer + verifier; a third failure needs a human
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

const SHOTS = `If the issue asks for screenshots, its e2e spec must take them itself: \`await page.screenshot({ path: test.info().outputPath('<what>-<theme>.png'), fullPage: true })\` for every state the issue lists (theme via \`page.emulateMedia({ colorScheme })\`). Write the spec but do not run it: CI runs it and uploads the images as the e2e-evidence artifact.`

// Skill routing by Area: UI work loads the design skills named in AGENTS.md "Design".
function skillsFor(issue) {
  const area = (issue.area || '').toLowerCase()
  const s = []
  if (/ui|pwa/.test(area)) s.push('m3-expressive', 'design-taste-frontend', 'mobile-native', 'emil-design-eng')
  if (/ui/.test(area)) s.push('accessibility')
  if (/e2e|ui|pwa/.test(area)) s.push('playwright-best-practices')
  if (!s.length) return ''
  return `This issue touches ${area}. Before writing UI or spec code, read these skills and follow them where they do not contradict docs/SPEC.md (the spec wins: no web fonts, no shadows, no gradients, budgets): ${s.map((n) => `\`~/.claude/skills/${n}/SKILL.md\``).join(', ')}, and \`frontend-design\` if listed in your skills. Skip any file that is missing; read only the parts relevant to what you build.`
}

function implementPrompt(issue) {
  const branch = `agent/${issue.number}-${slug(issue.title)}`
  return `You are implementing GitHub issue #${issue.number} of ${REPO}: "${issue.title}".

1. You are in a fresh git worktree. Run \`pwd\` and \`git fetch origin && git checkout -b ${branch} origin/main\`. If \`node_modules\` is missing, \`ln -s ${repoRoot}/node_modules node_modules\`. If the issue adds a dependency, \`rm node_modules\` first and run \`npm install <pkg>\` through serial.sh so the symlinked tree is not changed.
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

Read \`git diff origin/main...HEAD\` and CLAUDE.md sections 2–3. Cut over-engineering in the lines this branch added: unrequested abstractions or options, single-use helpers, re-implemented stdlib, needless useState/useMemo/useCallback, defensive code for impossible cases, dead code, verbose comments, duplicated logic that an existing module already has, bytes in the shell that buy nothing. Keep behaviour, tests and anything the spec requires (storage try/catch, offline handling, a11y attributes).
If you changed anything: ${HEAVY} Re-run typecheck, the related unit tests and (if src/ changed) build + size that way. If anything fails and you can't fix it quickly, \`git checkout -- .\` to drop your edits. Commit passing edits as \`refactor: simplify #${issue.number}\`. ${NO_ATTRIBUTION} Do not push.
Return the same fields as the implementer (status "done"), with summary = what you removed (or "nothing to simplify").`
}

function reviewPrompt(issue, impl) {
  return `You are the code reviewer for issue #${issue.number} of ${REPO}, branch ${impl.branch}. ${cdInto(impl)}. You are READ-ONLY: never edit, commit or push. Do not run builds or tests (a verifier does that in parallel).

Read the issue (\`gh issue view ${issue.number} -R ${REPO}\`), the docs/SPEC.md sections it names, and \`git diff origin/main...HEAD\` with enough surrounding code to judge it. Report only real problems, each with a concrete failure:
- correctness bugs (wrong result for some input or state, crash, race, off-by-one, timezone, empty data, storage blocked, offline, permission denied);
- spec violations (budgets, browser targets es2019/iOS 15, non-goals built, translated stop names, missing empty/error state the issue asks for, a11y: touch target < 48px, text < 14px, missing labels);
- tests that don't test what they claim, or acceptance criteria with no test;
- files changed outside the issue's Scope.
Not findings: style preferences, naming, "could be cleaner" (a simplifier already ran). blocker = must fix before merge; should-fix = real but minor. Empty list if the diff is sound.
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

Fix each within the issue's Scope; if you judge a reviewer finding wrong, leave the code and say why in your summary. Add a test for each real bug. Re-run only the affected commands. ${SCOPE} ${HEAVY} Commit (\`fix: address review on #${issue.number}\`). ${NO_ATTRIBUTION} If fixing needs work outside the Scope or a STOP condition now applies, return status "stopped". Do not push.`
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
  return `Open the PR for issue #${issue.number} of ${REPO}. ${cdInto(impl)}. Do exactly this:
1. \`gh label create agent-harness --color 5319E7 --description "PR opened by the agent harness" -R ${REPO} 2>/dev/null || true\`
2. \`git push -u origin ${impl.branch}\` (never push to main).
3. Write the PR body to a file: first line \`Closes #${issue.number}\`; \`## Summary\` for a reviewer — what changed and why, rewritten from the notes below (nothing about commits, pushing or PRs); a markdown table \`command | exit | result\` for every check; each check's tail in a \`<details><summary>command</summary>\` block with a fenced code block; the e2e list verbatim if present; remaining should-fix review notes as a list if any; owner-only items as unchecked \`- [ ]\` boxes. ${NO_ATTRIBUTION}
4. \`gh pr create -R ${REPO} --base main --head ${impl.branch} --label agent-harness --title ${JSON.stringify(`${issue.title} (#${issue.number})`)} --body-file <file>\`
Never merge, and do not wait for or poll CI: return the PR URL straight after \`gh pr create\`.

Implementer notes: ${JSON.stringify(impl.summary)}
Checks: ${JSON.stringify(verdict?.checks || [])}
e2e list: ${JSON.stringify(verdict?.e2eList || '')}
Should-fix notes: ${JSON.stringify(shouldFix.map((f) => `${f.file}: ${f.problem}`))}
Owner-only: ${JSON.stringify(verdict?.ownerOnly || [])}`
}

// Simplify unless the issue is S with a small, contained diff.
const COMPLEX = /^(src\/routing\/|scripts\/build-data|src\/sw|vite\.config)/
function needsSimplify(issue, impl) {
  const files = impl.changedFiles || []
  return issue.size !== 'S' || (impl.linesChanged || 0) > 150 || files.length > 4 || files.some((f) => COMPLEX.test(f))
}

async function runIssue(issue) {
  const tag = `#${issue.number}`
  const size = issue.size || 'M'
  const effort = issue.effort || EFFORT[size] || 'high'
  const model = issue.model || (size === 'S' ? 'sonnet' : 'opus')
  let impl = await agent(implementPrompt(issue), {
    label: `implement ${tag}`, phase: 'Implement', schema: IMPL_SCHEMA, isolation: 'worktree', model, effort,
  })
  if (!impl) return { issue: issue.number, result: 'stopped: implementer died' }

  if (impl.status === 'done' && needsSimplify(issue, impl)) {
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
    if (verdict.verdict === 'pass' && !blockers.length) break
    if (round === MAX_FIX_ROUNDS) {
      impl = { ...impl, status: 'stopped', condition: 'checks still failing', details: [...verdict.problems, ...blockers.map((f) => f.problem)].join('; ') }
      break
    }
    log(`${tag}: ${verdict.problems.length} verify problems, ${blockers.length} review blockers — fix round ${round + 1}`)
    const fixed = await agent(fixPrompt(issue, impl, verdict, review), {
      label: `fix ${tag} (round ${round + 1})`, phase: 'Implement', schema: IMPL_SCHEMA, model, effort,
    })
    impl = fixed ? { ...impl, ...fixed, worktreePath: impl.worktreePath, branch: impl.branch } : { ...impl, status: 'stopped', condition: 'fixer died' }
  }

  const pub = await agent(publishPrompt(issue, impl, verdict, review), {
    label: `publish ${tag}`, phase: 'Publish', schema: PUBLISH_SCHEMA, model: 'haiku', effort: 'low',
  })
  return { issue: issue.number, result: pub?.result || `publish failed (${impl.status})` }
}

if (!repoRoot) throw new Error('args.repoRoot is required')
if (!issues.length) return { report: [] }

// LANES workers pull from one queue: at most LANES issues in flight, no barrier between issues.
const queue = [...issues]
const report = []
await parallel(Array.from({ length: Math.min(LANES, queue.length) }, () => async () => {
  while (queue.length) {
    const issue = queue.shift()
    const row = await runIssue(issue).catch((e) => ({ issue: issue.number, result: `error: ${e.message}` }))
    report.push(row)
    log(`#${row.issue}: ${row.result}`)
  }
}))
return { report }
