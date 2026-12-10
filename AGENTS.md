# AGENTS.md — Mangalore Bus

Mangalore Bus is an offline-first PWA that tells people in Mangalore which bus to take and where to catch it. The full product spec, budgets and non-goals are in `docs/SPEC.md`; read the sections your task touches (`grep -n '^#' docs/SPEC.md`).

## Stack (decided — do not swap)

Vite + Preact + TypeScript, plain CSS with Material 3 tokens, `vite-plugin-pwa` (Workbox), MapLibre GL JS + pmtiles as a lazy chunk, static deploy to GitHub Pages. Build target `es2019`, no top-level await. Dev-only: `@material/material-color-utilities` (token generation), `tsx` (scripts), Vitest, Playwright, size-limit.

Pages serves the app at the root of https://mangalorebus.in/ (the deploy sets `BASE=/`). Always build URLs from `import.meta.env.BASE_URL`.

## Layout

```
data/raw/            dated source snapshots (Wikipedia HTML, CSV, Overpass JSON); builds read only these
data/manual/         hand-maintained: aliases, stops, ksrtc, corrections, timings, fares (wins over every source)
data/report.md       generated: unmatched stops by impact, ambiguous matches, unconfirmed joins
scripts/             fetch-raw.ts, build-data.ts, gen-tokens.ts (run with tsx)
scripts/harness/     select.mjs, serial.sh — the agent harness
public/data/         network.json (generated, committed)
src/app.tsx          shell + router: Nearby, Plan, Routes tabs; RouteDetail; Settings
src/screens/         one file per screen
src/routing/         worker.ts (Web Worker), plan.ts, search.ts, score.ts — pure functions, unit-tested
src/i18n/            en.json kn.json hi.json (flat keys) + t.ts; only English is in the shell, kn and hi load as their own chunks (loadLang)
src/i18n/legal/      privacy and terms text, loaded with the lazy Privacy screen (never from the shell)
src/styles/          tokens.css (generated), base.css, components.css
src/map/             lazy MapView (never imported from the shell)
tests/               Vitest: unit + data validation; fixtures/ holds the 5-route toy network
tests/golden-trips.json  real journeys verified on the street
e2e/                 Playwright specs (CI only)
```

## Conventions

- Pure logic (routing, search, scoring, fares, formatting, storage) lives in plain `.ts` modules with no Preact imports, so it is testable in Node.
- Screens compose; logic goes in modules or small hooks. Keep components few and flat.
- `localStorage` keys are `mb:v1:*`; every read/write goes through one try/catch helper (storage may be blocked).
- Strings: `t('key')` from `src/i18n/t.ts`; missing key falls back to English. Numbers and distances via `Intl.NumberFormat` for the chosen locale.
- Stop/route display names come from `network.json` (`name.kn`/`name.hi` only when OSM had them); never translate them.
- Icons: about 10 inline SVGs from Material Symbols, in one module.
- Commit messages: conventional commits (`feat:`, `fix:`, `refactor:`, `test:`, `chore:`), referencing the issue (`#12`). No attribution lines.

## Design (UI work)

**Read `docs/DESIGN.md` before any UI work.** It is the source of truth for colour roles, shape, motion, type and components: Material 3 Expressive built on the brand yellow, with yellow-on-black route plates, a yellow top field and the error colours only for the get-off alert. `docs/design/` holds light and dark screenshots of every phone screen from the e2e evidence test. Every route number renders through `RoutePlate`; shared UI lives once in `src/ui/`.

Skills to load for UI issues (installed in `~/.claude/skills/`; skip any that is missing):

| Work | Skills |
|---|---|
| Any screen, component or styling | `m3-expressive`, `design-taste-frontend`, `frontend-design` |
| Any Preact component or hook | `vercel-react-best-practices`, `vercel-composition-patterns` (React rules apply to Preact; skip the Next.js/server parts) |
| Review of any UI change | `web-design-guidelines` |
| Comments in any diff | `.claude/agents/comment-sicko.md` (also `/pstack:no-comments` interactively) |
| Phone layout, touch, PWA, safe areas | `mobile-native` |
| Motion, sheets, transitions | `emil-design-eng` |
| Accessibility pass | `accessibility`, `web-design-guidelines` |
| Playwright specs | `playwright-best-practices` |

The spec wins over a skill when they disagree (for example: no web fonts, no shadows, 200 ms standard easing only).

## Testing

| Layer | Command | Where |
|---|---|---|
| Data validation + unit | `npm test` (Vitest) | `tests/` |
| Typecheck + build | `npm run build` | — |
| Size budgets | `npm run size` (after build) | `.size-limit.json` |
| End to end | `npm run e2e` — **CI only for agents** | `e2e/`, Pixel 5 Chromium + iPhone 13 WebKit |
| iOS Safari | CI only, never local | `e2e/ios/`, `.github/workflows/ios-safari.yml` |

### iOS Safari

The `iphone-webkit` project is Linux WebKit at an iPhone size, not iOS Safari. `.github/workflows/ios-safari.yml` runs the built app in real Mobile Safari on an iPhone 15 simulator (macOS runner, Appium XCUITest, located at State Bank bus stand) with `node e2e/ios/safari-check.ts`: real taps through Nearby, search, tab switches, Plan's From search, Fix this stop and Settings → About, each with a screenshot and the geometric checks in `e2e/ios/checks.ts` (unit-tested in `tests/ios-checks.test.ts`). It runs on `workflow_dispatch` and on PRs labelled `ios-check` (the harness adds the label for `ui`, `app` and `pwa` issues); it is not a required check. Screenshots and `summary.md` are the `ios-safari` artifact, and the table is in the job summary. Agents never run it, the simulator or Appium locally. Functions in `checks.ts` that run in Safari are sent as source, so they use nothing outside their own body, and the script runs on Node's own type stripping (not tsx).

`worker/` is the report worker (spec: Report worker), the app's only backend: a plain `fetch` handler in `worker/src/index.ts` with a D1 table from `worker/schema.sql`. It has its own `package.json` (only `wrangler`, never imported by the app), `tsconfig.json` (`npx tsc -p worker`) and `wrangler.toml`; `.github/workflows/worker.yml` deploys it on pushes to main that touch `worker/` and skips when the Cloudflare secrets are missing. Test it with `npx vitest run tests/worker.test.ts`: the tests call the handler directly with a fake D1 binding over an in-memory `node:sqlite` database loaded from `schema.sql`, and a stubbed `fetch` for the GitHub API, so no Miniflare, wrangler or network is needed. `worker/src/issues.ts` writes and files the GitHub issues for rider reports. A schema change goes in `schema.sql` and as a numbered file in `worker/migrations/` for the existing database.

Owner step (once, also on the #30 checklist): create a fine-grained GitHub token with Issues read/write on `2002Bishwajeet/mangalore-bus` only, then in `worker/` run `npx wrangler secret put GITHUB_TOKEN`, `npx wrangler d1 migrations apply DB --remote` and `npx wrangler deploy`. Until `GITHUB_TOKEN` is set, rider reports are stored but no issues are opened.

E2E specs that the issue wants as evidence save screenshots with `page.screenshot({ path: test.info().outputPath('<what>.png') })`; CI uploads them as the `e2e-evidence` artifact.

## Agent harness

Work is tracked as GitHub issues in `2002Bishwajeet/mangalore-bus`. `/implement <issue#…>` runs the `implement-epic` workflow (`.claude/workflows/implement-epic.js`):

1. **Implement** — one git worktree per issue; model and effort follow the issue's `Size`/`Model`/`Effort` metadata (S → Sonnet medium, M → Opus high, L → Opus xhigh).
2. **Simplify** — a fresh agent cuts over-engineering, duplication and comment noise (comment-sicko rules) from the branch diff.
3. **Review** — a fresh agent looks for correctness bugs and spec violations in the diff; high-effort for L issues.
4. **Verify** — runs the issue's Verification commands (scoped), checks acceptance boxes; one fix round on failure.
5. **Publish** — push, open the PR (label `agent-harness`), or record a STOP on the issue. CI's `e2e-evidence` job pushes every screenshot the PR's specs took to the `agent-evidence` branch and keeps one gallery comment on the PR.
6. **Land** — a fresh agent waits for CI, opens the e2e screenshots of every screen the change touches (every PR, whatever its area) and judges each against the issue's Goal, never merging on green checks while one contradicts it; reads the diff against the Scope and the spec, squash-merges, and removes the worktree and branch. Failed CI or a rejected screenshot gets up to 2 fix rounds. Drafts and `hold` PRs are left open; unchecked owner-only boxes are copied to the owner checklist (#30) and do not block.

Issues start as soon as the issues they depend on have merged (3 lanes), so a run covers a whole dependency graph. Heavy commands run through `scripts/harness/serial.sh` (one at a time on the machine).

### Issue format (required for `agent-ready`)

```
## Goal            one paragraph
## Scope           files/dirs the change may touch
## Spec            the docs/SPEC.md sections to follow
## Acceptance criteria   - [ ] boxes
## Verification    backticked commands, in order
## STOP conditions when to stop and report instead of improvising
## Metadata
Size: S | M | L
Depends on: none | #1, #2
Area: data | routing | ui | pwa | ci
Model: opus | sonnet        (optional)
Effort: low | medium | high | xhigh   (optional)
```
