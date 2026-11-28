CREATE TABLE "npc_houses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"world_id" uuid NOT NULL,
	"city_id" uuid NOT NULL,
	"name" text NOT NULL,
	"district" integer NOT NULL,
	"taken_by_house_id" uuid,
	"taken_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "share_holdings" (
	"world_id" uuid NOT NULL,
	"npc_house_id" uuid NOT NULL,
	"house_id" uuid NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "share_holdings_npc_house_id_house_id_pk" PRIMARY KEY("npc_house_id","house_id")
);
--> statement-breakpoint
CREATE TABLE "share_offers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"world_id" uuid NOT NULL,
	"city_id" uuid NOT NULL,
	"npc_house_id" uuid NOT NULL,
	"seller_house_id" uuid NOT NULL,
	"count" integer NOT NULL,
	"price" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "share_trades" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"world_id" uuid NOT NULL,
	"city_id" uuid NOT NULL,
	"npc_house_id" uuid NOT NULL,
	"buyer_house_id" uuid,
	"seller_house_id" uuid,
	"count" integer NOT NULL,
	"silver" integer NOT NULL,
	"fee" integer NOT NULL,
	"at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "buildings" ADD COLUMN "npc_house_id" uuid;--> statement-breakpoint
ALTER TABLE "cities" ADD COLUMN "lord_house_id" uuid;--> statement-breakpoint
ALTER TABLE "cities" ADD COLUMN "lord_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "houses" ADD COLUMN "lord_cooldown_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "plots" ADD COLUMN "npc_house_id" uuid;--> statement-breakpoint
ALTER TABLE "npc_houses" ADD CONSTRAINT "npc_houses_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "npc_houses" ADD CONSTRAINT "npc_houses_city_id_cities_id_fk" FOREIGN KEY ("city_id") REFERENCES "public"."cities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "npc_houses" ADD CONSTRAINT "npc_houses_taken_by_house_id_houses_id_fk" FOREIGN KEY ("taken_by_house_id") REFERENCES "public"."houses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "share_holdings" ADD CONSTRAINT "share_holdings_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "share_holdings" ADD CONSTRAINT "share_holdings_npc_house_id_npc_houses_id_fk" FOREIGN KEY ("npc_house_id") REFERENCES "public"."npc_houses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "share_holdings" ADD CONSTRAINT "share_holdings_house_id_houses_id_fk" FOREIGN KEY ("house_id") REFERENCES "public"."houses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "share_offers" ADD CONSTRAINT "share_offers_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "share_offers" ADD CONSTRAINT "share_offers_city_id_cities_id_fk" FOREIGN KEY ("city_id") REFERENCES "public"."cities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "share_offers" ADD CONSTRAINT "share_offers_npc_house_id_npc_houses_id_fk" FOREIGN KEY ("npc_house_id") REFERENCES "public"."npc_houses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "share_offers" ADD CONSTRAINT "share_offers_seller_house_id_houses_id_fk" FOREIGN KEY ("seller_house_id") REFERENCES "public"."houses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "share_trades" ADD CONSTRAINT "share_trades_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "share_trades" ADD CONSTRAINT "share_trades_city_id_cities_id_fk" FOREIGN KEY ("city_id") REFERENCES "public"."cities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "share_trades" ADD CONSTRAINT "share_trades_npc_house_id_npc_houses_id_fk" FOREIGN KEY ("npc_house_id") REFERENCES "public"."npc_houses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "share_trades" ADD CONSTRAINT "share_trades_buyer_house_id_houses_id_fk" FOREIGN KEY ("buyer_house_id") REFERENCES "public"."houses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "share_trades" ADD CONSTRAINT "share_trades_seller_house_id_houses_id_fk" FOREIGN KEY ("seller_house_id") REFERENCES "public"."houses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "npc_houses_city_idx" ON "npc_houses" USING btree ("city_id");--> statement-breakpoint
CREATE INDEX "share_offers_city_idx" ON "share_offers" USING btree ("city_id");--> statement-breakpoint
CREATE INDEX "share_trades_buyer_idx" ON "share_trades" USING btree ("buyer_house_id","npc_house_id","at");--> statement-breakpoint
ALTER TABLE "buildings" ADD CONSTRAINT "buildings_npc_house_id_npc_houses_id_fk" FOREIGN KEY ("npc_house_id") REFERENCES "public"."npc_houses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cities" ADD CONSTRAINT "cities_lord_house_id_houses_id_fk" FOREIGN KEY ("lord_house_id") REFERENCES "public"."houses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plots" ADD CONSTRAINT "plots_npc_house_id_npc_houses_id_fk" FOREIGN KEY ("npc_house_id") REFERENCES "public"."npc_houses"("id") ON DELETE set null ON UPDATE no action;