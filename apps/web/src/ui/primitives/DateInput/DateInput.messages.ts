import { createTranslator, defineMessages } from '../../../i18n/index.ts';

// Texts of DateInput.
export const dateText = createTranslator(
  defineMessages({
    placeholder: 'TT.MM.JJJJ',
    openCalendar: 'Kalender öffnen',
    calendar: 'Kalender',
    previousMonth: 'Vorheriger Monat',
    nextMonth: 'Nächster Monat',
    from: 'Von',
    to: 'Bis',
    separator: '–',
    today: 'Heute',
    monthEnd: 'Monatsende',
    thisMonth: 'Dieser Monat',
    lastMonth: 'Letzter Monat',
    thisQuarter: 'Dieses Quartal',
    presets: 'Kurzwahl',
  }),
);
