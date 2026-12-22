import { defineGallery, GalleryRow, GallerySection } from '../../gallery/index.ts';
import { Amount } from '../Amount/index.ts';
import { AutomationMark } from './AutomationMark.tsx';

const LIST = [
  {
    customer: 'Bäckerei Sonnenkorn',
    template: 'Website-Pflege',
    every: 'monatlich',
    next: '07.07.2027',
    cents: 3999,
    mode: 'send',
    note: '· bewusst gewählt am 03.03.2027',
  },
  {
    customer: 'Praxis Dr. Albers',
    template: 'Hosting',
    every: 'jährlich',
    next: '15.01.2028',
    cents: 11900,
    mode: 'lock',
  },
  {
    customer: 'Tischlerei Holzwerk GmbH',
    template: 'Wartung',
    every: 'vierteljährlich',
    next: '01.10.2027',
    cents: 24000,
    mode: 'draft',
  },
] as const;

function Gallery() {
  return (
    <>
      <GallerySection title="Die vier Stufen (sm, Standard – wie Badge plain)">
        <GalleryRow label="mode remind · draft · lock · send">
          <AutomationMark mode="remind" />
          <AutomationMark mode="draft" />
          <AutomationMark mode="lock" />
          <AutomationMark mode="send" />
        </GalleryRow>
        <GalleryRow label="Mit Zusatz">
          <AutomationMark mode="send" note="· bewusst gewählt am 03.03.2027" />
          <AutomationMark mode="remind" note="· 3 Tage vorher" />
        </GalleryRow>
        <GalleryRow label="Größe md (Abo-Detail, Kopf)">
          <AutomationMark mode="draft" size="md" />
          <AutomationMark mode="send" size="md" note="· bewusst gewählt am 03.03.2027" />
        </GalleryRow>
      </GallerySection>

      <GallerySection title="In der Liste der wiederkehrenden Rechnungen">
        <table className="text-body w-full border-separate border-spacing-0">
          <caption className="sr-only">Wiederkehrende Rechnungen</caption>
          <thead>
            <tr>
              {['Kunde', 'Vorlage', 'Intervall', 'Nächster Lauf', 'Betrag', 'Automatik'].map(
                (head) => (
                  <th
                    key={head}
                    scope="col"
                    className="text-caps text-hint border-b-hairline border-line-strong py-2 pe-4 text-start first:ps-0"
                  >
                    {head}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {LIST.map((row) => (
              <tr key={row.customer}>
                <td className="text-body-strong border-b-hairline border-line py-3 pe-4">
                  {row.customer}
                </td>
                <td className="border-b-hairline border-line py-3 pe-4">{row.template}</td>
                <td className="border-b-hairline border-line py-3 pe-4">{row.every}</td>
                <td className="border-b-hairline border-line py-3 pe-4">{row.next}</td>
                <td className="border-b-hairline border-line py-3 pe-4 text-end">
                  <Amount value={row.cents} />
                </td>
                <td className="border-b-hairline border-line py-3">
                  <AutomationMark mode={row.mode} note={'note' in row ? row.note : undefined} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'AutomationMark',
  summary: 'Erinnern · Entwurf · Festschreiben · Senden · mit Zusatz · sm/md · in der Liste',
  Gallery,
});
