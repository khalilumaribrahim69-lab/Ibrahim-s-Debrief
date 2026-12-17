# Trade Debrief

Ibrahim's Lab  
Author: Ibrahim Umar  
License: All rights reserved

Local-first trading journal (static web app, IndexedDB). No build step.

## Run locally

```sh
node serve.mjs
# open http://127.0.0.1:8765/
```

## Always-on (recommended, macOS)

Installs a macOS LaunchAgent that starts Trade Debrief on login and auto-restarts it if it stops.

```sh
./scripts/install-service.sh
```

- Local: `http://127.0.0.1:8765/`
- Same Wi-Fi (phone/tablet): `http://<your-mac-lan-ip>:8765/` (installer prints the URL)
- Logs: `~/Library/Logs/trade-debrief-serve.log`
- Health check: `curl http://127.0.0.1:8765/__health`

If macOS asks to allow incoming connections for Node.js, allow it (needed for LAN access).

To stop/remove the background service:

```sh
./scripts/uninstall-service.sh
```

You can also double-click `Start Trade Debrief.command`.

## Deploy to GitHub Pages

1. Push this folder to a GitHub repo.
2. In GitHub: **Settings → Pages → Build and deployment**
   - Source: **Deploy from a branch**
   - Branch: **main** / **/(root)**
3. Open the Pages URL GitHub shows.

## Notes

- Data is stored in browser IndexedDB (per origin). `localhost` and GitHub Pages use separate databases; use **Settings → Export/Import JSON** to move data.
- After code changes, bump `CACHE` in `sw.js` so clients pick up the new version.
