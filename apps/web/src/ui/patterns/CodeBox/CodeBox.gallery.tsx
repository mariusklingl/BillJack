import { defineGallery, GalleryRow, GallerySection, GallerySlot } from '../../gallery/index.ts';
import { CodeActions, CodeBox, CodeGrid, CodeHint, CodeKey, CodeQr } from './CodeBox.tsx';

// Invented values only. The QR code holds a made-up key.
const URI =
  'otpauth://totp/BillJack:jana@nordlicht-webstudio.example?secret=JBSWY3DPEHPK3PXP7KQM2N4R';
const CODES = [
  'K7QM4-XDP9T',
  'T2VR9-HNA3B',
  'B8LC3-WZE5K',
  'P5JF6-KUY2D',
  'N4GT8-QRB7M',
  'H3XW2-MVD9C',
  'R9DA5-PLC4S',
  'W6EK7-TJN3F',
  'M2UZ4-FHS8V',
  'C8YB3-RGQ6X',
].map((value) => ({ value }));
const USED = CODES.map((code, index) => ({ ...code, used: index === 1 || index === 6 }));

function Gallery() {
  return (
    <>
      <GallerySection title="codes – Wiederherstellungscodes (einmal sichtbar)">
        <GalleryRow label="Raster · Hinweis · Kopieren und Herunterladen">
          <GallerySlot wide>
            <CodeBox title="Wiederherstellungscodes" meta="10 Codes · je einmal nutzbar">
              <CodeGrid label="Wiederherstellungscodes" codes={CODES} />
              <CodeHint>
                Bewahre die Codes getrennt vom Passwort auf. Ohne Handy meldest du dich mit einem
                davon an.
              </CodeHint>
              <CodeActions
                copyText={CODES.map((c) => c.value).join('\n')}
                copyLabel="Alle kopieren"
                downloadText={CODES.map((c) => c.value).join('\n')}
                downloadName="billjack-wiederherstellungscodes.txt"
              />
            </CodeBox>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="benutzt – Übersicht in den Einstellungen">
          <GallerySlot wide>
            <CodeBox title="Wiederherstellungscodes" meta="8 von 10 übrig">
              <CodeGrid label="Wiederherstellungscodes" codes={USED} />
            </CodeBox>
          </GallerySlot>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="key und qr – Einrichtung der Authenticator-App">
        <GalleryRow label="Schlüssel in Vierergruppen">
          <GallerySlot wide>
            <CodeBox title="Einrichtungs-Schlüssel">
              <CodeKey label="Einrichtungs-Schlüssel" value="JBSWY3DPEHPK3PXP7KQM2N4R" />
            </CodeBox>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="QR-Code + Schlüssel nebeneinander">
          <GallerySlot wide>
            <CodeBox title="Mit der Authenticator-App scannen">
              <CodeQr value={URI} label="QR-Code für die Authenticator-App">
                <CodeHint>Scannen geht nicht? Gib den Schlüssel von Hand ein:</CodeHint>
                <CodeKey label="Einrichtungs-Schlüssel" value="JBSWY3DPEHPK3PXP7KQM2N4R" />
                <CodeActions copyText="JBSWY3DPEHPK3PXP7KQM2N4R" copyLabel="Schlüssel kopieren" />
                <CodeHint>Konto: jana@nordlicht-webstudio.example · BillJack</CodeHint>
              </CodeQr>
            </CodeBox>
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'CodeBox',
  summary:
    'codes (Raster, benutzt) · key (Vierergruppen) · qr (QR-Code im hellen Rahmen + Schlüssel) · Kopieren/Herunterladen',
  Gallery,
});
