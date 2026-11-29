CREATE TABLE "grudges" (
	"world_id" uuid NOT NULL,
	"house_id" uuid NOT NULL,
	"city_id" uuid NOT NULL,
	"since" timestamp with time zone NOT NULL,
	"avenged_at" timestamp with time zone,
	CONSTRAINT "grudges_house_id_city_id_pk" PRIMARY KEY("house_id","city_id")
);
--> statement-breakpoint
CREATE TABLE "loans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"world_id" uuid NOT NULL,
	"city_id" uuid NOT NULL,
	"borrower_house_id" uuid NOT NULL,
	"lender_house_id" uuid,
	"amount" integer NOT NULL,
	"repay" integer NOT NULL,
	"term_days" integer NOT NULL,
	"plot_ids" jsonb NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"funded_at" timestamp with time zone,
	"due_at" timestamp with time zone,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "cities" ADD COLUMN "camp_of_city_id" uuid;--> statement-breakpoint
ALTER TABLE "grudges" ADD CONSTRAINT "grudges_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grudges" ADD CONSTRAINT "grudges_house_id_houses_id_fk" FOREIGN KEY ("house_id") REFERENCES "public"."houses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grudges" ADD CONSTRAINT "grudges_city_id_cities_id_fk" FOREIGN KEY ("city_id") REFERENCES "public"."cities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loans" ADD CONSTRAINT "loans_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loans" ADD CONSTRAINT "loans_city_id_cities_id_fk" FOREIGN KEY ("city_id") REFERENCES "public"."cities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loans" ADD CONSTRAINT "loans_borrower_house_id_houses_id_fk" FOREIGN KEY ("borrower_house_id") REFERENCES "public"."houses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loans" ADD CONSTRAINT "loans_lender_house_id_houses_id_fk" FOREIGN KEY ("lender_house_id") REFERENCES "public"."houses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "grudges_city_idx" ON "grudges" USING btree ("city_id");--> statement-breakpoint
CREATE INDEX "loans_city_status_idx" ON "loans" USING btree ("city_id","status");--> statement-breakpoint
CREATE INDEX "loans_borrower_idx" ON "loans" USING btree ("borrower_house_id","status");--> statement-breakpoint
CREATE INDEX "loans_lender_idx" ON "loans" USING btree ("lender_house_id","status");--> statement-breakpoint
ALTER TABLE "cities" ADD CONSTRAINT "cities_camp_of_city_id_cities_id_fk" FOREIGN KEY ("camp_of_city_id") REFERENCES "public"."cities"("id") ON DELETE set null ON UPDATE no action;