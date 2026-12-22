import { Link, Outlet, useParams } from '@tanstack/react-router';
import { SegmentedControl } from '../primitives/SegmentedControl/index.ts';
import { uiText } from '../i18n/de.ts';
import { useThemeChoice, type ThemeChoice } from '../theme/theme.ts';
import { findGallery, galleries, LEVEL_TITLES, LEVELS } from './registry.ts';

const THEME_LABELS: readonly { value: ThemeChoice; label: string }[] = [
  { value: 'system', label: uiText('themeSystem') },
  { value: 'light', label: uiText('themeLight') },
  { value: 'dark', label: uiText('themeDark') },
];

function ThemeSwitch() {
  const [choice, setChoice] = useThemeChoice();
  return (
    <SegmentedControl
      aria-label={uiText('themeLabel')}
      items={THEME_LABELS}
      value={choice}
      onValueChange={(next) => {
        const chosen = THEME_LABELS.find((entry) => entry.value === next);
        if (chosen) setChoice(chosen.value);
      }}
    />
  );
}

/** Frame of /dev/ui: navigation by level, the theme switch and the page of one building block. */
export function GalleryShell() {
  return (
    <div className="bg-surface text-default flex min-h-screen">
      <nav
        aria-label="Bausteine"
        className="bg-surface-nav border-r-hairline border-line w-sidebar shrink-0 p-4"
      >
        <Link to="/dev/ui" className="text-strong mb-4 block">
          Bausteine
        </Link>
        {LEVELS.map((level) => (
          <div key={level} className="mb-4">
            <h2 className="text-caps text-hint mb-1">{LEVEL_TITLES[level]}</h2>
            <ul className="flex flex-col">
              {galleries
                .filter((entry) => entry.level === level)
                .map((entry) => (
                  <li key={entry.slug}>
                    <Link
                      to="/dev/ui/$slug"
                      params={{ slug: entry.slug }}
                      className="text-body rounded-control hover:bg-surface-hover block px-2 py-1.5 aria-[current=page]:bg-surface-selected aria-[current=page]:text-body-strong"
                    >
                      {entry.name}
                    </Link>
                  </li>
                ))}
            </ul>
          </div>
        ))}
      </nav>
      <div className="min-w-0 flex-1">
        <div className="border-b-hairline border-line flex items-center justify-end px-6 py-2">
          <ThemeSwitch />
        </div>
        <Outlet />
      </div>
    </div>
  );
}

export function GalleryIndexPage() {
  return (
    <main className="p-6">
      <h1 className="text-title mb-2">Bausteine</h1>
      <p className="text-muted mb-6">
        Alle Bausteine der Bibliothek mit ihren Varianten und Zuständen. Hell und dunkel oben
        rechts.
      </p>
      {LEVELS.map((level) => (
        <section key={level} className="mb-6">
          <h2 className="text-caps text-hint border-b-hairline border-line-total mb-3 pb-2">
            {LEVEL_TITLES[level]}
          </h2>
          <ul className="grid grid-cols-3 gap-2">
            {galleries
              .filter((entry) => entry.level === level)
              .map((entry) => (
                <li key={entry.slug}>
                  <Link
                    to="/dev/ui/$slug"
                    params={{ slug: entry.slug }}
                    className="text-accent-text"
                  >
                    {entry.name}
                  </Link>
                  {entry.summary ? <p className="text-meta text-muted">{entry.summary}</p> : null}
                </li>
              ))}
          </ul>
        </section>
      ))}
    </main>
  );
}

export function GalleryEntryPage() {
  const slug = useParams({
    strict: false,
    select: (params: Record<string, unknown>) =>
      typeof params['slug'] === 'string' ? params['slug'] : undefined,
  });
  const entry = slug ? findGallery(slug) : undefined;
  if (!entry) {
    return (
      <main className="p-6">
        <h1 className="text-title">Baustein nicht gefunden</h1>
      </main>
    );
  }
  const { Gallery } = entry;
  return (
    <main data-gallery-page={entry.slug} className="p-6">
      <h1 className="text-title mb-1">{entry.name}</h1>
      {entry.summary ? <p className="text-muted mb-6">{entry.summary}</p> : null}
      <Gallery />
    </main>
  );
}
