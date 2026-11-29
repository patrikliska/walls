-- Cities and worlds that exist keep the classic layout (M9 moves plots, so it is for new worlds only); new rows get blocks.
ALTER TABLE "cities" ADD COLUMN "layout" text DEFAULT 'classic' NOT NULL;--> statement-breakpoint
ALTER TABLE "worlds" ADD COLUMN "layout" text DEFAULT 'classic' NOT NULL;--> statement-breakpoint
ALTER TABLE "cities" ALTER COLUMN "layout" SET DEFAULT 'blocks';--> statement-breakpoint
ALTER TABLE "worlds" ALTER COLUMN "layout" SET DEFAULT 'blocks';
