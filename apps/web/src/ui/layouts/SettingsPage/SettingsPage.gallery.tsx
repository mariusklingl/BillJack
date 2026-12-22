import { defineGallery, GallerySection } from '../../gallery/index.ts';
import { EmptyState } from '../../patterns/EmptyState/index.ts';
import { Button } from '../../primitives/Button/index.ts';
import { Input } from '../../primitives/Input/index.ts';
import { FormField } from '../../primitives/FormField/index.ts';
import { ErrorBanner, LoadingBody, SampleHeader } from '../_gallery-parts/parts.tsx';
import { SettingsPage } from './SettingsPage.tsx';

const header = <SampleHeader title="Einstellungen" />;
const nav = (
  <nav aria-label="Bereiche">
    <ul className="text-body m-0 flex list-none flex-col gap-1 p-0">
      <li>
        <a href="#unternehmen" aria-current="page" className="font-semibold">
          Unternehmen
        </a>
      </li>
      <li>
        <a href="#nummernkreise">Nummernkreise</a>
      </li>
      <li>
        <a href="#sicherheit">Sicherheit</a>
      </li>
    </ul>
  </nav>
);
const sections = (
  <section aria-label="Unternehmen" className="flex flex-col gap-4">
    <FormField label="Firmenname">
      <Input defaultValue="Beispiel Studio" />
    </FormField>
    <div className="flex items-center justify-between gap-3">
      <span className="text-meta text-muted">Gespeichert · 12.06.</span>
      <Button>Speichern</Button>
    </div>
  </section>
);

function Gallery() {
  return (
    <>
      <GallerySection title="Vollständige Seite">
        <SettingsPage header={header} nav={nav} sections={sections} />
      </GallerySection>
      <GallerySection title="Lädt">
        <SettingsPage header={header} nav={nav} sections={<LoadingBody what="Einstellungen" />} />
      </GallerySection>
      <GallerySection title="Fehler">
        <SettingsPage
          header={header}
          nav={nav}
          sections={<ErrorBanner title="Einstellungen konnten nicht geladen werden." />}
        />
      </GallerySection>
      <GallerySection title="Leer">
        <SettingsPage
          header={header}
          nav={nav}
          sections={
            <EmptyState
              title="Noch nichts eingerichtet"
              description="Beginne mit dem Unternehmen."
            />
          }
        />
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'SettingsPage',
  summary: 'Seitentyp Einstellungen: Unternavigation 232 + Abschnitte bis 720',
  Gallery,
});
