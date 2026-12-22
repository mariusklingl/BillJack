-- Data: the start category "Einkommensteuer / Vorauszahlung (privat)" (work package 9.4,
-- R-FRIST-02) for every workspace that exists already; new workspaces get it from the seeding of
-- the categories module (`start-categories.ts`, same key, same values).
-- It is a private withdrawal (`euer.privat.entnahmen`) like "Privatentnahme": it does not change
-- the profit. Idempotent: nothing is added where the key exists or where a category with the
-- same name (case and surrounding blanks ignored) exists already – the user's own stays as it is.
-- Runs as the migrator, which owns the table: row-level security does not apply, every row names
-- its workspace explicitly. The ID is a UUIDv7 built from the clock and random bytes.

INSERT INTO "categories" (
  "id", "workspace_id", "key", "name", "description", "group_key", "direction",
  "euer_position", "euer_position_memo", "allows_direct", "is_recurring_default",
  "default_private_share_pct", "required_details", "is_system", "sort"
)
SELECT
  encode(
    set_bit(
      set_bit(
        overlay(
          uuid_send(gen_random_uuid())
          placing substring(int8send((extract(epoch from clock_timestamp()) * 1000)::bigint) from 3)
          from 1 for 6
        ),
        52, 1
      ),
      53, 1
    ),
    'hex'
  )::uuid,
  w."id",
  'income_tax_prepayment',
  'Einkommensteuer / Vorauszahlung (privat)',
  'Zahlungen ans Finanzamt für deine Einkommensteuer, auch die Vorauszahlungen laut Bescheid. Sie sind eine Privatentnahme und mindern den Gewinn nicht.',
  'private',
  'private_withdrawal',
  'euer.privat.entnahmen',
  NULL,
  true,
  false,
  0,
  '{}'::text[],
  true,
  coalesce(
    (SELECT c."sort" FROM "categories" c
      WHERE c."workspace_id" = w."id" AND c."key" = 'private_withdrawal'),
    280
  ) + 5
FROM "workspaces" w
WHERE NOT EXISTS (
  SELECT 1 FROM "categories" c
   WHERE c."workspace_id" = w."id"
     AND (c."key" = 'income_tax_prepayment'
          OR lower(btrim(c."name")) = lower('Einkommensteuer / Vorauszahlung (privat)'))
);
