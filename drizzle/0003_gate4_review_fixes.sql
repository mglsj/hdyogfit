ALTER TABLE "expense" ADD COLUMN "op_id" uuid;--> statement-breakpoint
ALTER TABLE "membership" ADD COLUMN "party" text;--> statement-breakpoint
ALTER TABLE "money_movement" ADD COLUMN "op_id" uuid;--> statement-breakpoint
ALTER TABLE "expense" ADD CONSTRAINT "expense_op_id_unique" UNIQUE("op_id");--> statement-breakpoint
ALTER TABLE "money_movement" ADD CONSTRAINT "money_movement_op_id_unique" UNIQUE("op_id");--> statement-breakpoint
-- Existing plans: the payer is a member's family if any of them has one, otherwise a member.
UPDATE "membership" ms SET "party" = (
	SELECT CASE WHEN m.family_id IS NOT NULL THEN 'family:' || m.family_id ELSE 'member:' || m.id END
	FROM membership_member mm JOIN member m ON m.id = mm.member_id
	WHERE mm.membership_id = ms.id
	ORDER BY (m.family_id IS NULL), m.id
	LIMIT 1
) WHERE "party" IS NULL;
--> statement-breakpoint
-- A journal must always have at least two lines that balance: check every journal a line
-- change touches (both sides of a move), and new journals themselves.
CREATE OR REPLACE FUNCTION assert_journal_balanced(target uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
	d bigint;
	c bigint;
	n int;
BEGIN
	IF NOT EXISTS (SELECT 1 FROM journal WHERE id = target) THEN
		RETURN;
	END IF;
	SELECT coalesce(sum(debit_paise), 0), coalesce(sum(credit_paise), 0), count(*)
		INTO d, c, n FROM journal_line WHERE journal_id = target;
	IF n < 2 OR d <> c THEN
		RAISE EXCEPTION 'unbalanced journal %', target USING ERRCODE = '23514';
	END IF;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION check_journal_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF TG_TABLE_NAME = 'journal' THEN
		PERFORM assert_journal_balanced(NEW.id);
		RETURN NULL;
	END IF;
	IF TG_OP <> 'INSERT' THEN
		PERFORM assert_journal_balanced(OLD.journal_id);
	END IF;
	IF TG_OP <> 'DELETE' AND (TG_OP = 'INSERT' OR NEW.journal_id IS DISTINCT FROM OLD.journal_id) THEN
		PERFORM assert_journal_balanced(NEW.journal_id);
	END IF;
	RETURN NULL;
END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER journal_has_lines AFTER INSERT ON journal
	DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_journal_balanced();
