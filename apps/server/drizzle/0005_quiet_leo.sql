CREATE TABLE "alliances" (
	"world_id" uuid NOT NULL,
	"city_id" uuid NOT NULL,
	"other_city_id" uuid NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "alliances_city_id_other_city_id_pk" PRIMARY KEY("city_id","other_city_id")
);
--> statement-breakpoint
ALTER TABLE "cities" ADD COLUMN "site" integer;--> statement-breakpoint
-- Existing cities take the regional map sites in the order they were founded (as positions were computed in M4).
UPDATE "cities" SET "site" = ordered."rank" FROM (SELECT "id", row_number() OVER (PARTITION BY "world_id" ORDER BY "created_at", "id") - 1 AS "rank" FROM "cities") AS ordered WHERE ordered."id" = "cities"."id";--> statement-breakpoint
ALTER TABLE "cities" ALTER COLUMN "site" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "cities" ADD COLUMN "founded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "houses" ADD COLUMN "produced" real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "houses" ADD COLUMN "battle" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "worlds" ADD COLUMN "status" text DEFAULT 'running' NOT NULL;--> statement-breakpoint
ALTER TABLE "worlds" ADD COLUMN "results" jsonb;--> statement-breakpoint
ALTER TABLE "alliances" ADD CONSTRAINT "alliances_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alliances" ADD CONSTRAINT "alliances_city_id_cities_id_fk" FOREIGN KEY ("city_id") REFERENCES "public"."cities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alliances" ADD CONSTRAINT "alliances_other_city_id_cities_id_fk" FOREIGN KEY ("other_city_id") REFERENCES "public"."cities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cities" ADD CONSTRAINT "cities_world_site_unique" UNIQUE("world_id","site");