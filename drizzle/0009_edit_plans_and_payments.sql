ALTER TABLE "renewal_review" ALTER COLUMN "membership_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "payment" ADD COLUMN "replaced_by_id" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "renewal_review_no_plan" ON "renewal_review" USING btree ("member_id","date") WHERE "renewal_review"."membership_id" is null;