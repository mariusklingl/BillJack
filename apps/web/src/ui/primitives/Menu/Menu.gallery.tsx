import { Copy, Download, Ellipsis, Eye, Send, Trash2 } from 'lucide-react';
import { defineGallery, GalleryRow, GallerySection } from '../../gallery/index.ts';
import { cn } from '../../lib/cn.ts';
import { listGroupTitle, listSeparator } from '../../lib/listbox.ts';
import { IconButton } from '../Button/index.ts';
import { MenuItemStatic, MenuStatic } from './Menu.tsx';

function Gallery() {
  return (
    <>
      <GallerySection title="Zeilenaktionen einer Rechnung (geöffnet)">
        <GalleryRow label="Auslöser in der Zeile RE-2044">
          <div className="flex items-start gap-3">
            <IconButton
              variant="quiet"
              icon={Ellipsis}
              label="Weitere Aktionen"
              aria-haspopup="menu"
              aria-expanded="true"
            />
            <MenuStatic label="Aktionen zu RE-2044">
              <MenuItemStatic icon={Eye} shortcut="↵">
                Öffnen
              </MenuItemStatic>
              <MenuItemStatic icon={Download} highlighted>
                Als PDF herunterladen
              </MenuItemStatic>
              <MenuItemStatic icon={Copy} shortcut="D" hovered>
                Duplizieren
              </MenuItemStatic>
              <MenuItemStatic
                icon={Send}
                disabled
                hint="Festgeschriebene Rechnungen können nicht gelöscht werden."
              >
                Löschen
              </MenuItemStatic>
              <div role="separator" className={listSeparator} />
              <MenuItemStatic icon={Trash2} tone="critical">
                Stornieren …
              </MenuItemStatic>
            </MenuStatic>
          </div>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Mit Gruppentiteln – Menü am geteilten Button">
        <GalleryRow label="Menü">
          <MenuStatic label="Neu anlegen">
            <div role="group" aria-label="Rechnung">
              <div className={cn(listGroupTitle)}>Rechnung</div>
              <MenuItemStatic highlighted>Neue Rechnung</MenuItemStatic>
              <MenuItemStatic>Aus Vorlage</MenuItemStatic>
            </div>
            <div role="separator" className={listSeparator} />
            <div role="group" aria-label="Wiederkehrend">
              <div className={listGroupTitle}>Wiederkehrend</div>
              <MenuItemStatic>Neues Abo</MenuItemStatic>
            </div>
          </MenuStatic>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Auswahl – genau ein Eintrag gilt (menuitemradio)">
        <GalleryRow label="Arbeitsbereich wechseln">
          <MenuStatic label="Arbeitsbereiche">
            <div role="group" aria-label="Arbeitsbereich">
              <MenuItemStatic checked>Musterfirma GmbH</MenuItemStatic>
              <MenuItemStatic checked={false}>Beispiel Studio</MenuItemStatic>
            </div>
          </MenuStatic>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Kürzel-Arten · ohne Symbole">
        <GalleryRow label="Kombination, Folge">
          <MenuStatic label="Kürzel">
            <MenuItemStatic shortcut="⌘K">Befehle</MenuItemStatic>
            <MenuItemStatic shortcut="⇧D">Duplizieren</MenuItemStatic>
            <MenuItemStatic shortcut={['G', 'R']}>Zu Rechnungen</MenuItemStatic>
          </MenuStatic>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Zustände eines Eintrags">
        <GalleryRow label="normal · hover · per Tastatur · kritisch · deaktiviert (mit Grund) · mit Erklärung">
          <MenuStatic label="Zustände">
            <MenuItemStatic icon={Eye}>Öffnen</MenuItemStatic>
            <MenuItemStatic icon={Copy} hovered>
              Duplizieren
            </MenuItemStatic>
            <MenuItemStatic icon={Download} highlighted>
              Als PDF herunterladen
            </MenuItemStatic>
            <MenuItemStatic icon={Trash2} tone="critical">
              Stornieren …
            </MenuItemStatic>
            <MenuItemStatic icon={Send} disabled hint="Es ist noch kein E-Mail-Konto eingerichtet.">
              Per E-Mail senden
            </MenuItemStatic>
            <MenuItemStatic icon={Send} hint="Du prüfst die Mail, bevor sie rausgeht.">
              Mail vorbereiten
            </MenuItemStatic>
          </MenuStatic>
        </GalleryRow>
        <p className="text-meta text-muted">
          Untermenüs gibt es nicht: eine Ebene reicht für alle Screens.
        </p>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'Menu',
  summary:
    'Zeilenaktionen · Gruppen · Kürzel · kritisch · deaktiviert mit Grund · eine Ebene · statisch im Fluss (Verhalten in den Tests)',
  Gallery,
});
