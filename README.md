# CVEDocs

A tiny static docs site for **one GitHub repository**: stats card, rendered README, file tree,
syntax-highlighted code with Copy buttons, curl/wget one-liners with the file URL filled in, and
file/content search. Black and white, light and dark. No backend, no front-end build, no CDN.

Works for any **public** repo (built for `cve-*` PoC repos, not limited to them).

## Quick start (GitHub Packages)

The package is `@0x5t4l1n/cvedocs` on the GitHub npm registry. GitHub requires a token (any GitHub
account, `read:packages` scope) even to install public packages:

```bash
# one-time: tell npm where the @0x5t4l1n scope lives, and give it a token
echo "@0x5t4l1n:registry=https://npm.pkg.github.com" >> ~/.npmrc
echo "//npm.pkg.github.com/:_authToken=$(gh auth token)" >> ~/.npmrc     # or paste a PAT

npx @0x5t4l1n/cvedocs build owner/repo --out site   # fetch the repo, write a ready-to-host site
npx @0x5t4l1n/cvedocs serve site                    # preview at http://127.0.0.1:8080
```

(PowerShell: use `Add-Content $HOME\.npmrc "..."` for the two lines.) Host `site/` on any static host.
A GitHub token for the build itself is optional (`--token` or `$GITHUB_TOKEN`): it only raises the API
limit from 60 to 5000 requests/hour.

No token wanted? Skip npm entirely: the GitHub Pages workflow below needs none.

## GitHub Pages in 3 steps (automatic, refreshed daily)

1. Copy [`templates/cvedocs.yml`](templates/cvedocs.yml) to `.github/workflows/cvedocs.yml` in your repo.
2. Repo **Settings > Pages > Source: GitHub Actions**.
3. Push, or run the workflow from the Actions tab. Your site: `https://<user>.github.io/<repo>/`.

The workflow is pinned to a version tag (`@v1`), so framework changes never break your site
unexpectedly. Bump the tag when you want updates.

## How it works

- `lib/snapshot.mjs` (Node 18+, no dependencies) reads the repo through the GitHub API once, at build
  time, and writes `data/repo.json`: stats, file tree, README and text files (100 KB per file, 1 MB per repo).
- The site in `site/` reads that snapshot, so visitors never hit API rate limits. If the snapshot is
  missing or older than `staleHours` (24), the browser falls back to the live API (60 requests/hour
  unauthenticated) and shows a notice when that limit is reached.
- Content is the default branch as of the last build.

## Develop

```bash
git clone https://github.com/0x5t4l1n/CVEDocs && cd CVEDocs
node bin/cvedocs.mjs build owner/repo --out /tmp/site && node bin/cvedocs.mjs serve /tmp/site
```

## Custom domain

Settings > Pages > Custom domain, then a DNS `CNAME` record from your subdomain to `<user>.github.io`.
Verify with `curl -sI https://your.domain/data/repo.json` (expect 200).

## Notes

- Hash routing (`/#/f/path`): fine for people, poor for search-engine indexing.
- File contents are shown as text and never executed. The "run" one-liners only copy a command.
- Third-party code: `marked` (MIT) and `DOMPurify` (Apache-2.0/MPL-2.0) in `assets/vendor/`, with licenses.

## License

MIT, see [LICENSE](LICENSE).
