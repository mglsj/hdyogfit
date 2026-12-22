CREATE TABLE "class_teacher" (
	"batch_id" uuid NOT NULL,
	"date" date NOT NULL,
	"teacher_user_id" uuid NOT NULL,
	"status" text NOT NULL,
	"stand_in_user_id" uuid,
	"marked_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "class_teacher_batch_id_date_pk" PRIMARY KEY("batch_id","date"),
	CONSTRAINT "class_teacher_status" CHECK ("class_teacher"."status" in ('present','absent')),
	CONSTRAINT "class_teacher_stand_in" CHECK ("class_teacher"."stand_in_user_id" is null or ("class_teacher"."status" = 'absent' and "class_teacher"."stand_in_user_id" <> "class_teacher"."teacher_user_id"))
);
--> statement-breakpoint
ALTER TABLE "expense" ADD COLUMN "teacher_user_id" uuid;--> statement-breakpoint
ALTER TABLE "expense" ADD COLUMN "for_month" text;--> statement-breakpoint
ALTER TABLE "class_teacher" ADD CONSTRAINT "class_teacher_batch_id_batch_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."batch"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_teacher" ADD CONSTRAINT "class_teacher_teacher_user_id_user_id_fk" FOREIGN KEY ("teacher_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_teacher" ADD CONSTRAINT "class_teacher_stand_in_user_id_user_id_fk" FOREIGN KEY ("stand_in_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_teacher" ADD CONSTRAINT "class_teacher_marked_by_user_id_fk" FOREIGN KEY ("marked_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "class_teacher_teacher" ON "class_teacher" USING btree ("teacher_user_id","date");--> statement-breakpoint
CREATE INDEX "class_teacher_stand_in" ON "class_teacher" USING btree ("stand_in_user_id");--> statement-breakpoint
ALTER TABLE "expense" ADD CONSTRAINT "expense_teacher_user_id_user_id_fk" FOREIGN KEY ("teacher_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "expense_teacher" ON "expense" USING btree ("teacher_user_id");--> statement-breakpoint
ALTER TABLE "expense" ADD CONSTRAINT "expense_teacher_month" CHECK ("expense"."teacher_user_id" is null or "expense"."for_month" is not null);