// R-MAHN-01 (§ 286 Abs. 3 BGB): a customer who is no business is only in
// default 30 days after the due date if the invoice says so. The notice is a default of the
// footer of a new invoice – the person can reword or remove it like any other text.

/**
 * The footer with the notice for a customer who is no business, without it for a business. The
 * notice is added as its own paragraph once, and taken out again only where it stands word for
 * word (a reworded notice is the person's text and stays).
 */
export function footerWithConsumerNotice(
  footer: string | null,
  notice: string,
  isConsumer: boolean,
): string | null {
  const text = footer ?? '';
  const has = notice.trim() !== '' && text.includes(notice);
  if (isConsumer) {
    if (has || notice.trim() === '') return footer;
    return text.trim() === '' ? notice : `${text.trimEnd()}\n\n${notice}`;
  }
  if (!has) return footer;
  const without = text
    .replace(notice, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return without === '' ? null : without;
}
