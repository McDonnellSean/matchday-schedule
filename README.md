# First Whistle

A personal schedule app for the teams Sean follows:

- Los Angeles Lakers (NBA)
- Arsenal (Premier League & Champions League)
- Real Madrid (La Liga & Champions League)
- UEFA Champions League (all matches)

It's a progressive web app (PWA): open the site in Safari on iPhone and choose
**Share → Add to Home Screen** to use it like a native app.

Schedules load live in the browser from ESPN's public API — no backend, no build
step. The app shell is cached by a service worker so it opens instantly, and the
last loaded schedules are kept in local storage for offline viewing.

## Files

- `index.html` — page structure
- `style.css` — styling
- `app.js` — schedule loading and rendering
- `sw.js` — service worker (offline shell)
- `manifest.webmanifest` — PWA manifest
- `icons/` — app icons
