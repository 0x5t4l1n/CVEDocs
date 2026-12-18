// CVEDocs snapshot builder for ONE repository. Node >= 18, no dependencies.
// buildSnapshot({ repo: "owner/name", token?, out }) -> writes <out>/repo.json
import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";

const MAX_FILE = 100 * 1024, MAX_TOTAL = 1024 * 1024;
const SKIP_DIRS = new Set([".git", "node_modules", "__pycache__", ".venv"]);
const IMG = new Set(["png", "jpg", "jpeg", "gif", "svg", "webp", "ico"]);
const TEXT = new Set("md txt py js mjs cjs ts sh bash ps1 json yml yaml toml ini cfg conf html css php rb go rs c h cpp java sql xml csv http req gitignore lock".split(" "));
const TEXT_NAMES = new Set(["readme", "license", "dockerfile", "makefile", "security", "notice"]);

const ext = (p) => (p.includes(".") ? p.split(".").pop().toLowerCase() : "");
const isText = (p) => { const b = p.split("/").pop(); return TEXT.has(ext(b)) || TEXT_NAMES.has(b.toLowerCase()) || b.startsWith("."); };
const strip = (s) => s.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/<[^>]+>/g, "").replace(/[*_`]/g, "").trim();

function parseReadme(md) {
  const title = strip((md.match(/^#\s+(.+)$/m) || [, ""])[1]);
  const fields = {};
  for (const line of md.split(/\r?\n/)) {
    const m = line.match(/^\|\s*\*\*([^*|]+?)\*\*\s*\|\s*(.+?)\s*\|\s*$/);
    if (m) { const k = m[1].replace(/:$/, "").trim(); if (!(k in fields)) fields[k] = strip(m[2]); }
  }
  const src = Object.entries(fields).find(([k]) => /^cvss/i.test(k))?.[1] || fields.Severity || "";
  const cvss = (src.replace(/CVSS:?\s*[34]\.[01]/gi, "").match(/\b(\d{1,2}\.\d)\b/) || [, ""])[1];
  const label = (fields.Severity || "").match(/critical|high|medium|low/i);
  const n = parseFloat(cvss);
  const severity = label ? label[0].toLowerCase() : !cvss ? "" : n >= 9 ? "critical" : n >= 7 ? "high" : n >= 4 ? "medium" : "low";
  return { title, fields, cwe: [...new Set(md.match(/CWE-\d+/g) || [])].slice(0, 5), severity, cvss };
}

export async function buildSnapshot({ repo: FULL, token = "", out = "data", log = () => {} }) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(FULL || "")) throw new Error(`Invalid repository "${FULL}" (expected owner/name)`);
  async function gh(url, raw = false) {
    const headers = { "User-Agent": "cvedocs", Accept: "application/vnd.github+json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    for (let t = 1; t <= 3; t++) {
      const res = await fetch(url.startsWith("http") ? url : "https://api.github.com" + url, { headers });
      if (res.ok) return raw ? res : res.json();
      if (res.status === 404) return null;
      if ((res.status === 403 || res.status === 429) && res.headers.get("x-ratelimit-remaining") === "0")
        throw new Error("GitHub rate limit exhausted. Pass a token with --token or set GITHUB_TOKEN.");
      if (res.status >= 500) { await new Promise((r) => setTimeout(r, 1000 * t)); continue; }
      throw new Error(`${res.status} ${url}`);
    }
    throw new Error(`Gave up on ${url}`);
  }

  const d = await gh(`/repos/${FULL}`);
  if (!d) throw new Error(`${FULL} not found (is it public?)`);
  const branch = d.default_branch;
  const [tree, releases, tags] = await Promise.all([
    gh(`/repos/${FULL}/git/trees/${encodeURIComponent(branch)}?recursive=1`),
    gh(`/repos/${FULL}/releases?per_page=1`), gh(`/repos/${FULL}/tags?per_page=1`),
  ]);
  const entries = ((tree && tree.tree) || [])
    .filter((e) => !e.path.split("/").some((s) => SKIP_DIRS.has(s)))
    .map((e) => ({ path: e.path, type: e.type === "tree" ? "dir" : "file", size: e.size || 0 }));

  const files = {}; let budget = MAX_TOTAL;
  const rawUrl = (p) => `https://raw.githubusercontent.com/${FULL}/${branch}/${p.split("/").map(encodeURIComponent).join("/")}`;
  for (const e of entries.filter((e) => e.type === "file" && isText(e.path) && !IMG.has(ext(e.path)) && e.size <= MAX_FILE).sort((a, b) => a.size - b.size)) {
    if (e.size > budget) continue;
    const res = await gh(rawUrl(e.path), true);
    if (!res) continue;
    const text = await res.text();
    if (!text.includes("\u0000")) { files[e.path] = text; budget -= e.size; }
  }
  const readmePath = Object.keys(files).find((p) => /^readme\.md$/i.test(p)) || "";
  const parsed = parseReadme(files[readmePath] || "");

  const data = {
    schema: 2, generated_at: new Date().toISOString(), full_name: FULL, name: d.name, ...parsed,
    description: d.description || "", stars: d.stargazers_count, forks: d.forks_count, open_issues: d.open_issues_count,
    watchers: d.subscribers_count ?? d.watchers_count, language: d.language || "",
    license: d.license ? d.license.spdx_id || d.license.name : "", topics: d.topics || [], default_branch: branch,
    created_at: d.created_at, pushed_at: d.pushed_at, archived: !!d.archived, size_kb: d.size,
    html_url: d.html_url, clone_url: d.clone_url, releases_url: `${d.html_url}/releases`, tags_url: `${d.html_url}/tags`,
    latest_release: releases && releases[0] ? { tag: releases[0].tag_name, url: releases[0].html_url } : null,
    latest_tag: tags && tags[0] ? tags[0].name : "", readme_path: readmePath, tree: entries, files,
  };
  await mkdir(out, { recursive: true });
  await writeFile(path.join(out, "repo.json"), JSON.stringify(data));
  log(`${FULL}: ${entries.length} entries, ${Object.keys(files).length} text files -> ${path.join(out, "repo.json")}`);
  return data;
}
