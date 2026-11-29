ALTER TABLE "cities" ALTER COLUMN "walls_level" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "cities" ALTER COLUMN "gate_levels" SET DEFAULT '{"north":0,"east":0,"south":0,"west":0}'::jsonb;