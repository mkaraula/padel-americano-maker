# Marcocano

Marcocano is a mobile-first padel Americano organizer. Add players and courts, generate a rotating doubles draw, save courtside scores, and follow the individual standings.

The app opens in German by default. Use the language selector in the header to switch to English. The app remembers your choice in this browser.

Booking estimates use 30 seconds per rally and 90 seconds between rounds. The booking start and end are on the same day.

Tournaments are stored in the browser on the current device. Clearing site data removes them.

**Export PDF** on Fixtures or Standings downloads A4 sheets with the saved draw, blank court scores, and a results table to fill in by hand.

## Run locally

Serve the repository with a static HTTP server, for example `python3 -m http.server 8000`, then visit [localhost:8000](http://localhost:8000). The app needs no installation or build step.

Select **Install app** on the Tournaments screen to try the home-screen flow. To test the native install prompt on another device, use an HTTPS address.

Run the tournament and storage tests with `node --test` (Node.js 22 or later).

## GitHub Pages

The project will be available at [mkaraula.github.io/marcocano/](https://mkaraula.github.io/marcocano/) after the GitHub repository is renamed to `marcocano`.

The Pages workflow tests the tournament logic and publishes the static files from `main`. Set the repository’s Pages publishing source to **GitHub Actions** to enable the workflow.
