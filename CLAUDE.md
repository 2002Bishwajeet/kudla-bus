# CLAUDE.md — Kudla Bus

Read `AGENTS.md` for layout, conventions, testing and the agent harness. `docs/SPEC.md` is the product spec: what to build, the budgets, and what not to build.

## 1. Think before coding
- State assumptions. If the spec or an issue is ambiguous, say so; don't pick silently.
- If a simpler approach meets the spec, take it and say why.

## 2. Simplicity first
- Minimum code that meets the spec. No features, options or abstractions that weren't asked for.
- No error handling for impossible cases. If 200 lines could be 50, rewrite it.
- Every byte in the shell counts: the shell budget is 60 KB gzipped, data 100 KB. A new runtime dependency needs a size check in the PR.

## 3. Surgical changes
- Touch only what the issue's Scope names. Match existing style.
- Remove what your change orphaned; leave unrelated dead code alone and mention it.

## 4. Goal-driven execution
- Turn each task into checks: a failing test first, then make it pass.
- Done = typecheck, the related unit tests, build and size budget all pass.

## Rules
- **No attribution, anywhere.** Commits, PR bodies, issues and comments carry no `Co-Authored-By`, no "Generated with Claude Code", no session links.
- Never commit to `main` directly; harness work lands through PRs.
- New logic ships with Vitest tests in `tests/` (fixtures in `tests/fixtures/`).
- Never machine-translate stop or route names (spec: Localisation rules).
- Preact only: no UI component library, no CSS framework, no icon font, no web fonts.
- No `useCallback`/`useMemo` without profiling evidence; derive state during render.
- Agents never run Playwright or anything that starts a browser locally; CI runs e2e. `npx playwright test --list` is fine.

```bash
npm run dev | build | test | size | typecheck
```
