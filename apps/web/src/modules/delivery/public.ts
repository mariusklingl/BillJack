// What other web modules may use from the delivery module: the send dialog (R-RE-10: a document
// leaves only through it), the delivery log of a document, and the German reasons of failures.
export { SendDocumentDialog, type SendDocumentDialogProps } from './SendDocumentDialog.tsx';
export { DeliveryLog, type DeliveryLogProps } from './DeliveryLog.tsx';
export { mailFailureText } from './delivery.messages.ts';
