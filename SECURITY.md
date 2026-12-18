# Security policy

## Supported versions

Only the latest `v1.x` release receives fixes.

## Reporting a vulnerability

Please **do not open a public issue** for security problems. Use GitHub's private reporting:
**Security > Report a vulnerability** on https://github.com/0x5t4l1n/CVEDocs/security/advisories/new

Include what you found, how to reproduce it, and the version. You can expect an acknowledgement
within a few days.

## Scope notes

- CVEDocs renders repository content in the browser. README HTML is sanitized with DOMPurify, and the
  page ships a strict Content-Security-Policy (scripts and styles only from the site itself, network
  access only to `api.github.com` and `raw.githubusercontent.com`). XSS and sanitizer bypasses are in scope.
- The local `cvedocs serve` command binds to `127.0.0.1` only and rejects path traversal. Bypasses are in scope.
- The curl/wget "run" one-liners are copy-only by design and are not a vulnerability.
