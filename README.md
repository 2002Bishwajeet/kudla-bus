# Kudla Bus

Which bus do I take from here to there in Mangalore, and where do I catch it?

Kudla Bus is a tiny, offline-first web app for Mangalore (Kudla) city buses. No install, no account, no server: open the link once on any phone and it keeps working in airplane mode.

- **Nearby** — the 3 closest stops and the buses that stop there.
- **Plan** — up to 3 trip options: which stop, which bus, where to get off, any change.
- **Routes** — every route with its stops, operator, frequency, timings where known, and fare.
- **Live search** in English, ಕನ್ನಡ and हिन्दी, tolerant of spelling variants.
- **Get-off alert** — your phone buzzes one stop before yours.

> Status: early development. Kannada (`kn.json`) and Hindi (`hi.json`) strings **need review** by native speakers before the link is shared widely.

## Develop

```bash
npm ci
npm run dev        # local dev server
npm test           # unit + data validation (Vitest)
npm run build      # typecheck + production build
npm run size       # size budgets: shell ≤ 60 KB gz, data ≤ 100 KB gz
npm run e2e        # Playwright (Pixel 5 Chromium, iPhone 13 WebKit)
```

What the app must do, and its hard limits, are in [`docs/SPEC.md`](docs/SPEC.md). How the code is laid out and how to contribute are in [`AGENTS.md`](AGENTS.md).

## Wrong stop, bus or fare?

Use **Report a problem** in the app, or [open an issue](https://github.com/2002Bishwajeet/kudla-bus/issues/new). Every confirmed field report becomes a golden trip in `tests/golden-trips.json` before it is fixed.

## Data sources

Routes and their stops come mainly from [MangaluruBus (mangaluru-bus.in)](https://mangaluru-bus.in/), used with its maintainer's permission. Wikipedia's *Mangaluru City Bus routes* and [Mangalore-Bus-Routes](https://github.com/mrkushalsm/Mangalore-Bus-Routes) add frequencies and the routes MangaluruBus lacks; stop positions come from MangaluruBus and OpenStreetMap contributors. `npm run data:fetch` and `npm run data:fetch:mbus` snapshot them into `data/raw/`.

## Licence

Code: [MIT](LICENSE). Data: ODbL and CC BY-SA, see [DATA_LICENSE.md](DATA_LICENSE.md).
