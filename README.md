# CVEDocs

[![Release](https://img.shields.io/github/v/release/0x5t4l1n/CVEDocs?color=000&labelColor=555)](https://github.com/0x5t4l1n/CVEDocs/releases)
[![CI](https://img.shields.io/github/actions/workflow/status/0x5t4l1n/CVEDocs/ci.yml?branch=main&label=ci&labelColor=555)](https://github.com/0x5t4l1n/CVEDocs/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-000?labelColor=555)](LICENSE)
[![Package](https://img.shields.io/badge/npm-%400x5t4l1n%2Fcvedocs-000?labelColor=555)](https://github.com/0x5t4l1n/CVEDocs/pkgs/npm/cvedocs)
![Node](https://img.shields.io/badge/node-%3E%3D18-000?labelColor=555)

A tiny, fast **docs site for one GitHub repository**. Point it at a repo and get a
static site with a stats card, the rendered README, a file tree, syntax-highlighted code with Copy
buttons, curl/wget one-liners, and search. Light and dark mode. No backend, no front-end build, no CDN.

Built for CVE and proof-of-concept repositories, but it works for any **public** repo.

**Live demo:** https://cvedocs.w4nn4d13.in/ (this repository, documented by itself)

| Light | Dark |
|---|---|
| ![Light theme](https://raw.githubusercontent.com/0x5t4l1n/CVEDocs/main/docs/screenshot-light.png) | ![Dark theme with a file view and curl/wget commands](https://raw.githubusercontent.com/0x5t4l1n/CVEDocs/main/docs/screenshot-dark.png) |

## Features

- **Repo card and stats:** stars, forks, open issues, watchers, language, license, dates, size, a clone command with Copy, and severity and CWE chips parsed from the README.
- **README rendering:** GitHub-flavoured markdown, sanitized with DOMPurify. Relative links and images are rewritten so they work.
- **File browser:** sidebar tree, directory listings, line-numbered code with Copy, image preview.
- **One-liners:** every file page shows `curl` and `wget` commands with that file's raw URL filled in, both run and download variants.
- **Search:** press `/` to focus the search box. Live suggestions across file names and file contents.
- **Rate-limit safe:** data is a static snapshot built once. The browser calls the GitHub API only as a fallback and stops cleanly at the limit.
- **Locked down:** strict Content-Security-Policy, no third-party requests, nothing is executed.

## Install and use

### Option A: GitHub Pages workflow (no token needed, refreshed daily)

1. Copy [`templates/cvedocs.yml`](templates/cvedocs.yml) to `.github/workflows/cvedocs.yml` in your repo.
2. **Settings > Pages > Source: GitHub Actions.**
3. Push, or run the workflow from the Actions tab. Your site appears at `https://<user>.github.io/<repo>/`.

The workflow is pinned to the `v1` tag, so framework changes never break your site unexpectedly.

### Option B: CLI (any static host)

The CLI is `@0x5t4l1n/cvedocs` on the GitHub npm registry. GitHub requires a token with the
`read:packages` scope even to install public packages:

```bash
# one-time setup
echo "@0x5t4l1n:registry=https://npm.pkg.github.com" >> ~/.npmrc
echo "//npm.pkg.github.com/:_authToken=$(gh auth token)" >> ~/.npmrc   # or paste a personal access token

npx @0x5t4l1n/cvedocs build owner/repo --out site    # fetch the repo, write the site into ./site
npx @0x5t4l1n/cvedocs serve site                     # preview at http://127.0.0.1:8080
```

PowerShell:

```powershell
Add-Content $HOME\.npmrc '@0x5t4l1n:registry=https://npm.pkg.github.com'
Add-Content $HOME\.npmrc "//npm.pkg.github.com/:_authToken=$(gh auth token)"
```

Upload the `site/` folder to GitHub Pages, Netlify, Cloudflare Pages, S3, or any static host.

### Option C: from source

```bash
git clone https://github.com/0x5t4l1n/CVEDocs && cd CVEDocs
node bin/cvedocs.mjs build owner/repo --out /tmp/site && node bin/cvedocs.mjs serve /tmp/site
```

## CLI reference

| Command | What it does |
|---|---|
| `cvedocs build <owner/repo> [--out dir] [--token t]` | Fetches the repo and writes a ready-to-host site (default `./cvedocs-site`). The token defaults to `$GITHUB_TOKEN` or `$GH_TOKEN`. It is optional and raises the API limit from 60 to 5000 requests/hour. |
| `cvedocs serve [dir] [--port n]` | Local preview server on `127.0.0.1` (default port 8080). |
| `cvedocs --version`, `--help` | Version and usage. |

## How it works

```
cvedocs build owner/repo
  |-- lib/snapshot.mjs : GitHub API -> data/repo.json   (stats, tree, README, text files)
  '-- site/            : index.html + assets, copied as is
```

- Text files up to 100 KB each and 1 MB per repo are embedded in the snapshot. Larger files and images load from `raw.githubusercontent.com` on demand.
- If `data/repo.json` is missing or older than `staleHours` (default 24, set in `cvedocs.config.json`), the browser falls back to the live API (60 requests/hour unauthenticated) and shows a notice when that limit is hit. **Refresh stats** fetches current numbers on demand.
- Content reflects the default branch at build time.

## Look

Ink, bone, red and brass in light and dark mode, set as CSS variables at the top of `site/assets/cvedocs.css`.
The `owner` block in `site/cvedocs.config.json` adds a logo, a link and a footer sign, but only on repositories
that belong to `owner.login`. Everyone else gets the same site without them.

## Custom domain

**Settings > Pages > Custom domain**, then a DNS `CNAME` record from your subdomain to `<user>.github.io`.
Verify with `curl -sI https://your.domain/data/repo.json` (expect `200`).

## Limits and notes

- Public repositories only.
- Hash routing (`/#/f/path`) is great for people and poor for search-engine indexing.
- The "run" one-liners only copy a command. Review a file before piping it to an interpreter, and run exploit code only against systems you own or are authorized to test.
- GitHub Packages needs a token to install, even for public packages. Option A needs none.

## Project

[Changelog](CHANGELOG.md) | [Contributing](CONTRIBUTING.md) | [Security policy](SECURITY.md) | [License (MIT)](LICENSE)

Third-party code, vendored unmodified in `site/assets/vendor/` with its licenses:
[marked](https://github.com/markedjs/marked) (MIT) and [DOMPurify](https://github.com/cure53/DOMPurify) (Apache-2.0 / MPL-2.0).
Fonts in `site/assets/fonts/`: Dela Gothic One and Onest, both SIL OFL 1.1, with their licenses.
