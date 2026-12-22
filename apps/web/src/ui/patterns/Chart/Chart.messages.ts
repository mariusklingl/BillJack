// Texts of Chart that the block cannot know from its caller.
import { createTranslator, defineMessages } from '../../../i18n/index.ts';

export const chartMessages = defineMessages({
  income: 'Einnahmen',
  expense: 'Ausgaben',
  profit: 'Gewinn',
  sum: 'Summe',
  inEuro: 'in €',
  current: 'lfd.',
  currentHeader: '{month} (lfd.)',
  empty: '–',
  loading: '{title} wird geladen',
  date: 'Datum',
  value: 'Stand',
  asOf: 'Stand {date}',
  limit: '{label}',
});

export const chartText = createTranslator(chartMessages);
