CREATE TABLE "rate_limits" (
	"key" text PRIMARY KEY,
	"count" integer NOT NULL,
	"reset_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "vault_categories" ADD COLUMN "edited_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "vault_items" ADD COLUMN "edited_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "expense_categories" ADD COLUMN "edited_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "financial_accounts" ADD COLUMN "edited_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "edited_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "recurring_rules" ADD COLUMN "edited_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "budgets" ADD COLUMN "edited_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "preferred_currency" SET DEFAULT 'PKR';--> statement-breakpoint
ALTER TABLE "financial_accounts" ALTER COLUMN "currency" SET DEFAULT 'PKR';--> statement-breakpoint
ALTER TABLE "transactions" ALTER COLUMN "currency" SET DEFAULT 'PKR';--> statement-breakpoint
ALTER TABLE "recurring_rules" ALTER COLUMN "currency" SET DEFAULT 'PKR';--> statement-breakpoint
ALTER TABLE "budgets" ALTER COLUMN "currency" SET DEFAULT 'PKR';--> statement-breakpoint
DROP INDEX "budgets_user_category_month_year_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "budgets_user_category_month_year_idx" ON "budgets" ("user_id","category_id","month","year") WHERE "deleted_at" is null;
--> statement-breakpoint
UPDATE "vault_categories" SET "edited_at" = "updated_at";
--> statement-breakpoint
UPDATE "vault_items" SET "edited_at" = "updated_at";
--> statement-breakpoint
UPDATE "expense_categories" SET "edited_at" = "updated_at";
--> statement-breakpoint
UPDATE "financial_accounts" SET "edited_at" = "updated_at";
--> statement-breakpoint
UPDATE "transactions" SET "edited_at" = "updated_at";
--> statement-breakpoint
UPDATE "recurring_rules" SET "edited_at" = "updated_at";
--> statement-breakpoint
UPDATE "budgets" SET "edited_at" = "updated_at";
--> statement-breakpoint
UPDATE "financial_accounts" SET "currency" = 'PKR', "updated_at" = now() WHERE "currency" = 'USD';
--> statement-breakpoint
UPDATE "transactions" SET "currency" = 'PKR', "updated_at" = now() WHERE "currency" = 'USD';
--> statement-breakpoint
UPDATE "recurring_rules" SET "currency" = 'PKR', "updated_at" = now() WHERE "currency" = 'USD';
--> statement-breakpoint
UPDATE "budgets" SET "currency" = 'PKR', "updated_at" = now() WHERE "currency" = 'USD';
--> statement-breakpoint
UPDATE "users" SET "preferred_currency" = 'PKR' WHERE "preferred_currency" = 'USD';
