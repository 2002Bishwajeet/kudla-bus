# Redirect stub for the old address

The app moved from `2002bishwajeet.github.io/kudla-bus/` to `2002bishwajeet.github.io/mangalore-bus/` (#207). These files are not part of the app build. After renaming the repo to `mangalore-bus`, create a new public repo `2002Bishwajeet/kudla-bus`, copy this folder's files to its root, and publish it with GitHub Pages from the default branch.

- `index.html` and `404.html` send any `/kudla-bus/<path>#<hash>` to the same path and hash under `/mangalore-bus/`. Without scripts, they refresh to the new home page and show a link.
- `sw.js` sits at the old app's service worker URL. It deletes the old app's Workbox caches, unregisters itself and sends open tabs and the installed app to the new address.
- `moved.js` holds the path rewrite both use; `tests/redirect.test.ts` tests it.

Saved places, recents and settings live in localStorage on the same origin, so they carry over. The offline map cache is left alone: the new app moves it on first start.
