// What other web modules may use from banking. Nothing yet: the allocation of a movement to a
// receipt or an invoice will get its picker here.
export { bankingModule } from './module.ts';
// Ignoring asks for a reason (R-EUR-05) – on the bank list and on the allocation workbench.
export {
  IgnoreDialog,
  ignoreReasonText,
  type IgnoreDialogProps,
} from './components/IgnoreDialog.tsx';
