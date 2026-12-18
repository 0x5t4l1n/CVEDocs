# Contributing

Thanks for helping. CVEDocs is deliberately small: plain HTML, CSS and vanilla JavaScript, Node 18+
with no dependencies. Please keep it that way.

## Setup

```bash
git clone https://github.com/0x5t4l1n/CVEDocs && cd CVEDocs
node bin/cvedocs.mjs build owner/repo --out /tmp/site
node bin/cvedocs.mjs serve /tmp/site          # http://127.0.0.1:8080
```

Edit files in `site/` and reload (run `build` again only to refresh repo data).

## Before opening a pull request

- `node --check bin/cvedocs.mjs lib/snapshot.mjs site/assets/cvedocs.js`
- Check the site in light and dark mode and at a phone width.
- Keep it black and white (greys only), and keep the Content-Security-Policy intact: no inline scripts or styles, no CDNs.
- Add a line to `CHANGELOG.md`.

## Ideas welcome

Pre-rendered pages for search engines, more language highlighting, and per-repo theming via `cvedocs.config.json`.
