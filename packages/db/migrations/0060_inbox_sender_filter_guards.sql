-- Guards of the inbox after review finding B-2 (SQLSTATE BJ001 = "this data cannot be changed",
-- see 0002_kernel_guards). An attachment additionally carries
-- - `ai_reading`: whether the AI reads it on its own – moves on freely (queued → share_used …);
-- - `payee_iban`, `bank_warning`: what reading the e-invoice found – written once, like `findings`;
-- - `bank_confirmed_at`, `bank_confirmed_by`: the confirmation that the bank details were checked
--   – set once, never taken back.
-- A mail the sender filter held back has no attachments.

CREATE OR REPLACE FUNCTION billjack_inbound_attachments_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  mutable constant text[] := ARRAY['state', 'receipt_id', 'e_invoice_syntax', 'e_invoice_embedded',
                                   'findings', 'ai_reading', 'payee_iban', 'bank_warning',
                                   'bank_confirmed_at', 'bank_confirmed_by', 'updated_at'];
  owner record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'inbound_attachments: an attachment cannot be deleted' USING ERRCODE = 'BJ001';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - mutable) IS DISTINCT FROM (to_jsonb(OLD) - mutable) THEN
      RAISE EXCEPTION 'inbound_attachments: only the state of an attachment changes'
        USING ERRCODE = 'BJ001';
    END IF;
    IF NEW.state IS DISTINCT FROM OLD.state AND NOT (
         (OLD.state = 'pending' AND NEW.state IN ('draft', 'failed', 'discarded'))
      OR (OLD.state = 'failed' AND NEW.state IN ('pending', 'draft', 'discarded'))
      OR (OLD.state = 'draft' AND NEW.state IN ('finalized', 'discarded'))
      OR (OLD.state = 'skipped' AND NEW.state = 'discarded')
    ) THEN
      RAISE EXCEPTION 'inbound_attachments: % cannot become %', OLD.state, NEW.state
        USING ERRCODE = 'BJ001';
    END IF;
    -- The receipt is set when the draft is made and kept until it is finalized or discarded.
    IF OLD.receipt_id IS NOT NULL AND NEW.receipt_id IS NOT NULL
       AND NEW.receipt_id IS DISTINCT FROM OLD.receipt_id THEN
      RAISE EXCEPTION 'inbound_attachments: the receipt cannot be exchanged' USING ERRCODE = 'BJ001';
    END IF;
    -- What reading the e-invoice found is written once, when leaving pending/failed.
    IF OLD.state NOT IN ('pending', 'failed')
       AND (NEW.e_invoice_syntax IS DISTINCT FROM OLD.e_invoice_syntax
            OR NEW.e_invoice_embedded IS DISTINCT FROM OLD.e_invoice_embedded
            OR NEW.findings IS DISTINCT FROM OLD.findings
            OR NEW.payee_iban IS DISTINCT FROM OLD.payee_iban
            OR NEW.bank_warning IS DISTINCT FROM OLD.bank_warning) THEN
      RAISE EXCEPTION 'inbound_attachments: the e-invoice result is written once'
        USING ERRCODE = 'BJ001';
    END IF;
    -- The confirmation of the bank details is given once and stays.
    IF OLD.bank_confirmed_at IS NOT NULL
       AND (NEW.bank_confirmed_at IS DISTINCT FROM OLD.bank_confirmed_at
            OR NEW.bank_confirmed_by IS DISTINCT FROM OLD.bank_confirmed_by) THEN
      RAISE EXCEPTION 'inbound_attachments: the confirmation of the bank details stays'
        USING ERRCODE = 'BJ001';
    END IF;
    RETURN NEW;
  END IF;

  -- INSERT: a new attachment waits for its draft or was skipped.
  IF NEW.state NOT IN ('pending', 'skipped') OR NEW.receipt_id IS NOT NULL
     OR NEW.payee_iban IS NOT NULL OR NEW.bank_warning OR NEW.bank_confirmed_at IS NOT NULL THEN
    RAISE EXCEPTION 'inbound_attachments: a new attachment is pending or skipped'
      USING ERRCODE = 'BJ001';
  END IF;
  SELECT workspace_id, disposition INTO owner FROM inbound_messages WHERE id = NEW.message_id;
  IF NOT FOUND OR owner.workspace_id IS DISTINCT FROM NEW.workspace_id THEN
    RAISE EXCEPTION 'inbound_attachments: the mail does not belong to this workspace'
      USING ERRCODE = 'BJ001';
  END IF;
  IF owner.disposition <> 'taken' THEN
    RAISE EXCEPTION 'inbound_attachments: a mail held back by the sender filter has no attachments'
      USING ERRCODE = 'BJ001';
  END IF;
  IF NEW.file_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM files WHERE id = NEW.file_id AND workspace_id = NEW.workspace_id) THEN
    RAISE EXCEPTION 'inbound_attachments: the file does not belong to this workspace'
      USING ERRCODE = 'BJ001';
  END IF;
  RETURN NEW;
END;
$$;
