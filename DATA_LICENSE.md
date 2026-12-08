# Data licences

The **code** in this repository is MIT licensed (see `LICENSE`). The **bus network data** is not: it is built from sources with share-alike terms, so it carries theirs.

| File | Licence | Why |
|---|---|---|
| `public/data/network.json`, `data/manual/*.json`, `data/report.md` | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) | Built from OpenStreetMap stop coordinates (ODbL). |
| Route numbers, stop orders and bus-stop positions in that output | used with permission, with credit | Taken from [MangaluruBus (mangaluru-bus.in)](https://mangaluru-bus.in/), the main route source, with its maintainer's permission (December 2026). |
| Frequencies, and the routes MangaluruBus lacks, in that output | also [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | Taken from Wikipedia, *Mangaluru City Bus routes*. |
| `public/map/mangalore.pmtiles` | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) | Protomaps basemap extract built from OpenStreetMap. |
| `data/raw/` snapshots | each source's own licence | Kept unmodified for reproducible builds. |

## Attribution (shown in the app's Settings and on the map)

- © OpenStreetMap contributors — https://www.openstreetmap.org/copyright
- Route data: [MangaluruBus (mangaluru-bus.in)](https://mangaluru-bus.in/), Wikipedia contributors (CC BY-SA 4.0), [Mangalore-Bus-Routes](https://github.com/mrkushalsm/Mangalore-Bus-Routes) (MIT). MangaluruBus is the main route source, used with its maintainer's permission; snapshot in `data/raw/mangalurubus/`. Settings links to its website.
- KSRTC routes and departures (`data/manual/ksrtc.json`, `data/manual/timings.json`): entered by hand from KSRTC service announcements reported by [News Karnataka](https://newskarnataka.com) (13 Jun 2026, 4 Oct 2025); each entry cites its article, and the article text is kept in `data/raw/` with its URL and date in `manifest.json`. Nothing is taken from unofficial timetable mirrors such as kempubus.in.
- Map: [Protomaps](https://protomaps.com) © OpenStreetMap

If you reuse `network.json`, keep these notices and share your changes to the data under the same terms.
