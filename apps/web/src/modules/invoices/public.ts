// What other web modules may use from invoices. The allocation (3.1) and the credit notes (3.3)
// read invoices over their own calls and the contract. The recurring invoices (4.1) build their
// template editor from the editor's sections and its form state, so a template looks and behaves
// like the invoice it will become.
export { invoicesModule } from './module.ts';
export { ItemsSection } from './components/ItemsSection.tsx';
export { PlaceholderField } from './components/PlaceholderField.tsx';
export { RecipientSection } from './components/RecipientSection.tsx';
export { FooterSection, TextsSection } from './components/TextsSection.tsx';
export {
  contentOf as invoiceContentOf,
  emptyItem,
  newItemKey,
  percentText,
  quantityText,
  type DiscountDraft,
  type FieldErrors,
  type FormState as InvoiceFormState,
  type ItemDraft,
} from './editor-state.ts';
export { editorContextOptions, fetchContactDefaults } from './api.ts';
