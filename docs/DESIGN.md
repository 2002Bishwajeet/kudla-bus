# Kudla Bus design

Owner decision, 2026-12-08: this replaces the terracotta Material 3 theme in `docs/SPEC.md` → "Theme". The reference mock is `docs/design/direction.html` (rendered: `docs/design/direction.png`). Where this file and the spec disagree on looks, this file wins; the spec's hard constraints (budgets, no web fonts, 48 px targets, 4.5:1 contrast, reduced motion) still hold.

## The idea

The route number is what everyone at a Mangalore bus stop looks for, so it is the one thing in colour: **yellow digits on a black plate**, like a bus's LED route board, in the yellow of the Kannada flag. The screens around it are ink on a pale stone ground, readable in full sun. The bold variant puts that yellow behind the top of each screen as one solid field.

## Rules

- **Yellow is a field or a plate, never text on a light surface.** It sits behind ink (`--on-brand`) or as digits on the black plate.
- **Ink chrome.** The one primary action per screen is near-black (`--primary`). Secondary actions are outlined or text.
- **Red only means "act now"**: the get-off alert and real errors.
- **Surfaces**: white cards on the stone ground with a 1px `--border`; no shadows at rest, no gradients, no textures, no tile motif.
- **Radius**: cards 8 px; plates 5 px; pills (search, chips, buttons, nav indicator) fully round.
- **Type**: system font stack only; sizes 13/14/15/16/17/20/22/24 px, weights 400/600/700. Tabular figures on distances, times, fares and plates. Sentence case, no tracked capitals.
- **Comments and copy**: plain words of the trade ("Get off at", "Board at", "every 10 min"), never generic nouns.

## Tokens

```css
:root {
  --ground: #f5f3f1;  --surface: #ffffff; --raised: #ecebe9;
  --border: #e6e3e0;  --rule: #efedeb;    --control: #d4d1ce;
  --text: #0b0b0b;    --muted: #5f5d5b;
  --primary: #141414; --on-primary: #ffffff;
  --brand: #ffc928;   --on-brand: #141414;  /* header field, active nav indicator */
  --plate: #141414;   --plate-ink: #ffc928; /* route numbers */
  --alert: #c4242a;   --alert-bg: #ffedea; --alert-ink: #831c1e;
  --radius-card: 8px; --radius-plate: 5px; --gap: 12px; --margin: 16px;
}
[data-theme="dark"] {  /* also under prefers-color-scheme: dark unless data-theme="light" */
  --ground: #0b0b0b;  --surface: #151515; --raised: #222222;
  --border: #262626;  --rule: #1d1d1d;    --control: #444444;
  --text: #f5f5f5;    --muted: #b4b4b4;
  --primary: #f5f5f5; --on-primary: #0b0b0b;
  --brand: #ffc928;   --on-brand: #141414;
  --plate: #000000;   --plate-ink: #ffc928;
  --alert: #ff6b6b;   --alert-bg: #2c1a1a; --alert-ink: #ffb3ad;
}
```

## Components (one implementation each, in `src/ui/`)

| Component | Spec |
|---|---|
| `RoutePlate` | Black plate, yellow 16/700 tabular digits, 8×9 px padding, min-width 44 px, radius 5. `size="large"` = 22 px digits for trip cards. Every route number in the app renders through it. |
| `BrandMark` | "KB" on a small plate (13/700) + "Kudla Bus" 20/700 wordmark. |
| Top area (bold) | `--brand` field holding the app bar (mark or screen title, settings/back icon button) and, on Nearby, the search field and the pinned/recent chips. Search: white pill, 52 px, 1 px `--on-brand` border. Chips on the field: 36 px pills, white at 55%. |
| `Card` | White, 1 px border, radius 8, 16 px padding, 12 px gap between cards. Title 17/600; meta 14 px `--muted` with tabular figures. |
| `RideStrip` | Vertical line in `--text`; hollow dot = board, filled dot = get off, dotted grey = walk/passed. Rows 15 px, right column = metres, time or stop count. |
| `Button` | Primary: 48 px pill, `--primary` fill. Secondary: outlined. One primary per screen. |
| `NavBar` | White bar, 1 px top border; active item = 56×30 `--brand` pill behind the icon, label 13/600 in `--text`; others `--muted`. |
| `Alert` | `--alert-bg` block, bell icon in `--alert`, 20 px headline in `--alert`, 15 px detail. Used only for the get-off alert and errors. |
| Empty/error state | One sentence + one action, inside the card or block it belongs to. |

## Wide screens

Mobile-first; wider screens use the room instead of centring a phone column (owner decision, 2026-12-08).

| Width | Layout |
|---|---|
| < 600 px | Phone: one column, 16 px margins, bottom nav bar, yellow top field. |
| 600–1023 px | Tablet: one column up to 720 px, centred; bottom nav bar; top field spans the width. |
| ≥ 1024 px | Desktop: a 264 px left rail (yellow field at its top with `BrandMark` and search; labelled nav below on `--surface`, active item = `--brand` pill), then two panes on the ground: a list pane (400–440 px: nearby stops, trip options, routes) and a detail pane filling the rest (route stop list, trip ride strip, later the map). Selecting a list item fills the detail pane and updates the URL; the detail pane shows a one-line empty state until something is chosen. 24 px gutters, one gap value. |

Rules: the same components at every width (no desktop-only variants); hash routes keep working (a route URL on desktop opens with the list and that detail side by side); keyboard order is rail → list → detail; nothing in the phone layout changes.

## Next: Material 3 Expressive (owner decision, 2026-12-08)

After the MVP screens land, the app moves to **Material 3 Expressive** as its design language, keeping the yellow brand. Issue #53 does it centrally (tokens, `src/ui/`, motion), so screens built before then keep using the components above and get converted in one pass. What changes then: M3 colour roles generated around the yellow brand (yellow as `primary-container`, ink on it; neutral surface containers instead of the stone ground), the Expressive shape scale and shape morphing, spring motion, emphasized type, M3 search bar, navigation bar, chips, cards and bottom sheet. What stays: `RoutePlate` (black plate, yellow digits) as the brand element, contrast and size rules, no web fonts.
