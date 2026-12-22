import { createTranslator, defineMessages } from '../../../i18n/index.ts';

// Texts of UploadZone.
export const uploadText = createTranslator(
  defineMessages({
    prompt: 'Beleg hierher ziehen oder',
    pick: 'auswählen',
    pickOne: 'Datei hierher ziehen oder',
    meta: 'PDF, JPG oder PNG, höchstens {size}',
    drop: {
      one: 'Loslassen, um {count} Datei hochzuladen',
      other: 'Loslassen, um {count} Dateien hochzuladen',
    },
    uploading: 'wird hochgeladen',
    done: 'Hochgeladen',
    rejected: 'Abgelehnt',
    remove: 'Entfernen',
    cancel: 'Abbrechen',
    files: 'Dateien',
    tooLarge: 'Die Datei ist größer als {size}. Verkleinere den Scan oder teile ihn auf.',
    wrongType: 'Dieser Dateityp wird nicht angenommen. Lade PDF, JPG oder PNG hoch.',
    tooMany: 'Es passt nur eine Datei. Wähle eine aus.',
    broken: 'Die Datei konnte nicht gelesen werden. Prüfe sie und versuche es erneut.',
  }),
);
