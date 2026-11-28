CREATE TABLE "campaign_contributions" (
	"world_id" uuid NOT NULL,
	"campaign_id" uuid NOT NULL,
	"house_id" uuid NOT NULL,
	"men" integer NOT NULL,
	"survivors" integer,
	CONSTRAINT "campaign_contributions_campaign_id_house_id_pk" PRIMARY KEY("campaign_id","house_id")
);
--> statement-breakpoint
CREATE TABLE "campaigns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"world_id" uuid NOT NULL,
	"city_id" uuid NOT NULL,
	"target_city_id" uuid NOT NULL,
	"gate" text NOT NULL,
	"status" text NOT NULL,
	"seed" integer NOT NULL,
	"departs_at" timestamp with time zone NOT NULL,
	"arrives_at" timestamp with time zone,
	"assault_at" timestamp with time zone,
	"returns_at" timestamp with time zone,
	"outcome" text,
	"log" jsonb,
	"result" jsonb,
	"loot" jsonb,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cities" ADD COLUMN "overlord_city_id" uuid;--> statement-breakpoint
ALTER TABLE "cities" ADD COLUMN "vassal_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "houses" ADD COLUMN "retinue_away" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "houses" ADD COLUMN "defense_post" text DEFAULT 'wall' NOT NULL;--> statement-breakpoint
ALTER TABLE "houses" ADD COLUMN "sortie" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "campaign_contributions" ADD CONSTRAINT "campaign_contributions_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_contributions" ADD CONSTRAINT "campaign_contributions_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_contributions" ADD CONSTRAINT "campaign_contributions_house_id_houses_id_fk" FOREIGN KEY ("house_id") REFERENCES "public"."houses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_city_id_cities_id_fk" FOREIGN KEY ("city_id") REFERENCES "public"."cities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_target_city_id_cities_id_fk" FOREIGN KEY ("target_city_id") REFERENCES "public"."cities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "campaigns_city_status_idx" ON "campaigns" USING btree ("city_id","status");--> statement-breakpoint
CREATE INDEX "campaigns_target_status_idx" ON "campaigns" USING btree ("target_city_id","status");--> statement-breakpoint
ALTER TABLE "cities" ADD CONSTRAINT "cities_overlord_city_id_cities_id_fk" FOREIGN KEY ("overlord_city_id") REFERENCES "public"."cities"("id") ON DELETE set null ON UPDATE no action;