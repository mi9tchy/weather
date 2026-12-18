# Weather for LG webOS TV

An unofficial weather app for LG TVs running **webOS 4.0 or newer** (2018 models onwards), built for the
remote control and a 10-foot screen. Forecasts come from the BBC Weather feeds that the
[bbcweather](https://github.com/CodeHex/bbcweather) project uses, with
[Open-Meteo](https://open-meteo.com/) as an automatic backup and for place search.

Unofficial app, not affiliated with the BBC or LG.

## Features

- Current conditions with the nearest BBC weather station's latest observation
- 10-day forecast with temperature range bars; move through the days to preview each one
- Hour-by-hour strip (next 24 hours, or a chosen day) with a temperature curve, chance of rain and wind
- Detail tiles: wind and gusts, chance of rain, humidity, pressure trend, visibility, sunrise and sunset, UV,
  pollen and air pollution
- Up to 12 saved places, with a home place that opens on start
- Animated sky that follows the weather and the time of day at the place (rain, snow, stars, lightning)
- Ambient mode: a clock-and-weather screen that drifts slowly across the panel (OLED-friendly)
- °C/°F, mph/km/h/m/s and 12/24-hour clock; defaults follow the TV's language and region
- Works offline from the last saved forecast and refreshes every 15 minutes

## Remote control

| Button | Action |
| --- | --- |
| Arrows, OK | Move and select |
| BACK | Close a panel, return to "now", or leave the app |
| Red | Your places (add, remove, choose the home place) |
| Green | Refresh |
| Yellow | Switch °C / °F |
| Blue | Ambient mode |
| CH + / CH − | Next or previous place |
| 1–9, 0 | Jump to place 1–10 |
| Gear (top right) or INFO | Settings |

The Magic Remote pointer works too: point and click, and use the wheel to move through rows.
In the search panel the number keys type digits and a USB keyboard types letters.

## Install on a TV

You need the `.ipk` package: build it as below (it lands in `dist/`).

### Developer Mode (no root)

1. Create a free account at [webostv.developer.lge.com](https://webostv.developer.lge.com/).
2. On the TV, install the **Developer Mode** app from the LG Content Store, sign in, turn on
   **Dev Mode Status** (the TV restarts) and then **Key Server**.
3. On the computer, in this folder:
   ```
   npm install
   npx ares-setup-device -a tv -i "host=<TV IP address>" -i "port=9922" -i "username=prisoner"
   npx ares-novacom -d tv --getkey
   ```
   Enter the passphrase shown in the Developer Mode app when asked.
4. Build, install and start the app:
   ```
   npm run build
   npm run tv:install
   npm run tv:launch
   ```

The Developer Mode session runs out after a while (the Developer Mode app shows a countdown and can extend
it); when it lapses, side-loaded apps are removed. [webOS Dev Manager](https://github.com/webosbrew/dev-manager-desktop)
can install the `.ipk` with a graphical interface and keep the session alive.

### Rooted TV with the Homebrew Channel

Install the `.ipk` with webOS Dev Manager, or point `ares-setup-device` at the TV's SSH service as described in
the [webosbrew documentation](https://www.webosbrew.org/develop/).

### Debugging on the TV

`npm run tv:inspect` opens the Web Inspector for the running app (Developer Mode). The package is not minified,
so the code there matches this repository.

## Develop on a computer

```
npm install
npm run serve
```

Open http://localhost:5173 in a 1920×1080 window (or use the browser's device toolbar). Arrow keys, Enter and
Escape/Backspace stand in for the remote; R, G, Y and B are the coloured buttons, I is INFO and
Page Up/Down are CH +/−.

| Command | What it does |
| --- | --- |
| `npm run serve` | Serve `app/` locally |
| `npm run check` | webOS 4 compatibility check (see below) and `appinfo.json` validation |
| `npm run build` | Check, then package `dist/<id>_<version>_all.ipk` and a Homebrew Channel manifest |
| `npm run assets` | Re-render the launcher icons and splash screen from the app's own icon art |
| `npm run tv:install` / `tv:launch` / `tv:inspect` | Install, start or inspect on the TV (`-- <device>` picks another device) |

### Project layout

```
app/                 the webOS app (packaged as-is)
  appinfo.json       id, title, icons, 1920x1080, BACK handled by the app
  index.html         page shell and shared SVG gradients
  css/app.css        all styles; 1rem = 10px on a 1920x1080 canvas
  js/core.js         helpers: storage, HTTP, time zones, units
  js/icons.js        weather icons (SVG) and condition codes for both sources
  js/providers.js    BBC Weather and Open-Meteo, normalised to one model; place search
  js/nav.js          remote-control focus navigation (5-way and pointer)
  js/scene.js        animated sky
  js/views.js        main screen rendering
  js/overlays.js     search keyboard, places, settings, ambient mode
  js/app.js          state, loading, caching, keys, timers, app lifecycle
tools/               build scripts (Node 18+)
```

### webOS 4 compatibility

webOS 4.x runs its web apps on Chromium 53, so the app uses no build step and plain ES2015-era code:
no modules, `async`/`await`, object spread, optional chaining, `??` or trailing commas in calls, and no APIs
newer than Chrome 53 (`padStart`, `Object.values`, `Promise#finally`, `AbortController`, `Element.append`...).
The CSS avoids grid, `gap`, `inset`, `clamp()`/`min()`/`max()`, `backdrop-filter`, `:focus-visible` and 8-digit
hex colours. Focus is drawn with classes rather than DOM focus so old engines never scroll the page.
`npm run check` parses every script as ES2016 and flags these APIs and CSS features before packaging.

## Data sources

- **BBC Weather.** The BBC does not publish a public weather API. The app reads the same JSON feeds the BBC
  Weather website uses (`weather-broker-cdn.api.bbci.co.uk`, as used by bbcweather). They are undocumented and
  can change or stop at any time; the app then switches to Open-Meteo by itself. Keep this to personal,
  non-commercial use.
- **Open-Meteo** ([open-meteo.com](https://open-meteo.com/), CC BY 4.0): backup forecasts and place search.
  Free for non-commercial use. Its certificate chains to Let's Encrypt's root, which some older TV firmware
  does not trust, so if a secure connection to Open-Meteo cannot be made at all the app retries over plain HTTP.
- **GeoNames** ids identify places; the BBC uses the same ids, so a place found through Open-Meteo works with
  both sources.

Settings → About shows these credits in the app. The app has no accounts or analytics. Places and settings stay
in the TV's app storage; place names you search for are sent to Open-Meteo, and place ids and coordinates to the
forecast services.

## Customise before sharing

- Change `id` in `app/appinfo.json` to your own reverse-domain id (lowercase letters, digits, `.` and `-`;
  it must not start with `com.palm`, `com.webos`, `com.lge` or `com.palmdts`), and bump `version` for each release.
- Pick a licence and add it (`package.json` currently says `UNLICENSED`).

## Publishing to the Homebrew Channel

`npm run build` also writes `dist/<id>.manifest.json` with the package's size and SHA-256. Set `BASE_URL`
(where the files will be downloadable, such as a GitHub release) and `SOURCE_URL` (the public source
repository) when building to get absolute links:

```
BASE_URL=https://github.com/<you>/<repo>/releases/download/v1.0.0 SOURCE_URL=https://github.com/<you>/<repo> npm run build
```

In PowerShell: `$env:BASE_URL='https://…'; $env:SOURCE_URL='https://…'; npm run build`.

Before submitting to [webosbrew/apps-repo](https://github.com/webosbrew/apps-repo), read its contribution rules:
apps must be tested on a real TV (say which model and webOS version) and the main pool expects a public source
repository.
