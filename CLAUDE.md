# CLAUDE.md — Mangalore Bus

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

## 4. Clean, modular code
- **No narrating comments.** Comments only for: licence headers, non-obvious behaviour forced by a browser/platform/vendor we can't change, public API doc comments, and issue/spec links for a constraint code can't express. If our own code needs a comment to be understood, rename, extract or type it instead. Rules: `.claude/agents/comment-sicko.md`.
- **Don't repeat yourself.** Before writing a helper, component or style, search for an existing one (`rg`). Shared logic lives in one module; shared UI in `src/ui/`; shared styles in `components.css`. Two near-copies → extract one.
- **Small modules, one job each.** Screens compose `src/ui/` components and call plain `.ts` modules; no business logic in JSX. A file past ~200 lines is a smell: split by responsibility.
- **React (Preact) best practices.** Function components and hooks only. Derive values during render instead of syncing state with effects; effects only for real external systems (geolocation, wake lock, workers, storage events) and always cleaned up. Stable `key`s from ids, never indexes for dynamic lists. Lift state only as far as needed; pass data down, events up. Composition over boolean-prop sprawl. Lazy-load heavy, rarely used code with `import()`. No `useMemo`/`useCallback` without a measured reason.
- **Web interface guidelines.** Semantic HTML first (`button`, `nav`, `main`, `ol`, labels on inputs), keyboard and screen-reader usable, visible focus, respects reduced motion, no layout shift, works at 320 px wide.

## 5. Goal-driven execution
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
