// A small, typed message catalogue (no i18n library). German only for now; adding a language
// means adding a second catalogue of the same shape.
//
//   const messages = defineMessages({ close: 'Schließen', items: { one: '{count} Eintrag', other: '{count} Einträge' } });
//   const t = createTranslator(messages);
//   t('close');                      // "Schließen"
//   t('items', { count: 3 });        // "3 Einträge"   (plural chosen by Intl.PluralRules)

export type PluralMessage = {
  readonly zero?: string;
  readonly one?: string;
  readonly two?: string;
  readonly few?: string;
  readonly many?: string;
  readonly other: string;
};

export type Message = string | PluralMessage;
export type Catalogue = Readonly<Record<string, Message>>;
export type Params = Readonly<Record<string, string | number>>;

/** Identity helper that keeps the literal keys of a catalogue. */
export function defineMessages<const C extends Catalogue>(catalogue: C): C {
  return catalogue;
}

export type Translator<C extends Catalogue> = (key: keyof C & string, params?: Params) => string;

export function createTranslator<C extends Catalogue>(
  catalogue: C,
  locale = 'de-DE',
): Translator<C> {
  const rules = new Intl.PluralRules(locale);
  return (key, params) => {
    const message = catalogue[key];
    if (message === undefined) return key;
    let text: string;
    if (typeof message === 'string') {
      text = message;
    } else {
      const count = params?.['count'];
      const category = typeof count === 'number' ? rules.select(count) : 'other';
      text = message[category] ?? message.other;
    }
    return text.replace(/\{(\w+)\}/g, (placeholder: string, name: string) => {
      const value = params?.[name];
      return value === undefined ? placeholder : String(value);
    });
  };
}
