# astro-sitemap-lastmod

Honest `<lastmod>` dates for `@astrojs/sitemap`, derived from git history and frontmatter.

`@astrojs/sitemap` does not emit `<lastmod>` by default. Setting one global build date is worse than nothing — Google ignores sitemaps with bogus dates. This helper builds a `URL → ISO date` map from real signals (git mtime per file, plus optional frontmatter dates) and feeds it to the sitemap's `serialize` option.

## Install

```bash
npm i github:dlobasev/astro-sitemap-lastmod
```

## Usage

```js
// astro.config.mjs
import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";
import { createSitemapSerialize } from "astro-sitemap-lastmod";

export default defineConfig({
  site: "https://example.com",
  integrations: [
    sitemap({
      serialize: createSitemapSerialize({
        collections: [
          {
            dir: "src/content/blog",
            ext: ".md",
            url: ({ slug }) => `/blog/${slug}/`,
            frontmatterDate: "date",
          },
          {
            dir: "src/content/glossary",
            ext: ".md",
            url: ({ slug, frontmatter }) =>
              frontmatter.category
                ? `/glossary/${frontmatter.category}/${slug}/`
                : null,
          },
          {
            dir: "src/data/team",
            ext: ".ts",
            url: ({ slug }) =>
              slug === "index" || slug === "types"
                ? null
                : `/team/${slug}/`,
          },
        ],
        staticPages: "src/pages",
      }),
    }),
  ],
});
```

That's it. Every URL that matches a file gets a `<lastmod>` set to the latest git commit that touched it (or the frontmatter date, whichever is newer). Files git doesn't know about (untracked, gitignored) just get no `<lastmod>` — better than a fake one.

## API

### `createSitemapSerialize(config)` → `serialize` function

Drop-in replacement for the `serialize` option in `@astrojs/sitemap`.

### `buildSitemapLastmod(config)` → `Map<urlPath, isoDate>`

Lower-level: returns the map directly so you can use it however you want.

### Config

| Option | Type | Description |
| --- | --- | --- |
| `projectRoot` | `string` | Astro project root. Defaults to `process.cwd()`. |
| `collections` | `CollectionRule[]` | Collections of content/data files to scan. |
| `staticPages` | `string` | Path to static `.astro` pages directory (e.g. `"src/pages"`). Dynamic routes (with `[...]` in filename) are skipped — cover those via `collections`. |
| `lowercaseSlugs` | `boolean` | Lowercase slugs to match Astro's default. Default `true`. |

#### `CollectionRule`

| Field | Type | Description |
| --- | --- | --- |
| `dir` | `string` | Directory (relative to `projectRoot`) to walk. |
| `ext` | `string` | File extension to include, e.g. `".md"` or `".ts"`. |
| `url` | `({ slug, frontmatter, file }) => string \| null` | Function returning the URL path, or `null` to skip. |
| `frontmatterDate` | `string` | Optional frontmatter field name to treat as a content date. The final `lastmod` is `max(frontmatter date, git mtime)`. |

## How dates are determined

- **Git mtime**: a single `git log` pass collects the most recent commit date for every file in the project. Renames are followed via `--diff-filter=AMR`.
- **Frontmatter date**: parsed by a minimal regex (no `gray-matter` dependency). Only the field you name in `frontmatterDate` is read.
- For each URL, `lastmod = max(frontmatterDate, gitMtime)`. If neither exists, the URL is omitted from the map and the sitemap entry stays without `<lastmod>`.

## Why not just use `fs.statSync(...).mtime`?

In CI, file mtimes equal the checkout time — they don't reflect content history. Git mtime is the only stable signal across local and CI builds.

## Limitations

- Requires `git` in `PATH` and the project to be inside a git repo.
- Dynamic routes (`[...slug].astro`) are not handled automatically — supply a `collections` rule that walks the data source they render from.
- Frontmatter parsing handles simple `key: value` lines. Complex YAML (block scalars, anchors) is not parsed — if you need that, pre-process or use a real YAML lib.

## License

MIT