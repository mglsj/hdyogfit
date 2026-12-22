ALTER TABLE "member_guardian" ADD COLUMN "email" text;--> statement-breakpoint
ALTER TABLE "member_guardian" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- The guardian whose number was also written on the kid is the one who gets the messages.
UPDATE "member_guardian" g SET "position" = o.n FROM (
	SELECT g.id, row_number() OVER (
		PARTITION BY g.member_id
		ORDER BY coalesce(coalesce(adult.phone, g.phone) = kid.phone, false) DESC, g.id
	) - 1 AS n
	FROM "member_guardian" g
	JOIN "member" kid ON kid.id = g.member_id
	LEFT JOIN "member" adult ON adult.id = g.guardian_member_id
) o WHERE o.id = g.id;--> statement-breakpoint
-- Kids' numbers are about to go: stop if one isn't also on a guardian.
DO $$ BEGIN
	IF EXISTS (
		SELECT 1 FROM "member" kid WHERE kid.category = 'junior' AND kid.phone IS NOT NULL AND NOT EXISTS (
			SELECT 1 FROM "member_guardian" g LEFT JOIN "member" adult ON adult.id = g.guardian_member_id
			WHERE g.member_id = kid.id AND coalesce(adult.phone, g.phone) = kid.phone
		)
	) THEN RAISE EXCEPTION 'A kid has a phone number that none of their guardians has';
	END IF;
END $$;--> statement-breakpoint
-- The owners checked these addresses: with one guardian, the email is that guardian's.
UPDATE "member_guardian" g SET "email" = lower(kid.email) FROM "member" kid
WHERE kid.id = g.member_id AND kid.category = 'junior' AND g.guardian_member_id IS NULL
	AND (SELECT count(*) FROM "member_guardian" o WHERE o.member_id = kid.id) = 1;--> statement-breakpoint
-- With several, only the owners know whose it is: stop rather than lose it.
DO $$ BEGIN
	IF EXISTS (
		SELECT 1 FROM "member" kid WHERE kid.category = 'junior' AND kid.email IS NOT NULL AND NOT EXISTS (
			SELECT 1 FROM "member_guardian" g LEFT JOIN "member" adult ON adult.id = g.guardian_member_id
			WHERE g.member_id = kid.id AND lower(coalesce(adult.email, g.email)) = lower(kid.email)
		)
	) THEN RAISE EXCEPTION 'A kid has an email, and it is not known which guardian it belongs to';
	END IF;
END $$;--> statement-breakpoint
UPDATE "member" SET "phone" = NULL, "email" = NULL WHERE "category" = 'junior';--> statement-breakpoint
ALTER TABLE "member" ADD CONSTRAINT "member_kid_contact" CHECK ("member"."category" <> 'junior' or ("member"."phone" is null and "member"."email" is null));--> statement-breakpoint
UPDATE "package" SET "name_en" = 'Adult', "name_hi" = 'बड़े' WHERE "id" = 'senior' AND "name_en" = 'Senior';--> statement-breakpoint
UPDATE "package" SET "name_en" = 'Kid', "name_hi" = 'बच्चा' WHERE "id" = 'junior' AND "name_en" = 'Junior';--> statement-breakpoint
UPDATE "package" SET "name_en" = 'Kid siblings', "name_hi" = 'बच्चे (भाई-बहन)' WHERE "id" = 'junior_siblings' AND "name_en" = 'Junior siblings';
