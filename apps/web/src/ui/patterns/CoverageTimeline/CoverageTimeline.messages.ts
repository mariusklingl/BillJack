import { createTranslator, defineMessages } from '../../../i18n/index.ts';

// Texts of CoverageTimeline.
export const coverageTimelineText = createTranslator(
  defineMessages({
    kindCovered: 'Abgedeckt',
    kindConfirmed: 'Keine Bewegungen bestätigt',
    kindGap: 'Lücke',
    colKind: 'Art',
    colPeriod: 'Zeitraum',
    colDays: 'Tage',
    colActions: 'Aktion',
    period: '{from} – {to}',
    days: { one: '{count} Tag', other: '{count} Tage' },
    today: 'heute',
    empty: 'Keine Angaben für diesen Zeitraum.',
    loading: '{title} wird geladen',
    months: 'Jan,Feb,Mär,Apr,Mai,Jun,Jul,Aug,Sep,Okt,Nov,Dez',
  }),
);
