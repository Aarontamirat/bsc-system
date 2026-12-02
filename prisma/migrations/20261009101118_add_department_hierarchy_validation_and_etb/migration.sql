-- AlterEnum
ALTER TYPE "UnitOfMeasure" ADD VALUE 'ETB';

-- AlterTable
ALTER TABLE "departments" ADD COLUMN     "parentId" TEXT;

-- AlterTable
ALTER TABLE "scorecards" ADD COLUMN     "validatedAt" TIMESTAMP(3),
ADD COLUMN     "validatedByUserId" TEXT;

-- CreateIndex
CREATE INDEX "departments_parent_id_idx" ON "departments"("parentId");

-- AddForeignKey
ALTER TABLE "departments" ADD CONSTRAINT "departments_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scorecards" ADD CONSTRAINT "scorecards_validatedByUserId_fkey" FOREIGN KEY ("validatedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
