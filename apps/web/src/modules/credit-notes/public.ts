// What other web modules may use from corrections: the invoice page starts a cancellation or a
// correction and lists the corrections of the invoice (R-KOR-07).
export { creditNotesModule } from './module.ts';
export { CancelDialog, type CancelDialogProps } from './CancelDialog.tsx';
export { CorrectionLinks } from './CorrectionLinks.tsx';
export { useStartCorrection } from './api.ts';
export { correctionText } from './corrections.messages.ts';
