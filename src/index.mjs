import { execSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";

function getGitRoot(cwd) {
  return execSync("git rev-parse --show-toplevel", {
    cwd,
    encoding: "utf8",
  }).trim();
}

function gitMtimeMap(cwd, scope) {
  const out = execSync(
    `git log --pretty=format:%cI --name-only --diff-filter=AMR -- ${scope}`,
    { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  const map = new Map();
  let currentDate = null;
  for (const raw of out.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (/^\d{4}-\d{2}-\d{2}T/.test(line)) {
      currentDate = line;
    } else if (currentDate && !map.has(line)) {
      map.set(line, currentDate);
    }
  }
  return map;
}

function walk(dir) {
  const out = [];
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

function parseFrontmatter(file) {
  let src;
  try {
    src = readFileSync(file, "utf8");
  } catch {
    return {};
  }
  const m = src.match(/^---\s*\n([\s\S]*?)\n---/);
  if (!m) return {};
  const data = {};
  for (const line of m[1].split("\n")) {
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.+)$/);
    if (!kv) continue;
    data[kv[1]] = kv[2].trim().replace(/^["']|["']$/g, "");
  }
  return data;
}

function toIso(value) {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function maxIso(...dates) {
  const valid = dates.filter((d) => d && !Number.isNaN(new Date(d).getTime()));
  if (!valid.length) return null;
  return valid.reduce((a, b) => (new Date(a) > new Date(b) ? a : b));
}

/**
 * Build a Map<urlPath, ISO date string> for use as the `lastmod` source
 * inside `@astrojs/sitemap`'s `serialize` option.
 *
 * @param {object} config
 * @param {string} [config.projectRoot] Absolute or cwd-relative path to the Astro project root. Defaults to process.cwd().
 * @param {Array<CollectionRule>} [config.collections] Content/data collections to scan.
 * @param {string} [config.staticPages] Directory with static .astro pages (e.g. "src/pages").
 * @param {boolean} [config.lowercaseSlugs] Lowercase slugs to match Astro's default. Default: true.
 * @returns {Map<string, string>} Map keyed by URL path. Each entry is stored under both trailing-slash and non-trailing-slash variants.
 *
 * @typedef {object} CollectionRule
 * @property {string} dir Directory relative to projectRoot.
 * @property {string} ext File extension to include, e.g. ".md" or ".ts".
 * @property {(ctx: { slug: string, frontmatter: object, file: string }) => (string|null|undefined)} url Function returning the URL path for this file, or null to skip.
 * @property {string} [frontmatterDate] Frontmatter field name to consider as content date (max'd with git mtime).
 */
export function buildSitemapLastmod(config = {}) {
  const projectRoot = resolve(config.projectRoot ?? process.cwd());
  const gitRoot = getGitRoot(projectRoot);
  const scope = relative(gitRoot, projectRoot) || ".";
  const git = gitMtimeMap(gitRoot, scope === "." ? "." : scope);

  const lowercase = config.lowercaseSlugs !== false;
  const slugify = (s) => (lowercase ? s.toLowerCase() : s);

  const lastmod = new Map();
  const set = (urlPath, iso) => {
    if (!iso || !urlPath) return;
    const withSlash = urlPath.endsWith("/") ? urlPath : `${urlPath}/`;
    const withoutSlash = urlPath.replace(/\/+$/, "") || "/";
    lastmod.set(withSlash, iso);
    lastmod.set(withoutSlash, iso);
  };

  for (const rule of config.collections ?? []) {
    const dir = resolve(projectRoot, rule.dir);
    const ext = rule.ext ?? ".md";
    for (const f of walk(dir)) {
      if (!f.endsWith(ext)) continue;
      const slug = slugify(relative(dir, f).replace(new RegExp(`\\${ext}$`), ""));
      const frontmatter = ext === ".md" ? parseFrontmatter(f) : {};
      const url = rule.url({ slug, frontmatter, file: f });
      if (!url) continue;
      const gitDate = git.get(relative(gitRoot, f));
      const fmDate = rule.frontmatterDate
        ? toIso(frontmatter[rule.frontmatterDate])
        : null;
      set(url, maxIso(fmDate, gitDate));
    }
  }

  if (config.staticPages) {
    const dir = resolve(projectRoot, config.staticPages);
    for (const f of walk(dir)) {
      if (!f.endsWith(".astro")) continue;
      const rel = relative(dir, f);
      if (rel.includes("[")) continue;
      const noExt = rel.replace(/\.astro$/, "");
      const urlPath = noExt === "index"
        ? "/"
        : `/${noExt.replace(/\/index$/, "")}`;
      const gitDate = git.get(relative(gitRoot, f));
      set(urlPath, gitDate);
    }
  }

  return lastmod;
}

/**
 * Convenience helper that returns a `serialize` function ready to drop into
 * `@astrojs/sitemap`'s options. Equivalent to building the map yourself and
 * looking up `new URL(item.url).pathname` in it.
 */
export function createSitemapSerialize(config) {
  const lastmod = buildSitemapLastmod(config);
  return function serialize(item) {
    const path = new URL(item.url).pathname;
    const iso = lastmod.get(path);
    if (iso) item.lastmod = iso;
    return item;
  };
}