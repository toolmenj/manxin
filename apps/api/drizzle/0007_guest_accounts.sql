ALTER TABLE "login_tokens" ADD COLUMN "guest_user_id" uuid;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "guest" boolean DEFAULT false NOT NULL;