import { defineGallery, GallerySection } from '../../gallery/index.ts';
import { Button } from '../../primitives/Button/index.ts';
import { Input } from '../../primitives/Input/index.ts';
import { FormField } from '../../primitives/FormField/index.ts';
import {
  ErrorBanner,
  LoadingBody,
  NARROW_NOTICE,
  SampleHeader,
  SheetPlaceholder,
} from '../_gallery-parts/parts.tsx';
import { EditorPage } from './EditorPage.tsx';

const header = <SampleHeader title="Neue Rechnung" action={<Button>Festschreiben</Button>} />;
const form = (
  <>
    <FormField label="Empfänger">
      <Input defaultValue="Musterfirma GmbH" />
    </FormField>
    <FormField label="Betreff">
      <Input defaultValue="Webdesign Juni" />
    </FormField>
  </>
);

function Gallery() {
  return (
    <>
      <GallerySection title="Vollständige Seite · side=end (Formular links, Vorschau rechts)">
        <EditorPage
          header={header}
          form={form}
          preview={<SheetPlaceholder label="Live-Vorschau" />}
          narrowNotice={NARROW_NOTICE}
        />
      </GallerySection>
      <GallerySection title="side=start (Beleg erfassen: Dokument links)">
        <EditorPage
          side="start"
          header={<SampleHeader title="Beleg erfassen" />}
          form={form}
          preview={<SheetPlaceholder label="Beleg" />}
          narrowNotice={NARROW_NOTICE}
        />
      </GallerySection>
      <GallerySection title="Lädt">
        <EditorPage
          header={header}
          form={<LoadingBody what="Formular" />}
          preview={<LoadingBody what="Vorschau" />}
          narrowNotice={NARROW_NOTICE}
        />
      </GallerySection>
      <GallerySection title="Fehler">
        <EditorPage
          header={header}
          form={<ErrorBanner title="Der Entwurf konnte nicht geladen werden." />}
          preview={<SheetPlaceholder label="Keine Vorschau" />}
          narrowNotice={NARROW_NOTICE}
        />
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'EditorPage',
  summary:
    'Seitentyp Editor mit Live-Vorschau · unter 768 px nur ein Hinweis (Platzhalter für den Viewer)',
  Gallery,
});
