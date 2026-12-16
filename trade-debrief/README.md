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

## Deploy to GitHub Pages

1. Push this folder to a GitHub repo.
2. In GitHub: **Settings → Pages → Build and deployment**
   - Source: **Deploy from a branch**
   - Branch: **main** / **/(root)**
3. Open the Pages URL GitHub shows.

## Notes

- Data is stored in browser IndexedDB (per origin). `localhost` and GitHub Pages use separate databases; use **Settings → Export/Import JSON** to move data.
- After code changes, bump `CACHE` in `sw.js` so clients pick up the new version.
