# Marcocano repository guide

Marcocano is a mobile-first padel Americano organizer. The main flow is saved tournaments, setup, fixtures, and standings. [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) describes the original product rules. Use the current code and tests for features added since that plan.

## Project layout

- `index.html`, `styles.css`, and `app.js` contain the interface, hash routing, and event handlers.
- `tournament.js` contains draw generation, booking estimates, and standings calculations. Keep this logic independent of the DOM.
- `storage.js` manages versioned tournament records in browser local storage.
- `tournament-pdf.js` exports printable A4 fixtures and blank results sheets using the vendored jsPDF library in `assets/vendor/`.
- `install.js`, `manifest.webmanifest`, and the icons in `assets/` support home-screen installation and browser-specific instructions.

## Product rules to preserve

- Identify players by ID so duplicate names work. A copied roster creates a separate draft with new IDs and the copied names and genders.
- Keep saved draws and scores readable across updates. Score edits and reloads preserve the assigned fixtures.
- Assign each player to at most one court per round. Cover legal teammate pairs and favor even playing time at early stopping points. Restricted draws can require repeats or uneven attendance.
- Booking estimates use 30 seconds per rally and a 90-second break between rounds. The organizer chooses the match total and can finish before the full draw is played.
- Count only saved scores in standings. Zero is a valid saved score. Average points use scored matches, and total points is the default ranking.
- Use the existing navy `#0C2742`, off-white `#FFFCFF`, and yellow `#D6F705` CSS tokens. Primary actions and entered or saved score values use yellow. Keep courtside controls easy to use on a narrow phone.

## Local checks and deployment

- Run `npm test` with Node.js 22 or later. Draw, scoring, storage, and PDF tests live in `tests/`.
- Start a local preview with `python3 -m http.server 8000`. For changes to the interface or routing, check the affected flow at phone width, including reloads when persistence is involved.
- The app runs as static HTML, CSS, and JavaScript with no build step. Use relative asset paths and hash routes so it also works under the GitHub Pages project path.
- A push to `main` triggers `.github/workflows/pages.yml`. If you add a top-level file needed at runtime, include it in the workflow's packaging step. Follow the user's instructions for committing, pushing, and checking the live deployment.
