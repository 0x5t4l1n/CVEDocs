#!/usr/bin/env node
// cvedocs CLI: build a static docs site for a GitHub repository, or preview it locally.
import { cp, mkdir, readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSnapshot } from "../lib/snapshot.mjs";

const SITE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "site");
const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));

const HELP = `cvedocs ${pkg.version}: static docs site for one GitHub repository

Usage
  cvedocs build <owner/repo> [--out <dir>] [--token <token>]
      Fetch the repository and write a ready-to-host site into <dir> (default: ./cvedocs-site).
      Token defaults to $GITHUB_TOKEN / $GH_TOKEN (optional; raises the API limit from 60 to 5000/h).
  cvedocs serve [dir] [--port <n>]
      Preview a built site at http://127.0.0.1:<port> (default dir: ./cvedocs-site, port 8080).
  cvedocs --help | --version

Example
  npx cvedocs build 0x5t4l1n/CVE-2026-150447 --out site && npx cvedocs serve site
`;

function parse(argv) {
  const pos = [], opt = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) { const k = argv[i].slice(2); opt[k] = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : true; }
    else pos.push(argv[i]);
  }
  return { pos, opt };
}

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".txt": "text/plain; charset=utf-8" };

async function build(repo, opt) {
  const out = path.resolve(typeof opt.out === "string" ? opt.out : "cvedocs-site");
  await mkdir(out, { recursive: true });
  await cp(SITE, out, { recursive: true });
  await buildSnapshot({ repo, token: typeof opt.token === "string" ? opt.token : process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "", out: path.join(out, "data"), log: (m) => console.error(`[cvedocs] ${m}`) });
  console.error(`[cvedocs] site ready: ${out}\n[cvedocs] preview: cvedocs serve "${out}"`);
}

function serve(dir, port) {
  const root = path.resolve(dir || "cvedocs-site");
  const srv = createServer(async (req, res) => {
    try {
      let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
      if (p.endsWith("/")) p += "index.html";
      const file = path.resolve(root, "." + p);
      if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403).end("Forbidden"); return; }
      if (!(await stat(file)).isFile()) throw new Error("nf");
      res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" });
      res.end(await readFile(file));
    } catch { res.writeHead(404).end("Not found"); }
  });
  srv.listen(port, "127.0.0.1", () => console.error(`[cvedocs] serving ${root} at http://127.0.0.1:${port}/ (Ctrl+C to stop)`));
}

const { pos, opt } = parse(process.argv.slice(2));
try {
  if (opt.version || pos[0] === "version") console.log(pkg.version);
  else if (opt.help || !pos.length || pos[0] === "help") console.log(HELP);
  else if (pos[0] === "build") { if (!pos[1]) throw new Error("Usage: cvedocs build <owner/repo>"); await build(pos[1], opt); }
  else if (pos[0] === "serve") serve(pos[1], Number(opt.port) || 8080);
  else throw new Error(`Unknown command "${pos[0]}". Run cvedocs --help`);
} catch (e) { console.error(`cvedocs: ${e.message}`); process.exit(1); }
