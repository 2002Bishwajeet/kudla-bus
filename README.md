![Mangalore Bus: Ride Mangalore like a local.](docs/brand/banner.png)

# Mangalore Bus

**Open it: https://mangalorebus.in/**

**Ride Mangalore like a local.**

Mangalore Bus is a tiny, offline-first web app for Mangalore city buses: it finds your bus, the stop to catch it and when to get off. No install, no account: open the link once on any phone and it keeps working in airplane mode.

<p>
  <img src="docs/screenshots/nearby.png" alt="Nearby: the closest stops with their bus numbers" width="200">
  <img src="docs/screenshots/plan.png" alt="Plan: a direct 45C from State Bank to Katipalla Kaikamba with fare" width="200">
  <img src="docs/screenshots/route.png" alt="Route 45C with its stops in order" width="200">
  <img src="docs/screenshots/trip.png" alt="Trip on the map: take the 45C, get off at Katipalla Kaikamba" width="200">
</p>
<p>
  <img src="docs/screenshots/desktop.png" alt="On a computer: the nearest stops beside the map" width="820">
</p>

## Install it

- **Android (Chrome):** open the link, tap the ⋮ menu, then **Add to Home screen**.
- **iPhone (Safari):** open the link, tap **Share**, then **Add to Home Screen**. This also keeps the app working offline: iOS may clear a site's saved data after a week unless it is on the Home Screen.

## What it does

- **Nearby:** the 3 closest stops, the walk, and the buses that stop there. Location is asked for only when you tap. **Walk there** opens walking directions in Google Maps.
- **Plan:** up to 3 trip options: which stop, which bus, where to get off, any change, or just walk when that is quicker.
- **Frequencies and fares:** how often each bus comes ("about every 10 min"), departure times where known, and the fare with the student concession.
- **Routes:** every route with its stops in order and its operator; filter by private or KSRTC buses.
- **Approximate stops:** stops we only know roughly are marked as such and drawn as an area on the map. Riders send the real spot with **Fix this stop** on stop cards, stop pages and route pages, or **Mark the real stop** on Trip and Plan.
- **Wrong bus?** reports: say what is wrong and it sends straight from the app, with no account. Offline, it waits and sends when you are back online.
- **Get-off alert:** during a trip your phone buzzes one stop before yours.
- **Search** in English, ಕನ್ನಡ and हिन्दी, tolerant of spelling variants: stops, buses and places (shops, restaurants, landmarks), offline. If nothing matches, **Search online**, paste a Google Maps link or coordinates, or choose on the map.
- **Maps:** a lazy map with an offline download; every answer still works as a list without it.
- **Desktop:** on a computer, the list and the route, trip or map sit side by side, and search opens as a dropdown.

What changed in each release is in [`CHANGELOG.md`](CHANGELOG.md).

## Still needs a human

- Kannada (`kn.json`) and Hindi (`hi.json`) strings **need review** by native speakers before the link is shared widely.
- About 100 stops are only approximate: help map them in OpenStreetMap ([#106](https://github.com/2002Bishwajeet/mangalore-bus/issues/106)).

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

Use **Report a problem** in the app (Settings → About), or **Wrong bus?** on a route or trip. No account is needed.

Developers can [open an issue](https://github.com/2002Bishwajeet/mangalore-bus/issues/new). Every confirmed field report becomes a golden trip in `tests/golden-trips.json` before it is fixed.

## Data sources

Routes and their stops come mainly from [MangaluruBus (mangaluru-bus.in)](https://mangaluru-bus.in/). Wikipedia's *Mangaluru City Bus routes* and [Mangalore-Bus-Routes](https://github.com/mrkushalsm/Mangalore-Bus-Routes) add frequencies and the routes MangaluruBus lacks, and the [Mangalore India blog](https://mangaloreindia.blogspot.com/p/local-bus-transport.html)'s older city bus list adds a few more no other source has; stop positions come from MangaluruBus and OpenStreetMap contributors. Departure times for KSRTC routes come from KSRTC's public Mangaluru bus stand timetable (ksrtc.karnataka.gov.in). Some stop positions come from riders' stop marks and a few from the owner's corrections, see [NOTICE.md](NOTICE.md). `npm run data:fetch`, `npm run data:fetch:mbus`, `npm run data:fetch:blog` and `npm run data:fetch:ksrtc` snapshot them into `data/raw/`.

## Licence

Code: [MIT](LICENSE). Data: ODbL and CC BY-SA, see [DATA_LICENSE.md](DATA_LICENSE.md). Third-party notices: [NOTICE.md](NOTICE.md).

## Support

[Sponsor on GitHub](https://github.com/sponsors/2002Bishwajeet), or pay with UPI from Settings → About in the app.

## Privacy and terms

[Privacy policy](PRIVACY.md) and [terms of use](TERMS.md). The app shows both under Settings → About.
