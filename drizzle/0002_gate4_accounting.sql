CREATE TABLE "allocation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bill_id" uuid NOT NULL,
	"payment_id" uuid,
	"source" text NOT NULL,
	"amount_paise" integer NOT NULL,
	"journal_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bill" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"number" text NOT NULL,
	"membership_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"service_from" date NOT NULL,
	"service_to" date NOT NULL,
	"issued_on" date NOT NULL,
	"party" text NOT NULL,
	"snapshot" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bill_key_unique" UNIQUE("key"),
	CONSTRAINT "bill_number_unique" UNIQUE("number")
);
--> statement-breakpoint
CREATE TABLE "document_sequence" (
	"type" text NOT NULL,
	"financial_year" text NOT NULL,
	"last" integer NOT NULL,
	CONSTRAINT "document_sequence_type_financial_year_pk" PRIMARY KEY("type","financial_year")
);
--> statement-breakpoint
CREATE TABLE "expense" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"spent_on" date NOT NULL,
	"account_id" uuid NOT NULL,
	"amount_paise" integer NOT NULL,
	"method" text NOT NULL,
	"payee" text,
	"note" text,
	"reminder_id" uuid,
	"journal_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reversed_at" timestamp with time zone,
	"reverse_reason" text,
	CONSTRAINT "expense_amount" CHECK ("expense"."amount_paise" > 0)
);
--> statement-breakpoint
CREATE TABLE "expense_reminder" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"title" text NOT NULL,
	"amount_paise" integer,
	"day_of_month" integer NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "journal" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"posting_date" date NOT NULL,
	"kind" text NOT NULL,
	"source_type" text NOT NULL,
	"source_id" text NOT NULL,
	"memo" text,
	"reverses_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "journal_line" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"journal_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"party" text,
	"debit_paise" integer DEFAULT 0 NOT NULL,
	"credit_paise" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "journal_line_one_side" CHECK ("journal_line"."debit_paise" >= 0 and "journal_line"."credit_paise" >= 0 and ("journal_line"."debit_paise" = 0) <> ("journal_line"."credit_paise" = 0))
);
--> statement-breakpoint
CREATE TABLE "ledger_account" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name_en" text NOT NULL,
	"name_hi" text NOT NULL,
	"kind" text NOT NULL,
	"owner_user_id" uuid,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ledger_account_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "money_movement" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"moved_on" date NOT NULL,
	"amount_paise" integer NOT NULL,
	"method" text,
	"owner_user_id" uuid,
	"party" text,
	"note" text,
	"journal_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "money_movement_amount" CHECK ("money_movement"."amount_paise" > 0)
);
--> statement-breakpoint
CREATE TABLE "payment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"op_id" uuid NOT NULL,
	"receipt_number" text NOT NULL,
	"party" text NOT NULL,
	"received_on" date NOT NULL,
	"total_paise" integer NOT NULL,
	"note" text,
	"snapshot" jsonb NOT NULL,
	"journal_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by" uuid,
	"void_reason" text,
	CONSTRAINT "payment_op_id_unique" UNIQUE("op_id"),
	CONSTRAINT "payment_receipt_number_unique" UNIQUE("receipt_number"),
	CONSTRAINT "payment_total" CHECK ("payment"."total_paise" > 0)
);
--> statement-breakpoint
CREATE TABLE "payment_leg" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payment_id" uuid NOT NULL,
	"method" text NOT NULL,
	"amount_paise" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "period_lock" (
	"month" text PRIMARY KEY NOT NULL,
	"locked_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "studio_setting" (
	"key" text PRIMARY KEY NOT NULL,
	"value" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "charge" ADD COLUMN "bill_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "allocation" ADD CONSTRAINT "allocation_bill_id_bill_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bill"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "allocation" ADD CONSTRAINT "allocation_payment_id_payment_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payment"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "allocation" ADD CONSTRAINT "allocation_journal_id_journal_id_fk" FOREIGN KEY ("journal_id") REFERENCES "public"."journal"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill" ADD CONSTRAINT "bill_membership_id_membership_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."membership"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense" ADD CONSTRAINT "expense_account_id_ledger_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."ledger_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense" ADD CONSTRAINT "expense_reminder_id_expense_reminder_id_fk" FOREIGN KEY ("reminder_id") REFERENCES "public"."expense_reminder"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense" ADD CONSTRAINT "expense_journal_id_journal_id_fk" FOREIGN KEY ("journal_id") REFERENCES "public"."journal"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense" ADD CONSTRAINT "expense_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_reminder" ADD CONSTRAINT "expense_reminder_account_id_ledger_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."ledger_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal" ADD CONSTRAINT "journal_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_line" ADD CONSTRAINT "journal_line_journal_id_journal_id_fk" FOREIGN KEY ("journal_id") REFERENCES "public"."journal"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_line" ADD CONSTRAINT "journal_line_account_id_ledger_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."ledger_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_account" ADD CONSTRAINT "ledger_account_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "money_movement" ADD CONSTRAINT "money_movement_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "money_movement" ADD CONSTRAINT "money_movement_journal_id_journal_id_fk" FOREIGN KEY ("journal_id") REFERENCES "public"."journal"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "money_movement" ADD CONSTRAINT "money_movement_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_journal_id_journal_id_fk" FOREIGN KEY ("journal_id") REFERENCES "public"."journal"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_voided_by_user_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_leg" ADD CONSTRAINT "payment_leg_payment_id_payment_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payment"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "period_lock" ADD CONSTRAINT "period_lock_locked_by_user_id_fk" FOREIGN KEY ("locked_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "allocation_bill" ON "allocation" USING btree ("bill_id");--> statement-breakpoint
CREATE INDEX "allocation_payment" ON "allocation" USING btree ("payment_id");--> statement-breakpoint
CREATE INDEX "bill_party_date" ON "bill" USING btree ("party","service_from");--> statement-breakpoint
CREATE INDEX "expense_spent_on" ON "expense" USING btree ("spent_on");--> statement-breakpoint
CREATE INDEX "journal_posting_date" ON "journal" USING btree ("posting_date");--> statement-breakpoint
CREATE INDEX "journal_source" ON "journal" USING btree ("source_type","source_id");--> statement-breakpoint
CREATE INDEX "journal_line_journal" ON "journal_line" USING btree ("journal_id");--> statement-breakpoint
CREATE INDEX "journal_line_account_party" ON "journal_line" USING btree ("account_id","party");--> statement-breakpoint
CREATE INDEX "payment_party" ON "payment" USING btree ("party","received_on");--> statement-breakpoint
ALTER TABLE "charge" ADD CONSTRAINT "charge_bill_id_bill_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bill"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "charge_bill" ON "charge" USING btree ("bill_id");--> statement-breakpoint
-- Every journal must balance when its transaction commits (debits = credits, at least two lines).
CREATE FUNCTION check_journal_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
	target uuid := coalesce(NEW.journal_id, OLD.journal_id);
	d bigint;
	c bigint;
	n int;
BEGIN
	SELECT coalesce(sum(debit_paise), 0), coalesce(sum(credit_paise), 0), count(*)
		INTO d, c, n FROM journal_line WHERE journal_id = target;
	IF n > 0 AND (n < 2 OR d <> c) THEN
		RAISE EXCEPTION 'unbalanced journal %', target USING ERRCODE = '23514';
	END IF;
	RETURN NULL;
END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER journal_balanced AFTER INSERT OR UPDATE OR DELETE ON journal_line
	DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_journal_balanced();
--> statement-breakpoint
-- Nothing may be posted into a month an owner has locked.
CREATE FUNCTION check_period_open() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF EXISTS (SELECT 1 FROM period_lock WHERE month = to_char(NEW.posting_date, 'YYYY-MM')) THEN
		RAISE EXCEPTION 'month % is locked', to_char(NEW.posting_date, 'YYYY-MM') USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER journal_period_open BEFORE INSERT OR UPDATE ON journal
	FOR EACH ROW EXECUTE FUNCTION check_period_open();
--> statement-breakpoint
INSERT INTO ledger_account (code, name_en, name_hi, kind) VALUES
	('cash', 'Cash', 'नकद', 'asset'),
	('bank', 'Bank (UPI)', 'बैंक (UPI)', 'asset'),
	('receivables', 'Fees due', 'बकाया फ़ीस', 'asset'),
	('fee_income', 'Fee income', 'फ़ीस आमदनी', 'income'),
	('customer_advances', 'Advances and credit', 'एडवांस और जमा', 'liability'),
	('opening_equity', 'Opening balances', 'शुरुआती बैलेंस', 'equity'),
	('expense:rent', 'Rent', 'किराया', 'expense'),
	('expense:electricity', 'Electricity', 'बिजली', 'expense'),
	('expense:supplies', 'Supplies', 'सामान', 'expense'),
	('expense:maintenance', 'Repairs and upkeep', 'मरम्मत', 'expense'),
	('expense:other', 'Other', 'अन्य', 'expense');
