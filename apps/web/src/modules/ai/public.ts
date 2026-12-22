// What other web modules may use from the AI module: the suggestion slot of the receipt editor
// and the German words for the kinds of failure (settings page). The settings page itself lives
// in the settings module.
export { aiFailureText } from './ai.messages.ts';
export {
  ReceiptSuggestionSlot,
  type ReceiptSuggestionSlotProps,
} from './ReceiptSuggestionSlot.tsx';
