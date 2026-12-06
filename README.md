# GLOBAL SENTINEL: Global Intelligence Dashboard

A live, open-source intelligence dashboard on a 3D globe. It brings together air and naval traffic, critical alerts, wars and escalation, cyber incidents, world markets, satellites, strategic sites and public cameras in one dark operations-centre interface.

It runs entirely on **GitHub Pages**. A **GitHub Actions** job refreshes the data every **5 minutes**, the shortest schedule GitHub allows. You don't need a server.

---

## What's on the map

| Layer | What you see | Source | Refresh |
|---|---|---|---|
| ✈️ **Air traffic** | Civil flights, coloured by altitude and rotated to heading | [OpenSky Network](https://opensky-network.org) (fallback: [adsb.lol](https://adsb.lol)) | 5 min with an OpenSky API client (15 min anonymous), motion-estimated between updates |
| 🛩️ **Military aircraft** | Military flights that broadcast ADS-B publicly | adsb.lol `/v2/mil` | 5 min |
| 🚨 **Aircraft emergencies** | Squawk 7500 / 7600 / 7700 with pulsing marker | adsb.lol | 5 min |
| 🚢 **Naval & shipping** | AIS vessels, coloured by type (cargo, tanker, military, fishing…) | [AISStream.io](https://aisstream.io) (fallback: Digitraffic, Baltic only) | 5 min, positions accumulate |
| ⚠️ **Critical alerts** | Disasters (GDACS red/orange), M4.5+ quakes, cyclones, wildfires, US severe-weather polygons | [GDACS](https://www.gdacs.org), [USGS](https://earthquake.usgs.gov), [NASA EONET](https://eonet.gsfc.nasa.gov), [NOAA NWS](https://www.weather.gov) | 5 min |
| ⚔️ **Conflict theatres** | Curated wars & flashpoints with intensity level | `site/data/static/theaters.json` (you can edit it) | manual |
| 🔥 **Conflict events (24 h)** | Heat map and clusters of media-reported fighting, attacks, posturing and protests | [GDELT 2.0 Events](https://www.gdeltproject.org) | 15 min source, rolling 24 h |
| 💀 **Cyber incidents** | Ransomware leak-site victims by country | [ransomware.live](https://www.ransomware.live) | 5 min |
| 🦠 **Botnet C2** | Active command-and-control servers by country | [abuse.ch Feodo Tracker](https://feodotracker.abuse.ch) | 5 min |
| ⚡ **Internet outages** | Country-level connectivity disruptions | [IODA (Georgia Tech)](https://ioda.inetintel.cc.gatech.edu) | 5 min |
| 🛰️ **Satellites** | ISS, Tiangong, GPS/GLONASS/Galileo/BeiDou, weather, Earth-observation, military, GEO, plus optional Starlink, propagated live with SGP4 | [CelesTrak](https://celestrak.org) | positions every 2 s, orbital elements every 6 h |
| 🛡️ **Military bases** | ~100 publicly documented installations, coloured by alignment | curated | static |
| ◆ **Chokepoints** | Hormuz, Malacca, Bab el-Mandeb, Suez, Panama, Taiwan Strait… | curated | static |
| ☢️ **Nuclear sites** | Major power plants and known fuel-cycle sites | curated | static |
| 🏙️ **Capitals, airports, seaports** | Reference points | [Natural Earth](https://www.naturalearthdata.com) | static |
| 📈 **World markets** | 37 exchanges with index move and live **open/closed** status, plus a ticker for indices, oil, gold, FX (incl. USD/LKR) and crypto | Yahoo Finance (delayed), [CSE](https://www.cse.lk) | 5 min |
| 📹 **Public cameras** | Live HLS video (Caltrans), video clips (TfL London), snapshots (Hong Kong, Finland, Singapore, NYC) and worldwide Windy webcams | operator APIs, [Windy](https://api.windy.com/webcams) | camera list every 30 min; video and images load live |

**Also included:** an **Intel Feed** that merges every source into one timeline (with tabs for Alerts, Conflict, Cyber, Air/Sea, Markets and News). There's a **Global Activity Index** (a composite gauge with a breakdown on hover) and **world clocks**. You get a day/night terminator, dark, satellite and night-lights basemaps, and a globe/flat toggle with auto-rotate. **Country briefs** open when you click any country. Search covers countries, capitals, bases, chokepoints, exchanges and conflicts. The layout works on desktop and mobile, and your layer choices are remembered.

> **About the cameras:** only cameras that their operators publish openly are used: transport agencies (Caltrans, TfL, HK Transport Department, Fintraffic, LTA, NYC DOT) and the Windy webcam network. Unsecured private cameras are never used.

---

## Deploy to GitHub Pages (about 10 minutes)

1. **Create a repository** on GitHub (public is recommended, see *Actions minutes* below) and push this folder to the `main` branch:
   ```bash
   git init && git add . && git commit -m "Global Sentinel dashboard"
   git branch -M main
   git remote add origin https://github.com/<you>/<repo>.git
   git push -u origin main
   ```
2. **Turn on Pages:** go to *Settings → Pages → Build and deployment → Source* and choose **GitHub Actions**.
3. **Add your API keys** (optional but recommended) under *Settings → Secrets and variables → Actions → New repository secret*:

   | Secret | Unlocks | Where to get it (free) |
   |---|---|---|
   | `AISSTREAM_API_KEY` | **Global** ship traffic (without it, only the Baltic Sea is covered) | [aisstream.io](https://aisstream.io): sign in with GitHub, then *API Keys* |
   | `WINDY_API_KEY` | Roughly 1,000 extra webcams worldwide | [api.windy.com/keys](https://api.windy.com/keys): create a *Webcams API* key |
   | `OPENSKY_CLIENT_ID` and `OPENSKY_CLIENT_SECRET` | Higher OpenSky rate limits | [opensky-network.org](https://opensky-network.org/my-opensky/account): *Account → API client* |

4. **Run it:** open *Actions → "Update live data & deploy" → Run workflow*. After about 3 minutes your dashboard is live at `https://<you>.github.io/<repo>/`. From then on, the job runs every 5 minutes by itself.

**Notes**
- **Keep the repository public.** Public repositories get unlimited free Actions minutes. A 5-minute schedule is about 288 runs a day, well over 20,000 billed minutes a month, far more than a private repository's free 2,000. If you must keep it private, change the cron in `.github/workflows/deploy.yml` to `2-59/30 * * * *`.
- **What refreshes every run:** air traffic, military flights, emergencies, ships, alerts, conflict events, cyber and markets. To stay within the providers' limits, some feeds refresh less often and are re-published unchanged in between: news headlines every 15 minutes (GDELT's own update rate), camera lists every 30 minutes, the CISA KEV list hourly and satellite orbits every 6 hours. Without an OpenSky API client, global air traffic refreshes every 15 minutes (the anonymous quota allows about 100 global queries a day), so adding `OPENSKY_CLIENT_ID` and `OPENSKY_CLIENT_SECRET` gives you true 5-minute air traffic.
- **Scheduling:** 5 minutes is GitHub's minimum, and GitHub may delay or skip scheduled runs when it's busy, so expect updates every 5 to 10 minutes in practice. The schedule runs at :02, :07, :12 and so on, away from the busy top of the hour. For exact timing, see *Exact 5-minute timing* below. GitHub also pauses schedules in public repositories after 60 days without commits; the included `keepalive.yml` makes a tiny monthly commit to prevent that.
- **Secrets stay secret:** your keys exist only inside GitHub Actions. The published site contains only the processed data, never the keys.

### Exact 5-minute timing (optional)

The workflow also accepts an external trigger. Any scheduler that can send an HTTP request every 5 minutes (for example cron-job.org or a Cloudflare Worker cron) can start a run on time:

```
POST https://api.github.com/repos/<you>/<repo>/dispatches
Authorization: Bearer <token>
Accept: application/vnd.github+json

{"event_type": "refresh-data"}
```

Use a fine-grained personal access token limited to this one repository, with **Contents: read and write** permission. That service will hold the token, so only use a scheduler you trust. If a run is still going when the next trigger arrives, the next one waits; runs never overlap.

---

## Run it locally

You need **Node.js 22 or newer**. There are no npm dependencies.

```bash
cp .env.example .env        # optional: paste your keys
npm run fetch               # pull all live feeds into site/data/ (takes about 2 minutes)
npm run serve               # open http://localhost:8080
```

`npm run fetch ships cams` refreshes only the sources you name. Add `--force` to refresh feeds that would otherwise wait for their own interval (news, cameras).

If you open the site **before** any data has been fetched, it switches to **direct mode** and loads, straight from the browser, the feeds that allow it: alerts, cameras, Baltic ships, satellites, outages and news. Air traffic, markets and conflict events need the data job.

---

## How it works

```
GitHub Actions (every 5 min)
  └─ scripts/fetch-data.mjs ── one module per source in scripts/sources/
        ├─ fetches & normalises every feed (keys from GitHub Secrets)
        ├─ keeps state between runs in .cache/ (actions/cache):
        │     rolling 24 h of GDELT events, ship names/types, satellite elements,
        │     last good copy of each feed (served with a "stale" flag if a source fails)
        └─ writes compact JSON to site/data/  ─┐
                                               ▼
GitHub Pages serves site/ ──► browser (MapLibre GL globe)
  ├─ polls data/meta.json every 60 s and reloads only the feeds that changed
  ├─ dead-reckons aircraft and ships between snapshots ("Motion estimate")
  └─ propagates satellites live with satellite.js (SGP4)
```

```
site/
  index.html, css/app.css
  js/main.js            bootstrap
  js/config.js          colours, layer list, basemaps  ← start here to customise
  js/data.js            snapshot loading + direct mode
  js/map.js             globe, basemaps, terminator, rotation, hover and click
  js/layers/*.js        traffic, threats, satellites, points, markets, cams
  js/ui/*.js            header, layer panel, intel feed, inspector card, search
  js/shared/normalize.js  parsers shared by the browser and the Node fetcher
  data/static/*.json    curated and reference datasets
  vendor/               MapLibre GL 5, satellite.js, hls.js (bundled, no CDN needed)
scripts/
  fetch-data.mjs, sources/*.mjs, lib/util.mjs, serve.mjs, build-static.mjs
```

## Customising

- **Conflict theatres:** edit `site/data/static/theaters.json`. Each entry has a level (`critical`, `high`, `elevated` or `watch`), a centre, a radius and a summary. They were last reviewed in early December 2026, so keep them current.
- **Bases, chokepoints, nuclear sites, exchanges:** edit the matching JSON files in `site/data/static/`. The ticker symbols are in `exchanges.json` under `ticker` and use Yahoo Finance symbols.
- **Default layers, colours, clocks:** edit `site/js/config.js`.
- **Refresh rate:** change the cron in `.github/workflows/deploy.yml`, and set `UPDATE_INTERVAL_MIN` if you change it.
- **Reference layers:** `npm run build:static` regenerates capitals, airports, ports and country outlines from Natural Earth.

## Data notes and limitations

- **Conflict events** are machine-coded from worldwide news by GDELT. They show where violence is being *reported*, not verified incidents, and geocoding errors happen.
- **Ransomware** entries are claims published by criminal groups on their leak sites (tracked by ransomware.live) and aren't independently verified.
- **AIS and ADS-B** coverage depends on volunteer receivers. Many military and some state vessels and aircraft don't broadcast.
- **Market quotes** come from Yahoo Finance's public endpoints. They're delayed and unofficial, and the endpoints may change. Exchange holidays aren't modelled in the open/closed status.
- **The Global Activity Index** is a heuristic summary of feed activity. It is **not** an official threat level.
- Please respect each provider's terms. For example, OpenSky and Windy are free for non-commercial use, and the Windy free tier requires attribution, which the app shows.

## Credits

Basemaps © OpenStreetMap contributors and © CARTO, imagery © Esri, night lights from NASA Black Marble (GIBS). Map rendering by [MapLibre GL JS](https://maplibre.org) (BSD-3). Orbits by [satellite.js](https://github.com/shashwatak/satellite-js) (MIT). Video by [hls.js](https://github.com/video-dev/hls.js) (Apache-2.0). Reference data from Natural Earth (public domain).

## License

MIT. See [LICENSE](LICENSE).
