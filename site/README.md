# site/: the public demo page

Published to GitHub Pages by `.github/workflows/pages.yml` at
https://mentanew.github.io/blinky-cleaner-agent/

- `index.html`: the landing page (hand-written, no build step).
- `demo.js`, `demo.css`, `images/`: the in-browser recreation of the case-review app (`ui/app`), built from
  El Mehdi El Kasmi's portfolio with `node scripts/export-demo-page.mjs blinky <out>`. The request classifier,
  deletion policy, step builder and output validator are ported from `code/ghost/`; the seven cases, verdicts and
  steps are the submitted `output.csv` rows, and the evidence comes from `dataset/evidence/`.
