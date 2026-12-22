-- R-NUM-05: a range counts the numbers it handed out. Ranges that exist already are treated as
-- used (the column is added with 1, new rows then start at 0): nobody can tell afterwards whether
-- a number was taken from them, and a used range must never go back (R-NUM-04).
ALTER TABLE "number_sequences" ADD COLUMN "issued_count" bigint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "number_sequences" ALTER COLUMN "issued_count" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "number_sequences" ADD CONSTRAINT "number_sequences_issued_count_check" CHECK ("number_sequences"."issued_count" >= 0);
