import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  defineConfigWithTheme,
  type DefaultTheme,
  type HeadConfig,
  type SiteConfig,
} from 'vitepress';
import { de, deSearch } from './i18n/de';
import { en } from './i18n/en';
import { placeholderPlugin } from './markdown-placeholders';
import { BASE, REPO_URL, SITE_URL } from './site';

const PUBLIC_DIR = join(import.meta.dirname, '..', 'public');

/** Screenshots that exist in public/screens – the frames show a drawn stand-in for the rest. */
function availableScreens(): string[] {
  const dir = join(PUBLIC_DIR, 'screens');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((file) => file.endsWith('.png'));
}

/** "funktionen/rechnungen.md" → "funktionen/rechnungen", "funktionen/index.md" → "funktionen/". */
function pathOf(relativePath: string): string {
  return relativePath.replace(/(^|\/)index\.md$/, '$1').replace(/\.md$/, '');
}

const isEnglish = (relativePath: string) => relativePath.startsWith('en/');

/** The same page in the other language (both languages use the same file names). */
function counterpart(relativePath: string): string {
  return isEnglish(relativePath) ? relativePath.slice(3) : `en/${relativePath}`;
}

const SECTION_NAMES: Record<string, { de: string; en: string }> = {
  funktionen: { de: 'Funktionen', en: 'Features' },
  doku: { de: 'Doku', en: 'Docs' },
  ratgeber: { de: 'Ratgeber', en: 'Guides' },
};

interface FaqEntry {
  q: string;
  a: string;
}

/** `stand: 2026-12-21` in YAML becomes a Date; JSON-LD wants the plain date. */
function isoDate(value: unknown): string | undefined {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return typeof value === 'string' ? value.slice(0, 10) : undefined;
}

function jsonLd(data: unknown): HeadConfig {
  // `<` is escaped so that no text from a page can close the script element.
  return ['script', { type: 'application/ld+json' }, JSON.stringify(data).replace(/</g, '\\u003c')];
}

/** Default theme options plus the values the own components read (see theme/components). */
interface ThemeConfig extends DefaultTheme.Config {
  // Optional only because the locales reuse the type; the root config always sets both.
  /** Base names of the PNGs in public/screens. */
  screens?: string[];
  /** Repository address; process.env is not available in the browser. */
  repoUrl?: string;
}

/** Frontmatter keys this config reads; everything else stays unknown. */
type PageFrontmatter = {
  title?: string;
  description?: string;
  guide?: boolean;
} & Record<string, unknown>;

function structuredData(
  relativePath: string,
  title: string,
  description: string,
  frontmatter: Record<string, unknown>,
): HeadConfig[] {
  const english = isEnglish(relativePath);
  const lang = english ? 'en' : 'de';
  const path = pathOf(relativePath);
  const url = SITE_URL + path;
  const homePath = english ? 'en/' : '';
  const result: HeadConfig[] = [];

  if (path === homePath) {
    result.push(
      jsonLd({
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        name: 'BillJack',
        description,
        url,
        applicationCategory: 'BusinessApplication',
        applicationSubCategory: english ? 'Bookkeeping' : 'Buchhaltung',
        operatingSystem: 'Linux, macOS, Windows (Docker)',
        inLanguage: 'de-DE',
        isAccessibleForFree: true,
        license: 'https://www.gnu.org/licenses/agpl-3.0.html',
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
        sameAs: [REPO_URL],
      }),
      jsonLd({
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: 'BillJack',
        url,
        inLanguage: english ? 'en' : 'de',
      }),
    );
    return result;
  }

  const crumbs: { name: string; item: string }[] = [
    { name: 'BillJack', item: SITE_URL + homePath },
  ];
  const segments = path.slice(homePath.length).split('/').filter(Boolean);
  const section = segments.length > 1 || path.endsWith('/') ? segments[0] : undefined;
  if (section && SECTION_NAMES[section]) {
    crumbs.push({ name: SECTION_NAMES[section][lang], item: `${SITE_URL}${homePath}${section}/` });
  }
  if (!path.endsWith('/')) crumbs.push({ name: title, item: url });
  result.push(
    jsonLd({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: crumbs.map((crumb, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: crumb.name,
        item: crumb.item,
      })),
    }),
  );

  const faq = frontmatter.faq as FaqEntry[] | undefined;
  if (Array.isArray(faq) && faq.length > 0) {
    result.push(
      jsonLd({
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: faq.map((entry) => ({
          '@type': 'Question',
          name: entry.q,
          acceptedAnswer: { '@type': 'Answer', text: entry.a },
        })),
      }),
    );
  }

  if (frontmatter.guide === true) {
    result.push(
      jsonLd({
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: title,
        description,
        inLanguage: english ? 'en' : 'de',
        dateModified: isoDate(frontmatter.stand),
        mainEntityOfPage: url,
        publisher: { '@type': 'Organization', name: 'BillJack', url: SITE_URL },
      }),
    );
  }
  return result;
}

function writeSitemapAndRobots(siteConfig: SiteConfig): void {
  const pages = siteConfig.pages.filter((page) => page !== '404.md').sort();
  const entries = pages.map((page) => {
    const other = counterpart(page);
    const alternates = siteConfig.pages.includes(other)
      ? (
          [
            [isEnglish(page) ? 'en' : 'de', page],
            [isEnglish(page) ? 'de' : 'en', other],
            ['x-default', isEnglish(page) ? other : page],
          ] as const
        )
          .map(
            ([lang, target]) =>
              `    <xhtml:link rel="alternate" hreflang="${lang}" href="${SITE_URL}${pathOf(target)}"/>`,
          )
          .join('\n')
      : '';
    return `  <url>\n    <loc>${SITE_URL}${pathOf(page)}</loc>\n${alternates}\n  </url>`;
  });
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${entries.join('\n')}
</urlset>
`;
  writeFileSync(join(siteConfig.outDir, 'sitemap.xml'), sitemap);
  writeFileSync(
    join(siteConfig.outDir, 'robots.txt'),
    `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}sitemap.xml\n`,
  );
}

// eslint-disable-next-line no-restricted-syntax -- VitePress loads the site config from the default export
export default defineConfigWithTheme<ThemeConfig>({
  base: BASE,
  // Cache inside node_modules: ignored by git, ESLint and Prettier without extra entries.
  cacheDir: 'node_modules/.cache/vitepress',
  title: 'BillJack',
  cleanUrls: true,
  lastUpdated: false,
  srcExclude: ['README.md', 'FEATURE-CLAIMS.md'],
  // Fonts ship from this site (public/fonts); nothing is loaded from other servers.
  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: `${BASE}favicon.svg` }],
    [
      'link',
      {
        rel: 'preload',
        href: `${BASE}fonts/source-sans-3-latin-wght-normal.woff2`,
        as: 'font',
        type: 'font/woff2',
        crossorigin: '',
      },
    ],
    ['meta', { name: 'theme-color', content: '#1F4A5C' }],
    ['meta', { property: 'og:site_name', content: 'BillJack' }],
    ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
    ['meta', { name: 'referrer', content: 'strict-origin-when-cross-origin' }],
  ],

  locales: {
    root: {
      label: 'Deutsch',
      lang: 'de-DE',
      title: 'BillJack',
      titleTemplate: ':title · BillJack',
      description:
        'Selbst gehostete Open-Source-Buchhaltung für Selbständige und Kleinunternehmer: Rechnungen, Belege, Bank-Import, EÜR – mit KI-Belegerkennung und MCP-Server.',
      themeConfig: de,
    },
    en: {
      label: 'English',
      lang: 'en-US',
      link: '/en/',
      title: 'BillJack',
      titleTemplate: ':title · BillJack',
      description:
        'Self-hosted open-source bookkeeping for freelancers and small businesses in Germany: invoices, receipts, bank import, EÜR – with AI receipt recognition and an MCP server.',
      themeConfig: en,
    },
  },

  themeConfig: {
    logo: { src: '/logo.svg', alt: '' },
    siteTitle: 'BillJack',
    socialLinks: [{ icon: 'github', link: REPO_URL, ariaLabel: 'BillJack auf GitHub' }],
    search: {
      provider: 'local',
      options: { locales: { root: deSearch } },
    },
    // Read by the ScreenFrame component.
    screens: availableScreens(),
    repoUrl: REPO_URL,
  },

  markdown: {
    config: (md) => {
      md.use(placeholderPlugin);
    },
  },

  transformHead({ pageData, siteConfig }) {
    const { relativePath, frontmatter, title, description } = pageData;
    if (relativePath === '404.md') return [];
    const english = isEnglish(relativePath);
    const url = SITE_URL + pathOf(relativePath);
    const fm = frontmatter as PageFrontmatter;
    const pageTitle = fm.title ?? title;
    const pageDescription =
      fm.description ??
      (description || siteConfig.site.locales[english ? 'en' : 'root']?.description) ??
      '';
    const image = `${SITE_URL}${english ? 'og-image-en.png' : 'og-image.png'}`;

    const head: HeadConfig[] = [
      ['link', { rel: 'canonical', href: url }],
      ['meta', { property: 'og:type', content: fm.guide ? 'article' : 'website' }],
      ['meta', { property: 'og:url', content: url }],
      ['meta', { property: 'og:title', content: pageTitle }],
      ['meta', { property: 'og:description', content: pageDescription }],
      ['meta', { property: 'og:locale', content: english ? 'en_US' : 'de_DE' }],
      ['meta', { property: 'og:image', content: image }],
      ['meta', { property: 'og:image:width', content: '1200' }],
      ['meta', { property: 'og:image:height', content: '630' }],
      [
        'meta',
        {
          property: 'og:image:alt',
          content: english
            ? 'BillJack – self-hosted bookkeeping for freelancers'
            : 'BillJack – selbst gehostete Buchhaltung für Selbständige',
        },
      ],
      ['meta', { name: 'twitter:title', content: pageTitle }],
      ['meta', { name: 'twitter:description', content: pageDescription }],
      ['meta', { name: 'twitter:image', content: image }],
    ];

    const other = counterpart(relativePath);
    if (siteConfig.pages.includes(other)) {
      const dePath = english ? other : relativePath;
      const enPath = english ? relativePath : other;
      head.push(
        ['link', { rel: 'alternate', hreflang: 'de', href: SITE_URL + pathOf(dePath) }],
        ['link', { rel: 'alternate', hreflang: 'en', href: SITE_URL + pathOf(enPath) }],
        ['link', { rel: 'alternate', hreflang: 'x-default', href: SITE_URL + pathOf(dePath) }],
      );
    }

    head.push(...structuredData(relativePath, pageTitle, pageDescription, fm));
    return head;
  },

  buildEnd(siteConfig) {
    writeSitemapAndRobots(siteConfig);
  },

  vite: {
    server: { port: 5199, strictPort: true },
    preview: { port: 5199, strictPort: true },
  },
});
