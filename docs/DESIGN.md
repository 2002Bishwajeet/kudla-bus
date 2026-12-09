# Mangalore Bus design

Material 3 Expressive with the yellow brand (owner decisions, 2026-12-08; issue #53). This file replaces the terracotta theme in `docs/SPEC.md` → "Theme". Where this file and the spec disagree on looks, this file wins. The spec's hard constraints still hold: the budgets, no web fonts, 48 px targets, 4.5:1 contrast and reduced motion.

## The idea

At a Mangalore bus stop, everyone looks for the route number, so it stays the one fixed brand element: **yellow digits on a black plate**, like a bus's LED route board, in the yellow of the Kannada flag. Everything around it is Material 3 Expressive, built on that yellow:

- the yellow field at the top of every screen;
- tonal surfaces that are easy to read in full sun;
- springy shapes that respond to a press.

## Brand

The mark is drawn from Mangalore itself (owner choice, 2026-12-09; issue #195). It mixes two ideas:

- **Tiled Route:** the scalloped, ribbed eave of a red Mangalore-tile roof (the Basel Mission tiles of 1865) over the black plate, like a bus-shelter roof.
- **Kudla Junction:** the Netravati and Gurupura rivers as two dotted route lines that merge into one line at the plate.

The mark has no letters. The plate carries a yellow glyph, the front of a bus (windscreen, two headlights, two wheel stubs), drawn once in `src/ui/brand-glyph.json`. The wordmark "Mangalore Bus" is set as text beside the mark.

| Colour | Hex | Used for |
|---|---|---|
| Brand yellow | `#ffc928` | Icon field, glyph, the bottom band of the link preview and banner |
| Plate | `#141414` | The plate, route lines, wordmark |
| Tile | `#b5532f`, ribs `#7a3522` | The roof |
| Cream | `#fff8ec` | Link preview and banner ground |
| River | `#3b6f86` at 30% | The water under the river lines |

| Asset | Where | What it shows |
|---|---|---|
| `public/icons/icon-192.png`, `icon-512.png`, `apple-touch-icon.png` | Manifest and iOS home screen | Yellow field, black plate with the bus glyph, a six-scallop tile roof over it |
| `public/icons/icon-maskable-512.png` | Manifest (`maskable`) | The same art, inside the 80% safe zone |
| `public/favicon.svg` | Browser tab | The same art, larger, with three scallops so it reads at 16 px |
| `public/og.png` (1200×630) | `og:image` and `twitter:image` (absolute URL from the deploy base) | Cream ground, tile roofline, the two river lines merging into the plate, "Mangalore Bus", ಮಂಗಳೂರು ಬಸ್ in tile, the tagline, a yellow band |
| `docs/brand/banner.png` (1280×320) | Top of `README.md` | The same layout, English only |
| `BrandMark` | App bar (phone) and rail (desktop) | The glyph on a small plate, then the wordmark |
| Tile scallops | Bottom edge of the yellow top field | 8 px scallops in `primary-container`, drawn by a CSS `mask` on `::after`: no image, no layout shift, the same in light and dark |

No line crosses any text. No Yakshagana, Bhuta Kola or Kambala figures, and no tile-factory trademark. The tagline is "Ride Mangalore like a local."

Regenerate every icon, `favicon.svg`, `og.png` and the banner with `npm run brand` (`scripts/gen-brand.mjs`: plain Node, rasterised by `rsvg-convert`, text in DejaVu Sans and Noto Sans Kannada). Commit its output.

## Tokens

`src/styles/tokens.css` is generated, never edited by hand:

```sh
npx tsx scripts/gen-tokens.ts
```

`tests/tokens.test.ts` fails if the file and the generator drift apart. It also checks contrast in both themes: 4.5:1 for every `on-*` role on its pair, for `on-surface`, `on-surface-variant` and `primary` on every surface, and for `inverse-primary` on `inverse-surface`; 3:1 for `filled` against every surface, the alert icon (`on-alert` on `alert`), `secondary` on every surface and `outline` on `surface`.

### Colour

Colour roles come from `@material/material-color-utilities` (a dev dependency, used only at build time). They use `SchemeFidelity` on `#ffc928` at standard contrast. Fidelity keeps the true brand yellow as `primary-container` in light and dark. `scripts/gen-tokens.ts` overrides a few roles, listed in the table.

| Role | Used for |
|---|---|
| `primary-container` / `on-primary-container` | The yellow: the top app bar and field, the active nav indicator, the FAB, selected filter chips, the pressed pin toggle, the map attribution ⓘ. `on-primary-container` is the plate ink `#141414` in both themes, so text and icons on the yellow match the black plate. |
| `primary` / `on-primary` | Text buttons, radios, the loading bar. In dark, `primary` is the yellow at tone 80, so text buttons stand apart from the cream body text. |
| `filled` / `on-filled` | The one filled button per screen, in the route-plate look: the plate black with yellow text in light, the brand yellow with plate-black text in dark (the plate black vanishes on dark surfaces). Not Material roles; set in `scripts/gen-tokens.ts`. |
| `secondary` | The focus ring. On the yellow field the ring is `on-primary-container`, and in the snackbar it takes the text colour. |
| `secondary-container` / `on-secondary-container` | The selected route row in the desktop list pane. |
| `surface` / `on-surface` / `on-surface-variant` | The page and its text; supporting text, icons, hints. |
| `surface-container-low` … `-highest` | Tonal levels instead of borders. Low: sheets, the search view, chips on the yellow field. Container: the nav bar and rail, the map attribution chip. High: cards, list segments, banners, the search bar. Highest: badges, hovered filter chips. |
| `outline` / `outline-variant` | The KSRTC badge outline; outlined buttons, filter chips and dividers. |
| `alert` / `on-alert` | Only "act now": the get-off alert, and the only red in the app. Solid red `#ba1a1a` with white text in light; `#93000a` with `#ffdad6` text in dark. Not Material roles; taken from the error palette in `scripts/gen-tokens.ts`. |
| `inverse-surface` / `inverse-on-surface` / `inverse-primary` | The snackbar and its action. |
| `plate` / `plate-ink` | Fixed `#141414` and `#ffc928` in both themes: `RoutePlate` and the `BrandMark` plate. |
| `plate-edge` | A 1 px edge on plates: `outline-variant` in dark, so the black plate holds its shape on dark cards; `transparent` in light, where the plate's own black shows through. It is a `border` inside the plate's size, not a shadow (the theme allows none) or an `outline` (which ignores `border-radius` before iOS Safari 16.4). |

Rules:

- Container roles are fills, never text colours.
- Plate-ink text always sits on the plate.
- No hex or `rgb()` outside `tokens.css`. `tests/css-rules.test.ts` enforces this for all of `src/`.
- No gradient fills. A gradient may only cut a shape as a `mask` (the tile scallops); the same test enforces it.

### Shape

M3 Expressive corner scale: `--corner-extra-small` 4, `-small` 8, `-medium` 12, `-large` 16, `-large-increased` 20, `-extra-large` 28, `-full`. Every `border-radius` is one of these tokens (or `0` / `inherit`); the test enforces it.

| Element | Shape |
|---|---|
| Cards, the alert, list groups, banners | Large |
| List segments | Extra-small inside a large group, 2 px apart (segmented list) |
| Bottom sheet | Extra-large top corners |
| Search bar | Full |
| Buttons | Full at rest (extra-large), medium when pressed |
| Icon buttons | Full (extra-large); the pressed pin toggle is a large-corner yellow square |
| Chips | Full at rest (large-increased), small when pressed |
| FAB | Large, medium when pressed |
| Nav indicator | Full at rest (large), small when pressed |
| Snackbar, plates | Extra-small |
| Badges | Small |

Shape morph needs a numeric rest corner. A round control's rest corner is the first step at or above half its height, so it draws fully round and still animates. From `9999px` the corner would look full for almost the whole spring.

### Motion

M3 Expressive springs. `scripts/gen-tokens.ts` samples each spring once per frame into a CSS `linear()` curve. Browsers without `linear()` get M3's cubic-bezier for the same token, and with reduced motion every token is `0s`.

| Token | Spring (damping, stiffness) | Duration | Used for |
|---|---|---|---|
| `--spring-fast-spatial` | 0.6, 800 | 350 ms | Shape morph on press, the nav indicator growing in, the get-off alert popping in |
| `--spring-default-spatial` | 0.8, 380 | 500 ms | Sheet open and close, card press, snackbar rise |
| `--spring-fast-effects` | 1, 3800 | 150 ms | State layers, chip colour, the nav indicator fading in |
| `--spring-default-effects` | 1, 1600 | 200 ms | The map dialog fading in and out, snackbar fade |

Every transition and animation uses a spring token. The only exception is the infinite loading pulse, which reduced motion switches off. We left out the slow spatial spring and full-screen transitions. The search view opens without animation, so the keyboard focus lands at once on iOS.

### Type

The phone's system fonts (`--font`) with the M3 type scale. No web fonts: Kannada and Devanagari use the phone's own fonts. Figures are tabular on distances, times, fares and plates. Text is sentence case, with no tracked capitals. Comments and copy use plain words of the trade ("Get off at", "Board at", "every 10 min"), never generic nouns.

| Token | Size / line | Used for |
|---|---|---|
| `--display-small-em` | 36/44, 500 | The number of stops left on a trip (tabular), the largest text in the app |
| `--headline-medium-em` | 28/36, 500 | The trip's "Get off at …" and "Board … at …", the alert headline |
| `--headline-small-em` | 24/32, 500 | Screen titles (`.title`) |
| `--title-large-em` | 22/28, 500 | The top app bar title, the stop in the alert, the trip time |
| `--title-medium` | 16/24, 500 | Card and sheet titles, plan ends, the trip's "Next: …" and "then get off at …" |
| `--body-large` | 16/24, 400 | Body text, the search field, ride strips |
| `--body-medium` | 14/20, 400 | Supporting text, meta, notes, the snackbar, "stops to go", "passed" in ride strips |
| `--label-large` / `-em` | 14/20, 500 / 700 | Buttons, chips, badges, nav labels; `-em` for the selected chip and the active nav label |

Every `font` in the CSS is one of these tokens. Only the plates set their own digit size and weight, and the search field keeps 16 px so iOS does not zoom. `<strong>` uses the browser's bold. `tests/css-rules.test.ts` enforces this.

## Components (one implementation each: `src/ui/` and `components.css`)

| Component | Spec |
|---|---|
| `RoutePlate` | Black plate, yellow 16/700 tabular digits, min-width 44 px, extra-small corners, a `plate-edge` rim in dark. `size="large"` uses 22 px digits: trip cards, the trip screen and the route page's title. Every route number in the app renders through it. |
| `BrandMark` | The bus glyph (inline SVG, `aria-hidden`) on a small plate plus the "Mangalore Bus" wordmark in the app bar. |
| Top app bar and field | A `primary-container` field holding the app bar (mark or title, back and settings icon buttons). On Nearby it also holds the search bar and the pinned and recent chips (`surface-container-low`). Its bottom edge is a row of tile scallops (see Brand) that hangs over the content without taking space. |
| Search bar | M3 search bar: 56 px, full pill, `surface-container-high`, leading search icon, hint in `on-surface-variant`. In the top field it is a button that opens the full-screen search view (`surface-container-low`), whose bar holds a back button, the field and a clear button. The Routes filter uses the same bar with a field and a clear button. |
| Card | `surface-container-high`, large corners, 16 px padding, 12 px apart. Tonal, with no border and no shadow. A card that opens something (stop and trip cards) scales to 98% on press; on desktop the selected one gets a 2 px `on-surface` outline. |
| List | Segmented: large-corner group, rows 56 px on `surface-container-high`, 2 px apart. The stop list on a route is one continuous group so its timeline line is unbroken. |
| `RideStrip` | Vertical line in `on-surface`. Hollow dot = board, filled dot = get off, dotted `on-surface-variant` = walk or passed. |
| Buttons | Filled (`filled`), outlined (`outline-variant`) and text. 48 px, full pill, morph to medium corners on press. One filled button per screen. Text buttons take an 18 px leading icon: open-in-new on Maps links, a map on "Show map", a flag on "Wrong bus?". |
| FAB | 56 px, `primary-container`, large corners, one shape everywhere: Nearby's "Locate me", floating bottom right 16 px above the nav bar (on desktop the map in the detail pane has it, see Wide layouts), where the list pads its end so the last card clears it; and the map's "Centre on me", bottom right over the map. We did not add a "Plan a trip" FAB, because Plan is already a nav destination and Nearby has its one FAB. |
| Filter chips (`OperatorFilter`) | 36 px chips in a 48 px target. Outlined at rest; selected = `primary-container` with a check icon and a bold label. |
| Assist chips | Pinned and recent stops and routes on the yellow field: 36 px, `surface-container-low` with no outline, in a 48 px target. |
| `NavBar` | `surface-container`, 72 px. The active item gets a 56×32 `primary-container` pill that springs in behind the icon, with a bold label. On desktop it becomes the rail list, where the active row is the pill. |
| Alert | `alert` fill with `on-alert` text and a 32 px icon in `on-alert`, `headline-medium-em` headline over the stop name in `title-large-em`. It pops in once with the fast spatial spring; not under reduced motion. Only for the get-off alert. |
| Trip summary | The sheet's peek (the pinned card without the map), biggest first. Before boarding: "Board [plate] at stop" in `headline-medium-em`, room under it for the next departures, "then get off at …" in `title-medium`, the walk or distance in meta, and "Keep the app open…". On board: the stops-left count in `display-small-em` over "stops to go", the ride's plate and End trip in one row, then "Get off at …" and "Next: stop" in `title-medium`; "Keep the app open…" moves to the pulled-up part. While the alert shows, it replaces the "Get off at" line (kept for screen readers). End trip ends at once, with a "Trip ended" snackbar whose Undo brings the trip back. |
| Trip stop list | A `RideStrip`; passed stops fold into one "N stops passed" text button that unfolds them, and the next stop is `aria-current="step"`, which the sheet scrolls to the centre when pulled up. |
| `Snackbar` | `inverse-surface`, `inverse-primary` action. It rises with the default spatial spring. |
| `BottomSheet` | Standard sheet: `surface-container-low`, extra-large top corners, a 32×4 drag handle, no outline. The focus ring wraps only the handle pill. |
| Map attribution | MapLibre's compact control as a `surface-container` chip: a round chip with a yellow ⓘ that expands to the credits on a large-corner chip, wrapping onto a second line on narrow screens so the OSM and Protomaps credit stays readable. It is open on first show and collapses after 4 s, or sooner when the map moves (a drag, or the trip camera following me), so it never sits over the trip map; the credit stays one ⓘ tap away. |
| Map marks | Drawn in the theme's ink, so they read on both basemaps. The route is a yellow line with an ink casing; stops are 6 px surface dots with an ink ring, stops along a trip 3 px dots, the next stop a solid ink dot. The exit stop, approximate or not, is a 9 px ink dot with a 4 px yellow ring and a 16 px name; while the get-off alert is due, an `alert` ring (14 px) circles it, `on-alert` on the dark map so it reads on the dark ground. An approximate stop is a 250 m ink area (12% fill, 18% on dark) with a dashed ink edge and a hollow 6 px ring where it is named. Names sit on whichever side of the dot has room, clear of my dot. |
| Map sheet | The title's first line lines up with the × at the top right; the stop list rows are at least 48 px, centred. When the phone cannot draw the map, "Show map" is replaced by the note "This phone can't show the map; the list has every stop." |
| Empty or error state | One sentence and one action, inside the card or block it belongs to. |
| `LocationPrompt` | Shown on Nearby and Trip until location is allowed; opening the app never asks. A card with a `title-medium` title, one `body-medium` sentence in `on-surface-variant` saying why, and one filled "Use my location" button. When location is off: a "How to turn it on" disclosure (48 px summary), Try again and, on Nearby, an outlined search button. |

## Wide screens

Mobile-first. Wider screens use the room instead of centring a phone column (owner decision, 2026-12-08).

| Width | Layout |
|---|---|
| < 600 px | Phone: one column, 16 px margins, bottom nav bar, yellow top field. |
| 600–1023 px | Tablet: one column up to 720 px, centred; bottom nav bar; the top field spans the width. |
| ≥ 1024 px | Desktop: a 264 px left rail, then two panes on `surface`. The rail has the yellow field at its top with `BrandMark` and search, and the labelled nav below on `surface-container`. The list pane (40% of the content, 320–480 px, so the detail pane keeps at least 400 px at 1024) holds nearby stops, trip options and routes. The detail pane fills the rest with the route stop list or the trip ride strip, its content capped at 640 px and its filled button at 360 px. Selecting a list item fills the detail pane and updates the URL. Until then, Nearby's detail pane maps the stops near me while location is on, and otherwise, like Plan and Routes, shows a placeholder: the pane's full height on `surface-container-low` with large corners, a one-line empty state centred in it. 24 px gutters, one gap value. |

Rules:

- The same components at every width, with no desktop-only variants; wide screens place them differently.
- No modal map on desktop: in the detail pane "Show map" is replaced by the map itself (large corners; 480 px high inside a card, the full height beside the list on Nearby). Only the full-height Nearby map zooms with the wheel; over a map inside a card the wheel scrolls the pane, Ctrl + wheel or a pinch zooms, and one finger scrolls while two move the map; a hint over the map, on an `inverse-surface` chip, says so when the wheel or one finger is used. Offline with no saved map the pane draws no map, and Nearby shows its one-line empty state; it follows the connection, so the map comes back when it does. The trip's map layout follows it the same way. The list's stop cards drop "Show map", and a list trip card names where to board so the options compare at a glance. A walk chosen in the list is not repeated in the pane: the pane leads with "Walk to …".
- Trip on desktop: the sheet is a left column (`clamp(360px, 35%, 440px)`) beside a full-height map, always pulled up with its own scroll, no handle and no rounded top; it comes before the map in keyboard order. When the map cannot load (offline with no saved map), the trip falls back to its list layout without "Show map".
- Hash routes keep working: a route URL on desktop opens with the list and that detail side by side.
- Keyboard order is rail → list → detail.
- Nothing in the phone layout changes.

## Wide layouts

The desktop pass of #208: list-detail and supporting-pane layouts (M3 canonical layouts) that use the width up to 2560 px without stretching any component.

| Screen | At ≥ 1024 px | At ≥ 1600 px |
|---|---|---|
| Nearby | Stop list on the left; the detail pane maps my position and the listed stops at full height. Hovering or focusing a card rings its pin and names it; a click on a pin opens that stop. A chosen stop fills the pane with its buses and its map. | The list is 480 px; the map takes the rest. |
| Plan, Routes | Results or routes on the left; the chosen trip or route on the right, its map 480 px high: a route's under its header, a trip's after the rest of the detail. | The detail text is a column of at most 560 px (under 75 ch) and its map is a supporting pane: fixed beside it from 24 px below the top to 24 px above the bottom, taking all the width that is left. So a route's stops run beside its map, and a trip's map gets the spare width. With no map to draw (offline with no saved map, or no WebGL2) the detail keeps the 640 px column. The From/To card and filter chips stay in the 480 px list. |
| Stop (beside Nearby) | Buses, then the map 480 px high. | The same supporting pane as Plan and Routes. |
| Settings | Two columns of at most 1144 px in all, centred: Language and Theme, then Buses, Offline map, Pinned places, the data version and credits. | The same. |

- Locate me never floats over a card. Once the map in the detail pane has drawn, its "Centre on me" is the Locate button and the list has none; until then, and without a map (offline with no saved map, or a map that fails to load), "Locate me" sits at the end of the list.
- With nothing chosen (Routes, Plan, Nearby before location or with it off), the detail pane is the placeholder above, so at 2048 px the rail, list and placeholder still span the width. Only Nearby loads the map before something is chosen.
- The rail holds `BrandMark`, search, the nav and Settings, and on Nearby the pinned places (up to five) as one column of full-width chips, each on one line. Recents stay in the search view, as on phones, never in the rail.
- No component stretches: cards, the From/To card and chips keep their widths; only the panes and the map grow.
- Visual order is DOM order, so focus follows it: rail, list, detail, and at ≥ 1600 px the supporting-pane map last. Below 1600 px a route's map stays under its header, where it shows. The phone and tablet layouts do not change.

## Screenshots

`docs/design/` holds screenshots of the real app, not mocks. The "evidence screenshots" test in `e2e/shell.spec.ts` takes them at Pixel 5, as `<screen>-light.png` and `<screen>-dark.png`: `nearby-location` (the first-open location card), `nearby`, `search`, `plan`, `plan-options`, `trip`, `routes`, `route`, `route-map` and `settings` (each with a `-end` twin, scrolled to the bottom, when the page is taller than the viewport). CI uploads them in the `e2e-evidence` artifact; a PR that changes the look commits the new set to `docs/design/`.

`e2e/wide.spec.ts` takes the desktop screenshots at 1024×768, 1440×900 and 2048×1080 (`desktop-<width>-<screen>-<theme>`) and the tablet ones, and `e2e/nearby.spec.ts` the location-off card.
