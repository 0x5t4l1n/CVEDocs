/* CVEDocs: single-repository docs site. Reads data/repo.json (built by scripts/build-snapshot.mjs);
   falls back to the live GitHub API only if the snapshot is missing or older than cfg.staleHours. */
(() => {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const API = "https://api.github.com", RAW = "https://raw.githubusercontent.com";
  const S = { cfg: { staleHours: 24 }, repo: null, source: "", notes: [] };

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v; else if (k === "text") el.textContent = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v); else el.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return el;
  }
  const a = (href, text) => h("a", { href, ...(/^https?:/.test(href) ? { rel: "noopener noreferrer", target: "_blank" } : {}) }, text);
  const day = (s) => (s ? s.slice(0, 10) : "-");
  const bytes = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);
  const enc = (p) => p.split("/").map(encodeURIComponent).join("/");
  const ext = (p) => (p.includes(".") ? p.split(".").pop().toLowerCase() : "");
  const IMG = new Set(["png", "jpg", "jpeg", "gif", "svg", "webp", "ico"]);
  const rawUrl = (p) => `${RAW}/${S.repo.full_name}/${S.repo.default_branch}/${enc(p)}`;

  async function copy(text, btn) {
    try { await navigator.clipboard.writeText(text); } catch {
      const t = h("textarea"); t.value = text; document.body.append(t); t.select();
      try { document.execCommand("copy"); } finally { t.remove(); }
    }
    const o = btn.textContent; btn.textContent = "Copied"; setTimeout(() => (btn.textContent = o), 1200);
  }
  async function getJSON(u) { const r = await fetch(u, { cache: "no-cache" }); if (!r.ok) throw new Error(`${r.status} ${u}`); return r.json(); }

  // ---- live fallback (unauthenticated: 60 requests/hour; stops cleanly when exhausted)
  async function api(path) {
    const r = await fetch(API + path, { headers: { Accept: "application/vnd.github+json" } });
    if ((r.status === 403 || r.status === 429) && r.headers.get("x-ratelimit-remaining") === "0") {
      S.notes.push(`GitHub API rate limit reached (resets ${new Date(Number(r.headers.get("x-ratelimit-reset")) * 1000).toLocaleTimeString()}).`);
      throw new Error("rate-limited");
    }
    if (!r.ok) throw new Error(`${r.status} ${path}`);
    return r.json();
  }
  async function liveRepo(full) {
    const d = await api(`/repos/${full}`);
    const t = await api(`/repos/${full}/git/trees/${encodeURIComponent(d.default_branch)}?recursive=1`).catch(() => ({ tree: [] }));
    const tree = t.tree.filter((e) => !e.path.split("/").some((s) => [".git", "node_modules"].includes(s))).map((e) => ({ path: e.path, type: e.type === "tree" ? "dir" : "file", size: e.size || 0 }));
    const rp = (tree.find((e) => /^readme\.md$/i.test(e.path)) || {}).path || "";
    return {
      generated_at: new Date().toISOString(), full_name: full, name: d.name, title: "", severity: "", cvss: "", cwe: [], fields: {}, description: d.description || "",
      stars: d.stargazers_count, forks: d.forks_count, open_issues: d.open_issues_count, watchers: d.subscribers_count ?? d.watchers_count, language: d.language || "",
      license: d.license ? d.license.spdx_id : "", topics: d.topics || [], default_branch: d.default_branch, created_at: d.created_at, pushed_at: d.pushed_at, archived: d.archived,
      size_kb: d.size, html_url: d.html_url, clone_url: d.clone_url, releases_url: `${d.html_url}/releases`, tags_url: `${d.html_url}/tags`, latest_release: null, latest_tag: "",
      readme_path: rp, tree, files: {},
    };
  }
  function guessRepo() {
    if (S.cfg.repo) return S.cfg.repo;
    const m = location.hostname.match(/^([^.]+)\.github\.io$/); const seg = location.pathname.split("/")[1];
    return m && seg ? `${m[1]}/${seg}` : "";
  }
  async function load() {
    let snap = null; try { snap = await getJSON("data/repo.json"); } catch {}
    const old = snap ? (Date.now() - Date.parse(snap.generated_at)) / 36e5 > S.cfg.staleHours : true;
    if (snap && !old) { S.source = "snapshot"; return snap; }
    const full = (snap && snap.full_name) || guessRepo();
    if (full) { try { const r = await liveRepo(full); S.source = "live"; return r; } catch (e) { if (e.message !== "rate-limited") S.notes.push(`Live fetch failed: ${e.message}`); } }
    if (snap) { S.source = "snapshot (stale)"; return snap; }
    return null;
  }
  async function fileText(p) {
    if (p in S.repo.files) return S.repo.files[p];
    const r = await fetch(rawUrl(p)); if (!r.ok) throw new Error(String(r.status));
    const t = await r.text(); if (t.length > 1048576) throw new Error("too large"); S.repo.files[p] = t; return t;
  }

  // ---- plain highlighting: bold keywords, dotted strings, italic comments
  const KW = {
    py: "def class return if elif else for while import from as try except finally with lambda pass raise yield in is not and or None True False async await break continue",
    js: "function const let var return if else for while do switch case break continue new this class extends import from export default try catch finally throw async await typeof instanceof in of null undefined true false",
    sh: "if then else elif fi for while do done case esac function in echo export local set exit return curl cd cat rm mkdir",
    ps1: "function param if else elseif foreach for while switch return try catch finally throw $true $false $null",
    php: "function class return if else elseif for foreach while switch case break continue new public private protected static echo use namespace try catch throw null true false",
    c: "int char void long short unsigned struct return if else for while do switch case break continue typedef static const sizeof enum NULL",
    json: "true false null", yaml: "true false null",
  };
  const FAM = { py: "py", js: "js", mjs: "js", cjs: "js", ts: "js", sh: "sh", bash: "sh", ps1: "ps1", php: "php", c: "c", h: "c", cpp: "c", java: "c", go: "c", rs: "c", json: "json", yml: "yaml", yaml: "yaml" };
  const CMT = { py: "#.*", sh: "#.*", ps1: "#.*", yaml: "#.*", js: "\\/\\/.*|\\/\\*[\\s\\S]*?\\*\\/", php: "\\/\\/.*|#.*|\\/\\*[\\s\\S]*?\\*\\/", c: "\\/\\/.*|\\/\\*[\\s\\S]*?\\*\\/", json: "(?!)" };
  const cache = {};
  function highlight(text, lang) {
    const f = document.createDocumentFragment(), fam = FAM[lang];
    if (!fam || text.length > 200000) { f.append(text); return f; }
    if (!cache[fam]) {
      const kws = KW[fam].split(" ").map((w) => w.replace(/[$.*+?^()[\]{}|\\]/g, "\\$&")).join("|");
      cache[fam] = new RegExp(`(${CMT[fam]})|("""[\\s\\S]*?"""|'''[\\s\\S]*?'''|"(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*'|\`(?:\\\\.|[^\`\\\\])*\`)|(\\b0x[0-9a-fA-F]+\\b|\\b\\d+(?:\\.\\d+)?\\b)|((?<![\\w$])(?:${kws})(?!\\w))`, "g");
    }
    const re = cache[fam]; re.lastIndex = 0; let last = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > last) f.append(text.slice(last, m.index));
      f.append(h("span", { class: m[1] ? "tk-c" : m[2] ? "tk-s" : m[3] ? "tk-n" : "tk-k", text: m[0] }));
      last = m.index + m[0].length; if (!m[0].length) re.lastIndex++;
    }
    if (last < text.length) f.append(text.slice(last));
    return f;
  }
  function codeBox(text, lang, label, gutter = true) {
    const body = text.replace(/\n$/, "");
    const n = body.split("\n").length;
    return h("div", { class: "codebox" },
      h("div", { class: "codebar" }, h("span", { text: label || lang || "text" }), h("button", { type: "button", text: "Copy", onclick: (e) => copy(text, e.currentTarget) })),
      h("div", { class: "codebody" }, gutter ? h("pre", { class: "gutter", "aria-hidden": "true", text: Array.from({ length: n }, (_, i) => i + 1).join("\n") }) : null, h("pre", {}, h("code", {}, highlight(body, lang)))));
  }

  // ---- markdown (marked -> DOMPurify -> link/image rewriting)
  function markdown(md, baseDir = "") {
    const clean = window.DOMPurify.sanitize(window.marked.parse(md, { gfm: true }), { FORBID_ATTR: ["style"], FORBID_TAGS: ["style", "form", "input", "button", "iframe"], ADD_ATTR: ["align"] });
    const box = h("div", { class: "prose" }); box.innerHTML = clean;
    const resolve = (u) => { const out = []; for (const p of (baseDir ? baseDir.split("/") : []).concat(u.replace(/^\.\//, "").split("/"))) { if (p === "..") out.pop(); else if (p && p !== ".") out.push(p); } return out.join("/"); };
    box.querySelectorAll("img").forEach((i) => { const s = i.getAttribute("src") || ""; if (!/^(https?:|data:)/i.test(s)) i.setAttribute("src", rawUrl(resolve(s))); i.setAttribute("loading", "lazy"); });
    box.querySelectorAll("a[href]").forEach((el) => {
      const href = el.getAttribute("href");
      if (href.startsWith("#")) { el.addEventListener("click", (e) => { e.preventDefault(); const t = box.querySelector(`[id="${CSS.escape(href.slice(1))}"]`); if (t) t.scrollIntoView(); }); return; }
      if (/^mailto:/i.test(href)) return;
      if (/^https?:/i.test(href)) { el.target = "_blank"; el.rel = "noopener noreferrer"; return; }
      const p = resolve(href.split("#")[0]), e = S.repo.tree.find((x) => x.path === p);
      if (e) el.setAttribute("href", `#/${e.type === "dir" ? "d" : "f"}/${enc(p)}`);
      else { el.setAttribute("href", `${S.repo.html_url}/blob/${S.repo.default_branch}/${enc(p)}`); el.target = "_blank"; el.rel = "noopener noreferrer"; }
    });
    box.querySelectorAll("h1,h2,h3,h4").forEach((x) => { if (!x.id) x.id = x.textContent.toLowerCase().trim().replace(/[^\w\s-]/g, "").replace(/\s/g, "-"); });
    box.querySelectorAll("pre").forEach((pre) => {
      const c = pre.querySelector("code"), lang = ((c && c.className.match(/language-([\w+-]+)/)) || [])[1] || "";
      pre.replaceWith(codeBox((c || pre).textContent, lang, lang || "code", false));
    });
    return box;
  }

  // ---- views
  const sevEl = (r) => (r.severity ? h("span", { class: `sev sev-${r.severity}`, text: r.severity + (r.cvss ? ` ${r.cvss}` : "") }) : h("span", { text: r.cvss || "-" }));
  const notes = () => S.notes.map((n) => h("p", { class: "warn" }, h("b", { text: "Notice: " }), n));
  function page(title, ...nodes) {
    document.title = title ? `${title} - ${S.repo.name}` : S.repo.name;
    const m = $("#content"); m.replaceChildren(...nodes.flat().filter(Boolean)); m.focus({ preventScroll: true }); window.scrollTo(0, 0);
  }

  function stats() {
    const r = S.repo, cmd = `git clone ${r.clone_url}`;
    const dd = (k, v, cls) => h("div", { class: cls }, h("dt", { text: k }), h("dd", {}, v));
    const chip = (label, val, cls) => h("span", { class: `chip ${cls || ""}` }, label ? h("span", { text: label }) : null, h("b", { text: val }));
    return h("section", { class: "hero", id: "stats" }, card(),
      h("div", { class: "chips" },
        r.severity || r.cvss ? chip("Severity", [r.severity, r.cvss].filter(Boolean).join(" "), r.severity ? `sev-${r.severity}` : "") : null,
        r.cwe.map((c) => chip("", c)), r.language ? chip("", r.language) : null, chip("", r.license || "No license")),
      h("dl", { class: "kv" },
        dd("Open issues", a(`${r.html_url}/issues`, String(r.open_issues))), dd("Watchers", String(r.watchers)),
        dd("Created", day(r.created_at)), dd("Last push", day(r.pushed_at)), dd("Branch", r.default_branch), dd("Size", bytes((r.size_kb || 0) * 1024)),
        dd("Clone", h("span", { class: "clone" }, h("code", { text: cmd }), h("button", { type: "button", text: "Copy", onclick: (e) => copy(cmd, e.currentTarget) })), "wide")),
      h("p", { class: "datarow" }, `${S.source}, ${r.generated_at.slice(0, 16).replace("T", " ")} UTC`, h("button", { type: "button", id: "refresh", text: "Refresh stats", onclick: refresh })));
  }
  async function refresh() {
    const b = $("#refresh"); b.disabled = true; b.textContent = "Fetching...";
    try {
      const d = await api(`/repos/${S.repo.full_name}`);
      Object.assign(S.repo, { stars: d.stargazers_count, forks: d.forks_count, open_issues: d.open_issues_count, watchers: d.subscribers_count ?? S.repo.watchers, pushed_at: d.pushed_at, language: d.language || "", license: d.license ? d.license.spdx_id : "", generated_at: new Date().toISOString() });
      S.source = "live"; $("#stats").replaceWith(stats());
    } catch (e) { b.disabled = false; b.textContent = "Refresh stats"; if (e.message !== "rate-limited") S.notes.push(`Refresh failed: ${e.message}`); $("#content").prepend(...notes()); }
  }

  async function viewHome() {
    const r = S.repo; const md = r.readme_path ? await fileText(r.readme_path).catch(() => "") : "";
    const first = !document.querySelector(".crepo");
    page("", notes(), stats(),
      md ? markdown(md, r.readme_path.includes("/") ? r.readme_path.split("/").slice(0, -1).join("/") : "") : h("p", { class: "empty", text: "No README found." }));
    if (first && canMove()) document.fonts.ready.then(() => { const el = $(".crepo"); if (el) spin(el); }).catch(console.error);
  }
  function crumbs(p) {
    const parts = p.split("/").filter(Boolean), out = [a("#/", S.repo.name)];
    parts.forEach((s, i) => { out.push(" / ", i === parts.length - 1 ? s : a(`#/d/${enc(parts.slice(0, i + 1).join("/"))}`, s)); });
    return h("p", { class: "crumbs" }, out);
  }
  function viewDir(p) {
    const pre = p ? p + "/" : "", rt = S.repo.tree;
    const kids = rt.filter((e) => e.path.startsWith(pre) && !e.path.slice(pre.length).includes("/")).sort((x, y) => (x.type === y.type ? x.path.localeCompare(y.path) : x.type === "dir" ? -1 : 1));
    page(p || "Files", crumbs(p), h("h1", { text: p || "Files" }),
      h("table", { class: "list" }, h("thead", {}, h("tr", {}, h("th", { text: "Name" }), h("th", { text: "Size" }))),
        h("tbody", {}, kids.map((e) => h("tr", {}, h("td", {}, a(`#/${e.type === "dir" ? "d" : "f"}/${enc(e.path)}`, e.path.split("/").pop() + (e.type === "dir" ? "/" : ""))), h("td", { text: e.type === "file" ? bytes(e.size) : "" }))))));
  }
  // One-liners with the file's raw URL filled in. Pipe-to-interpreter only for script types.
  const RUN = { sh: "bash", bash: "bash", py: "python3 -", js: "node -", cjs: "node -", mjs: "node --input-type=module -" };
  function cmdBox(p) {
    const url = rawUrl(p), name = p.split("/").pop(), e = ext(p), rows = [];
    if (RUN[e]) {
      rows.push(["Run with curl", `curl -fsSL ${url} | ${RUN[e]}`], ["Run with wget", `wget -qO- ${url} | ${RUN[e]}`]);
    } else if (e === "ps1") {
      rows.push(["Run (PowerShell)", `irm ${url} | iex`], ["Run with curl", `curl -fsSL ${url} | pwsh -Command -`]);
    }
    rows.push(["Download with curl", `curl -fsSL -o ${name} ${url}`], ["Download with wget", `wget -O ${name} ${url}`]);
    return h("section", { class: "cmds" },
      h("p", { class: "note", text: RUN[e] || e === "ps1" ? "Review the file above first. Run exploit code only against systems you own or are authorized to test." : "Download this file:" }),
      rows.map(([label, cmd]) => h("div", { class: "cmdrow" }, h("span", { class: "cmdlabel", text: label }),
        h("code", { text: cmd }), h("button", { type: "button", text: "Copy", onclick: (ev) => copy(cmd, ev.currentTarget) }))));
  }

  async function viewFile(p) {
    const r = S.repo, e = r.tree.find((x) => x.path === p);
    let body;
    if (IMG.has(ext(p))) body = h("div", { class: "imgview" }, h("img", { src: rawUrl(p), alt: p }));
    else try {
      const t = await fileText(p);
      body = /\.md$/i.test(p) ? markdown(t, p.includes("/") ? p.split("/").slice(0, -1).join("/") : "") : codeBox(t, ext(p), p.split("/").pop());
    } catch (err) { body = h("p", { class: "warn" }, `Cannot display this file here (${err.message}). Use the links above.`); }
    page(p, crumbs(p), h("h1", { class: "mono", text: p.split("/").pop() }),
      h("p", { class: "note" }, e ? `${bytes(e.size)} | ` : "", a(`${r.html_url}/blob/${r.default_branch}/${enc(p)}`, "GitHub"), " | ", a(rawUrl(p), "Raw")), cmdBox(p), body);
  }
  async function viewFind(q) {
    const input = h("input", { id: "fq", type: "search", value: q, autocomplete: "off", placeholder: "file name or text in snapshot files" });
    const out = h("ul", { class: "results" });
    const run = () => {
      const t = input.value.toLowerCase().split(/\s+/).filter(Boolean); out.replaceChildren();
      if (!t.length) return;
      const hits = [];
      for (const e of S.repo.tree.filter((x) => x.type === "file")) {
        const nm = e.path.toLowerCase(), txt = (S.repo.files[e.path] || "").toLowerCase();
        if (!t.every((x) => nm.includes(x) || txt.includes(x))) continue;
        const i = txt.indexOf(t[0]); const snip = i >= 0 ? txt.slice(Math.max(0, i - 30), i + 70).replace(/\s+/g, " ") : "";
        hits.push(h("li", {}, a(`#/f/${enc(e.path)}`, e.path), snip ? h("small", { text: "..." + (S.repo.files[e.path] || "").slice(Math.max(0, i - 30), i + 70).replace(/\s+/g, " ") + "..." }) : null));
      }
      out.append(...(hits.length ? hits : [h("li", { class: "empty", text: "No matches." })]));
    };
    input.addEventListener("input", () => { run(); history.replaceState(null, "", `#/find?q=${encodeURIComponent(input.value)}`); });
    page("Find", h("h1", { text: "Find" }), input, out); run(); input.focus();
  }

  // ---- sidebar tree: always open beside the page, folded away on small screens
  const wide = matchMedia("(min-width: 900px)"), fold = () => { $("#files").open = wide.matches; };
  wide.addEventListener("change", fold); fold();
  function tree(cur) {
    const root = {};
    for (const e of S.repo.tree.filter((x) => x.type === "file")) { let n = root; e.path.split("/").forEach((p, i, arr) => { n.k = n.k || {}; n = n.k[p] = n.k[p] || {}; if (i === arr.length - 1) n.e = e; }); }
    const build = (node, pre) => h("ul", {}, Object.keys(node.k || {}).sort((x, y) => { const dx = !!node.k[x].k, dy = !!node.k[y].k; return dx === dy ? x.localeCompare(y) : dx ? -1 : 1; }).map((nm) => {
      const c = node.k[nm], p = pre ? `${pre}/${nm}` : nm;
      return c.k ? h("li", {}, h("details", { ...(!pre || cur === p || cur.startsWith(p + "/") ? { open: true } : {}) }, h("summary", { text: nm + "/" }), build(c, p)))
        : h("li", {}, h("a", { href: `#/f/${enc(p)}`, ...(cur === p ? { "aria-current": "page" } : {}) }, nm));
    }));
    $("#tree").replaceChildren(h("div", { class: "tree" }, build(root, "")));
    if (!wide.matches) $("#files").open = false;
  }

  async function route() {
    if (!S.repo) { document.title = "CVEDocs"; $("#content").replaceChildren(h("h1", { text: "No data" }), h("p", { class: "warn" }, "data/repo.json is missing and GitHub could not be reached. Run the Pages workflow or scripts/build-snapshot.mjs."), ...notes()); return; }
    const hash = location.hash.replace(/^#/, "") || "/", [pp, qs = ""] = hash.split("?"), seg = pp.split("/").filter(Boolean);
    const path = seg.slice(1).map(decodeURIComponent).join("/");
    tree(seg[0] === "f" ? path : "");
    const cur = seg[0] === "d" || seg[0] === "f" ? "#/d/" : seg[0] === "find" ? "#/find" : "#/";
    document.querySelectorAll("#links a").forEach((l) => (l.getAttribute("href") === cur ? l.setAttribute("aria-current", "page") : l.removeAttribute("aria-current")));
    try {
      if (seg[0] === "f") await viewFile(path); else if (seg[0] === "d") viewDir(path);
      else if (seg[0] === "find") await viewFind(new URLSearchParams(qs).get("q") || ""); else await viewHome();
    } catch (e) { console.error(e); page("Error", h("h1", { text: "Error" }), h("p", { class: "warn", text: String(e.message || e) })); }
  }

  const NS = "http://www.w3.org/2000/svg";
  const ICON = { branch: "M9.5 3.25a2.25 2.25 0 1 1 3 2.122V6A2.5 2.5 0 0 1 10 8.5H6a1 1 0 0 0-1 1v1.128a2.251 2.251 0 1 1-1.5 0V5.372a2.25 2.25 0 1 1 1.5 0v1.836A2.5 2.5 0 0 1 6 7h4a1 1 0 0 0 1-1v-.628A2.25 2.25 0 0 1 9.5 3.25Z",
    tag: "M1 7.775V2.75C1 1.784 1.784 1 2.75 1h5.025c.464 0 .91.184 1.238.513l6.25 6.25a1.75 1.75 0 0 1 0 2.474l-5.026 5.026a1.75 1.75 0 0 1-2.474 0l-6.25-6.25A1.752 1.752 0 0 1 1 7.775Zm1.5 0c0 .066.026.13.073.177l6.25 6.25a.25.25 0 0 0 .354 0l5.025-5.025a.25.25 0 0 0 0-.354l-6.25-6.25a.25.25 0 0 0-.177-.073H2.75a.25.25 0 0 0-.25.25ZM6 5a1 1 0 1 1 0 2 1 1 0 0 1 0-2Z",
    star: "M8 .25a.75.75 0 0 1 .673.418l1.882 3.815 4.21.612a.75.75 0 0 1 .416 1.279l-3.046 2.97.719 4.192a.751.751 0 0 1-1.088.791L8 12.347l-3.766 1.98a.75.75 0 0 1-1.088-.79l.72-4.194L.818 6.374a.75.75 0 0 1 .416-1.28l4.21-.611L7.327.668A.75.75 0 0 1 8 .25Z",
    fork: "M5 5.372v.878c0 .414.336.75.75.75h4.5a.75.75 0 0 0 .75-.75v-.878a2.25 2.25 0 1 1 1.5 0v.878a2.25 2.25 0 0 1-2.25 2.25h-1.5v2.128a2.251 2.251 0 1 1-1.5 0V8.5h-1.5A2.25 2.25 0 0 1 3.5 6.25v-.878a2.25 2.25 0 1 1 1.5 0ZM5 3.25a.75.75 0 1 0-1.5 0 .75.75 0 0 0 1.5 0Zm6.75.75a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5Zm-3 8.75a.75.75 0 1 0-1.5 0 .75.75 0 0 0 1.5 0Z" };
  function icon(name) {
    const svg = document.createElementNS(NS, "svg"), path = document.createElementNS(NS, "path");
    svg.setAttribute("viewBox", "0 0 16 16"); svg.setAttribute("width", "16"); svg.setAttribute("height", "16"); svg.setAttribute("aria-hidden", "true");
    path.setAttribute("d", ICON[name]); svg.append(path); return svg;
  }
  function dialMark() {
    const svg = document.createElementNS(NS, "svg"), turn = document.createElementNS(NS, "g");
    const add = (to, tag, attrs) => {
      const el = document.createElementNS(NS, tag);
      Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
      to.append(el);
    };
    svg.setAttribute("viewBox", "-110 -110 220 220"); svg.setAttribute("class", "dial"); svg.setAttribute("aria-hidden", "true"); turn.setAttribute("class", "dial-turn");
    add(turn, "circle", { r: 104, class: "dial-plate" });
    for (let i = 0; i < 60; i++) add(turn, "path", { d: i % 5 ? "M0-97V-90" : "M0-97V-80", transform: `rotate(${i * 6})`, class: "dial-tick" });
    add(turn, "circle", { r: 54, class: "dial-knob" }); add(turn, "circle", { r: 37, class: "dial-cap" }); add(turn, "path", { d: "M0-33V-14", class: "dial-line" });
    svg.append(turn); return svg;
  }
  function card() {
    const r = S.repo, item = (ic, href, txt, label) => h("a", { class: "ci", href, target: "_blank", rel: "noopener noreferrer", "aria-label": label }, icon(ic), h("span", { text: txt }));
    return h("div", { class: "card" }, h("div", { class: "cbody" },
      h("a", { class: "cname", href: r.html_url, target: "_blank", rel: "noopener noreferrer" }, h("span", { class: "cowner", text: `${r.full_name.split("/")[0]}/` }), h("span", { class: "crepo", text: r.name })),
      h("div", { class: "cstats" }, r.latest_tag ? item("tag", `${r.html_url}/tree/${encodeURIComponent(r.latest_tag)}`, r.latest_tag, `Latest tag: ${r.latest_tag}`) : null,
        item("star", `${r.html_url}/stargazers`, String(r.stars), `Stars: ${r.stars}`), item("fork", `${r.html_url}/forks`, String(r.forks), `Forks: ${r.forks}`))), dialMark());
  }

  // ---- motion: the repo name spins in like combination wheels, the dial turns with the page
  const GLYPHS = "ACEHKNRSTX0123456789";
  function spin(el) {
    const text = el.textContent, show = h("span", { "aria-hidden": "true" }); let n = 0, last;
    for (const part of text.split(/(?<=[-_. ])/)) {
      const word = h("span", { class: part.length < 14 ? "wheel-word" : "" });
      for (const ch of part) {
        const turns = 3 + (n % 3), strip = h("span", { class: "wheel-strip" });
        for (let k = 1; k <= turns; k++) { const g = h("i", { text: GLYPHS[(n * 7 + k * 5) % GLYPHS.length] }); g.style.top = `${-k * 100}%`; strip.append(g); }
        strip.append(ch); word.append(h("span", { class: "wheel" }, strip));
        last = strip.animate([{ transform: `translateY(${turns * 100}%)` }, { transform: "none" }], { duration: 1000, delay: n * 35, easing: "cubic-bezier(0.7, 0, 0.2, 1)", fill: "backwards" });
        n++;
      }
      show.append(word);
    }
    el.replaceChildren(h("span", { class: "sr", text }), show);
    if (last) last.onfinish = () => { el.textContent = text; };
  }
  const canMove = () => matchMedia("(prefers-reduced-motion: no-preference)").matches;
  window.addEventListener("scroll", () => { const t = $(".dial-turn"); if (t && canMove()) t.style.transform = `rotate(${window.scrollY * 0.3}deg)`; }, { passive: true });

  // ---- owner branding: shown only on repositories that belong to cfg.owner.login
  function brand() {
    const o = S.cfg.owner;
    if (o?.login?.toLowerCase() !== S.repo.full_name.split("/")[0].toLowerCase()) return;
    $(".logo").removeAttribute("hidden");
    const link = h("a", { class: "out", href: o.url, text: o.name }); $("#links").append(link);
    const sign = $("#sign"); sign.href = o.url; sign.textContent = o.sign || o.name; sign.setAttribute("aria-label", `Go to ${o.name}`); sign.hidden = false;
    const b = $("#motion"), root = document.documentElement;
    const still = (on) => { if (on) root.dataset.still = ""; else delete root.dataset.still; b.textContent = on ? "Play motion" : "Pause motion"; };
    let saved = null; try { saved = localStorage.getItem("logo-still"); } catch {}
    still(saved === "1"); b.hidden = false;
    b.onclick = () => { const on = !("still" in root.dataset); still(on); try { localStorage.setItem("logo-still", on ? "1" : "0"); } catch {} };
  }

  async function boot() {
    try { Object.assign(S.cfg, await getJSON("cvedocs.config.json")); } catch {}
    S.repo = await load();
    if (S.repo) {
      $("#brand").textContent = S.repo.name;
      $("#links").replaceChildren(a("#/", "Readme"), a("#/d/", "Files"), a("#/find", "Find"), a(S.repo.html_url, "GitHub"));
      brand();
      $("#about").textContent = `${S.repo.full_name} | ${S.source} ${S.repo.generated_at.slice(0, 10)} | static mirror of the public repository, nothing is executed`;
    }
    const tb = $("#theme"), sync = () => { const l = document.documentElement.dataset.theme === "dark" ? "Switch to light theme" : "Switch to dark theme"; tb.setAttribute("aria-label", l); tb.title = l; };
    sync(); tb.onclick = () => { const t = document.documentElement.dataset.theme === "dark" ? "light" : "dark"; document.documentElement.dataset.theme = t; try { localStorage.setItem("cvedocs-theme", t); } catch {} sync(); };
    // search: live suggestions, "/" to focus, arrows + Enter
    const q = $("#q"), sug = $("#sug"); let sel = -1, items = [];
    const closeSug = () => { sug.hidden = true; q.setAttribute("aria-expanded", "false"); sel = -1; };
    const mark = () => items.forEach((li, i) => li.setAttribute("aria-selected", String(i === sel)));
    const suggest = () => {
      const t = q.value.toLowerCase().split(/\s+/).filter(Boolean);
      if (!t.length || !S.repo) return closeSug();
      const hits = S.repo.tree.filter((e) => e.type === "file").map((e) => {
        const nm = e.path.toLowerCase(), txt = (S.repo.files[e.path] || "").toLowerCase();
        return t.every((x) => nm.includes(x) || txt.includes(x)) ? { e, byName: t.every((x) => nm.includes(x)) } : null;
      }).filter(Boolean).sort((x, y) => y.byName - x.byName).slice(0, 7);
      sug.replaceChildren(...hits.map(({ e, byName }) => h("li", { role: "option", "data-path": e.path }, e.path, h("small", { text: byName ? "file name" : "matches file content" })))
        , ...(hits.length ? [h("li", { class: "more", "data-all": "1", text: "See all results (Enter)" })] : [h("li", { class: "more", text: "No matches" })]));
      items = [...sug.querySelectorAll("li[data-path],li[data-all]")]; sel = -1; sug.hidden = false; q.setAttribute("aria-expanded", "true");
    };
    q.addEventListener("input", suggest);
    q.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { closeSug(); q.blur(); }
      else if (e.key === "ArrowDown" && items.length && !sug.hidden) { e.preventDefault(); sel = (sel + 1) % items.length; mark(); }
      else if (e.key === "ArrowUp" && items.length && !sug.hidden) { e.preventDefault(); sel = (sel - 1 + items.length) % items.length; mark(); }
      else if (e.key === "Enter" && sel >= 0 && items[sel].dataset.path) { e.preventDefault(); location.hash = `#/f/${enc(items[sel].dataset.path)}`; closeSug(); q.blur(); }
    });
    sug.addEventListener("mousedown", (e) => { const li = e.target.closest("li"); if (!li) return; e.preventDefault(); if (li.dataset.path) location.hash = `#/f/${enc(li.dataset.path)}`; else if (li.dataset.all) location.hash = `#/find?q=${encodeURIComponent(q.value)}`; closeSug(); q.blur(); });
    q.addEventListener("blur", () => setTimeout(closeSug, 100));
    document.addEventListener("keydown", (e) => { if (e.key === "/" && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) { e.preventDefault(); q.focus(); q.select(); } });
    $("#find").addEventListener("submit", (e) => { e.preventDefault(); location.hash = `#/find?q=${encodeURIComponent($("#q").value)}`; closeSug(); $("#q").blur(); });
    window.addEventListener("hashchange", route); route();
  }
  boot();
})();
