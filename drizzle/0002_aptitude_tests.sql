CREATE TABLE "aptitude_tests" (
	"id" text PRIMARY KEY NOT NULL,
	"application_id" text NOT NULL,
	"candidate_id" text NOT NULL,
	"status" text DEFAULT 'preparing' NOT NULL,
	"claimed_at" timestamp with time zone,
	"questions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"answers" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"score" integer,
	"passed" boolean,
	"report" jsonb,
	"model" text,
	"ai_consent_at" timestamp with time zone NOT NULL,
	"started_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"submitted_at" timestamp with time zone,
	"graded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "aptitude_tests_application_id_unique" UNIQUE("application_id")
);
--> statement-breakpoint
ALTER TABLE "aptitude_tests" ADD CONSTRAINT "aptitude_tests_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aptitude_tests" ADD CONSTRAINT "aptitude_tests_candidate_id_candidates_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."candidates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "aptitude_tests_candidate_idx" ON "aptitude_tests" USING btree ("candidate_id");