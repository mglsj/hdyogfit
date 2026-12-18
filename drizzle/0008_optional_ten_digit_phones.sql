ALTER TABLE "member" ALTER COLUMN "phone" DROP NOT NULL;--> statement-breakpoint
-- Mobile numbers are kept as just their ten digits.
UPDATE "member" SET "phone" = substr("phone", 4) WHERE "phone" ~ '^\+91[0-9]{10}$';--> statement-breakpoint
UPDATE "member" SET "emergency_phone" = substr("emergency_phone", 4) WHERE "emergency_phone" ~ '^\+91[0-9]{10}$';--> statement-breakpoint
UPDATE "member_guardian" SET "phone" = substr("phone", 4) WHERE "phone" ~ '^\+91[0-9]{10}$';--> statement-breakpoint
-- 9999999999 stood in for "no number" while a mobile number was required.
UPDATE "member" SET "phone" = NULL WHERE "phone" = '9999999999';--> statement-breakpoint
UPDATE "member" SET "emergency_phone" = NULL WHERE "emergency_phone" = '9999999999';
