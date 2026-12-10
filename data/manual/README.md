# Route corrections

`corrections.json` holds what riders and the boards at the bus stands tell us. The build applies it last, so a correction always wins over Wikipedia and the CSV. Riders send corrections with "Wrong bus?" in the app; the report worker files each as a `rider-report` issue. Maintainers can use the [route correction form](../../.github/ISSUE_TEMPLATE/route-correction.yml).

## Writing one

Every entry has a `type`, a `source` and a `date` (`YYYY-MM-DD`, the day the source was checked). The build stops if either is missing.

- `source`: the issue it came from (`"#123"`), or the board you read (`"board photo State Bank stand 2026-12-08"`). Add a few words if the issue alone does not say why.
- Stops are stop ids from `public/data/network.json`, in riding order. A stop the network does not have yet goes into `stops.json` first.

| `type` | Fields | Does |
|---|---|---|
| `addRoute` | `number`, `stopIds`, `operator` (`private` by default, or `ksrtc`) | Adds a route the sources do not list. |
| `replaceStops` | `routeId`, `stopIds` | Replaces a route's stops and marks it current. |
| `renumber` | `routeId`, `number` | Gives a route the number on the bus and marks it current. The route id follows the new number; the old one still works (see Old ids). |
| `discontinue` | `routeId` | Removes a route that no longer runs. |

```json
{ "type": "renumber", "routeId": "12", "number": "12A", "source": "#123", "date": "2026-12-08" }
```

Then run `npm run data:build` and check the route in the app and in `data/report.md`.

## Old ids

`id-history.json` is written by `npm run data:build`: every stop, place and route id a build changed, old → new. Never edit it or remove an entry. A correction or timing may use an old id; the build follows the history to the current one, and so does the app for old links, pins and recents. A correction names a route by its id after the corrections above it, so a route `addRoute` made or `renumber` renamed is found under its new id; timings apply after all corrections.
