import {
  defineGallery,
  forced,
  GalleryColumn,
  GalleryMatrix,
  GalleryRow,
  GallerySection,
  GallerySlot,
} from '../../gallery/index.ts';
import { Switch } from './Switch.tsx';

const ROWS = ['normal', 'hover', 'Fokus', 'deaktiviert'] as const;

function Gallery() {
  return (
    <>
      <GallerySection title="Zustands-Matrix (ohne Text, aria-label)">
        <GalleryMatrix
          rows={ROWS}
          states={['aus', 'an']}
          render={(row, state) => (
            <Switch
              aria-label={`${row}, ${state}`}
              defaultChecked={state === 'an'}
              disabled={row === 'deaktiviert'}
              {...(row === 'hover' ? forced('hover') : row === 'Fokus' ? forced('focus') : {})}
            />
          )}
        />
      </GallerySection>

      <GallerySection title="Mit Label und Beschreibung">
        <GalleryRow label="Label und Beschreibung">
          <Switch
            defaultChecked
            label="Zahlungserinnerung vorschlagen"
            description="3 Tage nach Fälligkeit liegt eine Erinnerung als Entwurf bereit."
          />
        </GalleryRow>
        <GalleryRow label="Nur Label">
          <Switch label="Rechnung automatisch senden" />
        </GalleryRow>
        <GalleryRow label="Deaktiviert mit Grund">
          <Switch
            disabled
            label="Rechnung automatisch senden"
            description="Erst möglich, wenn ein E-Mail-Konto eingerichtet ist."
          />
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Variante between – Einstellungszeile (Text links, Schalter rechts)">
        <GallerySlot wide>
          <GalleryColumn>
            <Switch
              layout="between"
              defaultChecked
              label="Erledigte zeigen"
              description="Bezahlte Rechnungen bleiben in der Liste."
            />
            <Switch layout="between" label="Kompakte Zeilen" />
            <Switch
              layout="between"
              disabled
              label="Zwei-Faktor-Anmeldung"
              description="Wird vom Server vorgegeben."
            />
          </GalleryColumn>
        </GallerySlot>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'Switch',
  summary:
    'eigene Zeichnung über echtem input role=switch · an/aus · hover, Fokus, deaktiviert · mit Beschreibung · Einstellungszeile (between)',
  Gallery,
});
