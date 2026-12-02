ALTER TABLE "activities" ADD COLUMN "responsibleUnitLabels" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
