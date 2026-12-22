-- One list of people to call: a kid's guardians, or an adult's emergency contacts.
-- Stop rather than lose an emergency contact that has no place in it.
DO $$ BEGIN
	IF EXISTS (
		SELECT 1 FROM "member" WHERE nullif(btrim("emergency_name"), '') IS NOT NULL AND "emergency_phone" IS NULL
	) THEN RAISE EXCEPTION 'An emergency contact has a name but no phone number';
	END IF;
	IF EXISTS (
		SELECT 1 FROM "member" kid WHERE kid.category = 'junior' AND kid.emergency_phone IS NOT NULL AND NOT EXISTS (
			SELECT 1 FROM "member_guardian" g LEFT JOIN "member" adult ON adult.id = g.guardian_member_id
			WHERE g.member_id = kid.id AND coalesce(adult.phone, g.phone) = kid.emergency_phone
				AND lower(coalesce(nullif(btrim(kid.emergency_name), ''), adult.full_name, g.name))
					= lower(btrim(coalesce(adult.full_name, g.name)))
		)
	) THEN RAISE EXCEPTION 'A kid has an emergency contact who is not one of their guardians';
	END IF;
END $$;--> statement-breakpoint
ALTER TABLE "member_guardian" DROP CONSTRAINT "member_guardian_identity";--> statement-breakpoint
ALTER TABLE "member_guardian" ADD CONSTRAINT "member_guardian_identity" CHECK ("member_guardian"."guardian_member_id" is not null or "member_guardian"."phone" is not null);--> statement-breakpoint
-- Adults' emergency numbers. One without a name gets it from the guardian or member who has
-- that number, if that is just one person.
INSERT INTO "member_guardian" ("member_id", "name", "phone")
SELECT m.id, coalesce(nullif(btrim(m.emergency_name), ''), known.name), m.emergency_phone
FROM "member" m LEFT JOIN LATERAL (
	SELECT min(p.name) AS name FROM (
		SELECT btrim(name) AS name FROM "member_guardian" WHERE phone = m.emergency_phone AND name IS NOT NULL
		UNION ALL
		SELECT btrim(full_name) FROM "member" WHERE phone = m.emergency_phone AND id <> m.id
	) p HAVING count(DISTINCT lower(p.name)) = 1
) known ON true
WHERE m.category = 'senior' AND m.emergency_phone IS NOT NULL;--> statement-breakpoint
-- Adults' contacts who are members themselves: the same number and full name as an adult
-- nobody else shares that number with. Kids' guardians are left alone: a link decides who can see the kid,
-- so owners make it.
UPDATE "member_guardian" g SET "guardian_member_id" = adult.id, "name" = NULL, "phone" = NULL
FROM "member" adult, "member" person
WHERE person.id = g.member_id AND person.category = 'senior' AND g.guardian_member_id IS NULL
	AND adult.category = 'senior' AND adult.id <> g.member_id AND adult.phone = g.phone
	AND lower(btrim(adult.full_name)) = lower(btrim(g.name))
	AND (SELECT count(*) FROM "member" o WHERE o.category = 'senior' AND o.phone = g.phone) = 1;--> statement-breakpoint
ALTER TABLE "member" DROP COLUMN "emergency_name";--> statement-breakpoint
ALTER TABLE "member" DROP COLUMN "emergency_phone";
