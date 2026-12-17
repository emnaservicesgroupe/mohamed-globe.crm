CREATE TABLE "candidate_iforms" (
	"candidate_id" uuid PRIMARY KEY NOT NULL,
	"previous_stays" text,
	"albania_entries" integer,
	"had_visas" boolean,
	"visa_refused" boolean,
	"refusal_note" text,
	"visas" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"children_in_care" boolean,
	"underage_children" integer,
	"kids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"spouse_first_name" text,
	"spouse_last_name" text,
	"spouse_birth_date" date,
	"spouse_birth_place" text,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "candidate_iforms" ADD CONSTRAINT "candidate_iforms_candidate_id_candidates_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."candidates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "candidate_iforms" ADD CONSTRAINT "candidate_iforms_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;