# BillJack website

Documentation and landing page of BillJack, built with [VitePress](https://vitepress.dev) and
published on GitHub Pages. German is the primary language (`/`), English lives under `/en/` with the
same file names, so the language switcher maps every page.

## Commands

```sh
pnpm --filter @billjack/website docs:dev    # http://localhost:5199/billjack/
pnpm --filter @billjack/website build       # VitePress build + internal link check
pnpm --filter @billjack/website preview     # serve the build on port 5199
pnpm --filter @billjack/website typecheck
```

`build` fails on dead links: VitePress checks Markdown links, `scripts/check-links.mjs` checks every
`href`/`src` in the generated HTML (including links rendered by the Vue components) and every anchor.

## Repository address and base path

Set in exactly one place, `.vitepress/site.ts`, from environment variables:

| Variable    | Default          | Meaning                                                                |
| ----------- | ---------------- | ---------------------------------------------------------------------- |
| `SITE_REPO` | `OWNER/billjack` | `<owner>/<repository>` on GitHub                                       |
| `SITE_BASE` | `/billjack/`     | path of the site: `/<repository>/` for a project site, `/` otherwise   |
| `SITE_URL`  | derived          | absolute address, e.g. `https://billjack.example/` for a custom domain |

The Pages workflow (`.github/workflows/pages.yml`) sets `SITE_REPO` and `SITE_BASE` from the
repository; for a custom domain set the repository variables `SITE_URL` and `SITE_BASE=/`.
In Markdown, use `__REPO_URL__`, `__REPO__`, `__SITE_URL__` and `__IMAGE_PREFIX__` (the published
images, `ghcr.io/<owner>/billjack`); they are replaced at build time.

## Legal notice and privacy

A public website run from Germany needs a legal notice (`impressum.md`) and a privacy notice
(`datenschutz.md`). The operator is personal data and is not written into the repository: set the
repository variables `SITE_IMPRINT_NAME`, `SITE_IMPRINT_ADDRESS` (one line) and
`SITE_IMPRINT_EMAIL` (Settings › Secrets and variables › Actions › Variables). Without them the
legal notice shows a dash – a fork never publishes under the name of the original operator. If you
run your own copy, read both pages: they describe GitHub Pages as the host.

## Structure

```
index.md, en/index.md        landing page (<HomePage />, texts in .vitepress/theme/content/home.ts)
funktionen/                  one page per feature area
doku/                        install, configuration, first start, backup, update, AI, MCP, API, development, FAQ
ratgeber/                    guides for search engines (frontmatter guide: true, stand: <date>)
alternative-zu-cloud-buchhaltung.md   comparison by criteria (no prices, no providers)
impressum.md, datenschutz.md legal notice and privacy notice (operator from SITE_IMPRINT_*)
.vitepress/config.ts         site config, SEO head tags, JSON-LD, sitemap.xml, robots.txt
.vitepress/theme/            own theme on top of the default theme (tokens, components)
og/                          social preview images (SVG sources and renderer)
public/                      logo, favicon, fonts (Source Sans 3, OFL), og-image*.png, screens/
FEATURE-CLAIMS.md            every claim of the website with its plan ID
```

## Rules for texts

- Only claims that are listed in `FEATURE-CLAIMS.md`; features outside the current scope carry the
  badge “geplant” / “planned”.
- Guides only state facts from `docs/business-rules.md`,
  carry `guide: true` (shows the note “keine Steuerberatung” with the `stand` date) and link to the
  matching feature pages.
- No prices, no statements about individual providers, no invented numbers, quotes or awards.
- Examples use made-up data only: `billjack.example`, Musterfirma GmbH, IBANs starting with `DE00`.
- Nothing is loaded from other servers: no web fonts, scripts, images or trackers.

## Screenshots

Product images go to `public/screens/<name>.png` (16:10, 1600 × 1000 px, light theme) and optionally
`<name>-dark.png`. Until a file exists, the frame shows a drawn placeholder. Names in use:
`dashboard`, `invoice-editor`, `receipt-ai`, `allocation`, `euer`, `recurring`, `credit-note`,
`quote`, `receipt-editor`, `send-dialog`, `api-settings`. Take them from the demo workspace with
made-up data only.

## Social preview images

`og/og-image.de.svg` and `og/og-image.en.svg` are rendered to `public/og-image.png` and
`public/og-image-en.png` (1200 × 630) with the Playwright installation of the e2e package:

```sh
pnpm --filter @billjack/e2e exec node ../website/og/render.mjs
```
