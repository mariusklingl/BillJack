import { createTranslator, defineMessages } from '../../../i18n/index.ts';

// Texts of ColorSwatchPicker.
export const swatchText = createTranslator(
  defineMessages({
    label: 'Akzentfarbe',
    presets: 'Vorgaben',
    custom: 'Eigene Farbe',
    contrastGood: 'Kontrast auf weißem Papier {ratio} : 1 – gut lesbar.',
    contrastLow:
      'Auf weißem Papier nur {ratio} : 1 – Überschriften und Linien sind kaum lesbar. Wähle eine dunklere Farbe (mindestens {min} : 1).',
    invalid: 'Gib sechs Zeichen aus 0–9 und A–F ein, z. B. 1F4A5C.',
    petrol: 'Petrol',
    ink: 'Tinte',
    fir: 'Tanne',
    olive: 'Oliv',
    plum: 'Pflaume',
    wine: 'Weinrot',
    copper: 'Kupfer',
    graphite: 'Graphit',
  }),
);
