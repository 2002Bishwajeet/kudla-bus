# Changelog

## Unreleased

- The app is now called Mangalore Bus and lives at https://mangalorebus.in/. Your saved places and recent searches stay as they are. If you downloaded the offline map, download it again from Settings.
- On a computer, Nearby shows the list beside the map, Plan and Routes show the trip or route beside the list, and search opens as a dropdown.
- Search finds shops, restaurants, hospitals and other named places offline. When nothing matches, "Search online", paste a Google Maps link or coordinates, or choose the spot on the map.
- "Walk there" on a stop card opens walking directions in Google Maps.
- Approximate stops are marked on Trip and Plan too. "Mark this stop" and "Mark the real stop" send where the bus really stops, and a stop can have its own boarding point for each direction.
- "Wrong bus?" and "Report a problem" (Settings → About) send straight from the app, with no GitHub account. Offline, reports wait and send when you are back online.
- KSRTC departure times come from KSRTC's Mangaluru bus stand timetable.
- A privacy policy and terms of use, in the app under Settings → About.
- Settings → About lists the website, Report a problem, the credits and licences, and the source code.

## 1.0.0

The first release: Mangalore city buses on any phone, in English, ಕನ್ನಡ and हिन्दी, with no install, no account and no server.

### Nearby

- Shows the 3 closest bus stops, how far they are, the walk in minutes, and the bus numbers that stop there.
- Asks for your location only when you tap "Use my location", and says why first. Once allowed, later visits find you on their own.
- If location is off, the card says how to turn it on for your phone, offers "Try again", and points you to search. Last known stops show while it waits.
- Pin a stop and it stays above the list, beside your recent places.
- A stop with many buses folds them under "All N buses".
- "Open in Maps" gives walking directions to a stop in Google Maps.
- Search finds stops, places and bus numbers from the first letter, offline, in all three languages, and forgives local spellings: "Kankanadi" finds Kankanady.

### Plan

- Up to 3 ways to get there: which stop to walk to, which bus, where to get off, and any change of bus.
- Each option shows the walk, how often the bus comes (or its departure times where known), the fare and the student fare.
- When walking is quicker or close enough, walking is one of the options, with directions.
- Choose all buses, private buses or KSRTC buses only.

### Routes

- Every route by number, searchable by number or place, with its stops in order.
- Each route shows its operator, how often it runs, departure times where we have them, and its fare.
- Stops we only know roughly are marked "Approximate location", and stops we cannot place yet are listed so the route still reads in order.
- "I'm here" lets you send the position of a stop we could not place, from the stop itself.
- "Wrong bus?" and "Report a problem" open a prefilled report so a wrong stop, number or fare gets fixed.

### Trip

- "Start trip" follows your ride: how many stops to go, the next stop, and "Get off at X" in large type.
- The trip opens on the map, with a sheet you pull up for the full stop list. Without a map it shows the list.
- One stop before yours, the phone vibrates and shows a notification. The app needs to stay open with the screen on; it keeps the screen awake for you.
- Nothing is marked passed until you are on the bus, and after a change the trip follows the next bus.

### Maps

- "Show map" opens the stops, the route line and where you are. It loads only when you ask for it.
- "Centre on me" follows you, shows how accurate your position is, and can point the way you face.
- Approximate stops show as an area, not a pin.
- On a computer the app uses the width: a side rail, the list, and the route, trip or map beside it, with no pop-up map.
- Phones without WebGL still get every answer as a list, with a note saying why the map is off.

### Settings

- Language (English, ಕನ್ನಡ, हिन्दी), theme (system, light, dark), which buses to show, pinned places and "Clear recents".
- Download the offline map, with its size and progress, or remove it.
- The data date and the app version, the credits and the licences.

### Offline

- After the first visit every screen works in airplane mode.
- New data and app versions install on their own when no trip is running; during a trip the app waits and offers a reload.
- On iPhone a one-time banner explains how to add the app to the Home Screen so it stays offline.

### Data

- 157 routes, mostly from MangaluruBus (mangaluru-bus.in), used with its maintainer's permission, plus Wikipedia, Mangalore-Bus-Routes and four KSRTC city routes (to Bokkapatna, State Bank, Kodikal and Polali). The data area reaches Talapady, Mulki and Moodbidri.
- Stops sit on the real bus stop from MangaluruBus or OpenStreetMap where one is known; the rest are marked approximate.
- How often buses run comes from Wikipedia, matched by route.
- Fares are the current minimum fares (private ₹13, KSRTC ₹15), with the student concession on private buses.
- KSRTC departure times from KSRTC's public Mangaluru bus stand timetable now show on the KSRTC routes they match. Timings: KSRTC (ksrtc.karnataka.gov.in).
