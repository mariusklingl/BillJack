import { FileCheck, Trash2 } from 'lucide-react';
import { defineGallery, GalleryRow, GallerySection } from '../../gallery/index.ts';
import { Banner } from '../Banner/index.ts';
import { Button } from '../Button/index.ts';
import { FormField } from '../FormField/index.ts';
import { Input } from '../Input/index.ts';
import {
  DialogFooter as Footer,
  DialogItem,
  DialogList,
  DialogPanel,
  DialogSection,
} from './Dialog.tsx';

/** Scrim drawn in the flow instead of `fixed`. */
function Scrim({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex w-full justify-center rounded-panel bg-scrim px-6 py-10">{children}</div>
  );
}

function Gallery() {
  return (
    <>
      <GallerySection title="Bestätigen – Festschreiben, alles da">
        <GalleryRow label="confirm · Hauptaktion mit Kürzel">
          <Scrim>
            <DialogPanel
              role="dialog"
              aria-label="RE-2044 festschreiben?"
              title="RE-2044 festschreiben?"
              description="Die Rechnung bekommt ihre Nummer und lässt sich danach nur noch per Storno oder Korrektur ändern."
              footer={
                <Footer confirm={{ label: 'Festschreiben', icon: FileCheck, shortcut: '⌘↵' }} />
              }
            >
              <DialogSection label="Prüfpunkte">
                <DialogList>
                  <DialogItem status="ok">Empfänger und Anschrift sind vollständig.</DialogItem>
                  <DialogItem status="ok">Leistungszeitraum ist angegeben.</DialogItem>
                  <DialogItem status="info">
                    Nächste Nummer: <strong>RE-2048</strong>
                  </DialogItem>
                </DialogList>
              </DialogSection>
            </DialogPanel>
          </Scrim>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Bestätigen – Festschreiben, eine Angabe fehlt">
        <GalleryRow label="unvollständig · Hauptaktion aria-disabled, Grund im Fuß">
          <Scrim>
            <DialogPanel
              role="dialog"
              aria-label="RE-2044 festschreiben?"
              title="RE-2044 festschreiben?"
              description="Die Rechnung bekommt ihre Nummer und lässt sich danach nur noch per Storno oder Korrektur ändern."
              footer={
                <Footer
                  note="Ergänze zuerst das Leistungsdatum."
                  confirm={{ label: 'Festschreiben', icon: FileCheck, disabled: true }}
                />
              }
            >
              <DialogList>
                <DialogItem status="ok">Empfänger und Anschrift sind vollständig.</DialogItem>
                <DialogItem status="missing" action={<Button variant="link">Ergänzen</Button>}>
                  Das Leistungsdatum fehlt.
                </DialogItem>
              </DialogList>
            </DialogPanel>
          </Scrim>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Kritisch – Stornieren">
        <GalleryRow label="Grund noch leer">
          <Scrim>
            <DialogPanel
              role="dialog"
              aria-label="RE-2042 stornieren?"
              tone="critical"
              title="RE-2042 stornieren?"
              description="Es entsteht die Rechnungskorrektur GU-1003 über −120,00 €, RE-2042 gilt danach als storniert. Das lässt sich nicht rückgängig machen."
              footer={
                <Footer
                  tone="critical"
                  note="Nenne einen Grund."
                  confirm={{ label: 'Stornieren', icon: Trash2, disabled: true }}
                />
              }
            >
              <FormField label="Grund" required>
                <Input multiline="auto" placeholder="z. B. falscher Empfänger" />
              </FormField>
            </DialogPanel>
          </Scrim>
        </GalleryRow>
        <GalleryRow label="bereit · kein ⌘↵">
          <Scrim>
            <DialogPanel
              role="dialog"
              aria-label="RE-2042 stornieren?"
              tone="critical"
              title="RE-2042 stornieren?"
              description="Es entsteht die Rechnungskorrektur GU-1003 über −120,00 €, RE-2042 gilt danach als storniert."
              footer={<Footer tone="critical" confirm={{ label: 'Stornieren', icon: Trash2 }} />}
            >
              <FormField label="Grund" required>
                <Input multiline="auto" defaultValue="Falscher Empfänger" />
              </FormField>
            </DialogPanel>
          </Scrim>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Formular – klein (size sm) mit Schließen">
        <GalleryRow label="form">
          <Scrim>
            <DialogPanel
              role="dialog"
              aria-label="Kategorie anlegen"
              size="sm"
              title="Kategorie anlegen"
              onClose={() => undefined}
              footer={<Footer confirm={{ label: 'Anlegen', shortcut: '⌘↵' }} />}
            >
              <FormField label="Name" required>
                <Input defaultValue="Software" />
              </FormField>
            </DialogPanel>
          </Scrim>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Fehler nach dem Bestätigen · lädt">
        <GalleryRow label="Banner oben, Aktion heißt „Erneut versuchen“">
          <Scrim>
            <DialogPanel
              role="dialog"
              aria-label="RE-2044 festschreiben?"
              title="RE-2044 festschreiben?"
              footer={<Footer confirm={{ label: 'Erneut versuchen', icon: FileCheck }} />}
            >
              <Banner
                tone="critical"
                variant="inline"
                title="Das Festschreiben hat nicht geklappt."
              >
                Der Server hat die Anfrage abgelehnt. Deine Eingaben sind noch da.
              </Banner>
            </DialogPanel>
          </Scrim>
        </GalleryRow>
        <GalleryRow label="Fuß während des Festschreibens (lädt)">
          <Scrim>
            <DialogPanel
              role="dialog"
              aria-label="RE-2044 festschreiben?"
              aria-busy="true"
              title="RE-2044 festschreiben?"
              footer={<Footer confirm={{ label: 'Festschreiben', loading: true }} />}
            >
              <p className="m-0 text-muted">Die Rechnung wird festgeschrieben …</p>
            </DialogPanel>
          </Scrim>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'Dialog',
  summary:
    'Bestätigen und Formular · normal und kritisch · Prüfliste · unvollständig, lädt, Fehler · md/sm · Scrim im Fluss gezeigt',
  Gallery,
});
