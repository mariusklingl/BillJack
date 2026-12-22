import { createTranslator, defineMessages } from '../../../i18n/index.ts';

// Texts of ColumnMapper.
export const columnMapperText = createTranslator(
  defineMessages({
    choose: 'Spalte wählen',
    none: 'nicht zugeordnet',
    more: 'weitere Spalte',
    unnamed: 'Spalte {number}',
    columnOf: '{label}, Spalte {number}',
    example: 'Beispiel: {value}',
    exampleEmpty: 'Beispiel: (leer)',
    usedBy: 'bei {label}',
  }),
);
