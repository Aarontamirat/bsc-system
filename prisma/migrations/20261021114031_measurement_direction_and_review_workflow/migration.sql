-- CreateEnum
CREATE TYPE "MeasurementDirection" AS ENUM ('HIGHER_IS_BETTER', 'LOWER_IS_BETTER');

-- CreateEnum
CREATE TYPE "ReviewStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ReviewKind" AS ENUM ('STRUCTURE', 'PLANS');

-- CreateEnum
CREATE TYPE "NotificationKind" AS ENUM ('STRUCTURE_REVIEW_REQUESTED', 'STRUCTURE_APPROVED', 'STRUCTURE_REJECTED', 'PLANS_REVIEW_REQUESTED', 'PLANS_APPROVED', 'PLANS_REJECTED');

-- AlterTable
ALTER TABLE "activities" ADD COLUMN     "direction" "MeasurementDirection" NOT NULL DEFAULT 'HIGHER_IS_BETTER';

-- AlterTable
ALTER TABLE "scorecards" ADD COLUMN     "planReviewComment" TEXT,
ADD COLUMN     "planReviewedAt" TIMESTAMP(3),
ADD COLUMN     "planReviewedByUserId" TEXT,
ADD COLUMN     "planReviewerDepartmentId" TEXT,
ADD COLUMN     "planStatus" "ReviewStatus" NOT NULL DEFAULT 'DRAFT',
ADD COLUMN     "planSubmittedAt" TIMESTAMP(3),
ADD COLUMN     "planSubmittedByUserId" TEXT,
ADD COLUMN     "reviewComment" TEXT,
ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "reviewedByUserId" TEXT,
ADD COLUMN     "reviewerDepartmentId" TEXT,
ADD COLUMN     "status" "ReviewStatus" NOT NULL DEFAULT 'DRAFT',
ADD COLUMN     "submittedAt" TIMESTAMP(3),
ADD COLUMN     "submittedByUserId" TEXT;

-- CreateTable
CREATE TABLE "review_events" (
    "id" TEXT NOT NULL,
    "scorecardId" TEXT NOT NULL,
    "kind" "ReviewKind" NOT NULL,
    "fromStatus" "ReviewStatus" NOT NULL,
    "toStatus" "ReviewStatus" NOT NULL,
    "comment" TEXT,
    "actorId" TEXT,
    "actorName" VARCHAR(80),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "review_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "NotificationKind" NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body" TEXT NOT NULL,
    "link" VARCHAR(500),
    "dedupeKey" TEXT,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "actorId" TEXT,
    "actorName" VARCHAR(80),
    "action" VARCHAR(100) NOT NULL,
    "entityType" VARCHAR(50) NOT NULL,
    "entityId" VARCHAR(100) NOT NULL,
    "details" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "review_events_scorecard_created_idx" ON "review_events"("scorecardId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_dedupe_key" ON "notifications"("dedupeKey");

-- CreateIndex
CREATE INDEX "notifications_user_read_idx" ON "notifications"("userId", "readAt");

-- CreateIndex
CREATE INDEX "notifications_user_created_idx" ON "notifications"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_entity_created_idx" ON "audit_logs"("entityType", "entityId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_actor_created_idx" ON "audit_logs"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX "scorecards_status_idx" ON "scorecards"("status");

-- CreateIndex
CREATE INDEX "scorecards_plan_status_idx" ON "scorecards"("planStatus");

-- AddForeignKey
ALTER TABLE "scorecards" ADD CONSTRAINT "scorecards_submittedByUserId_fkey" FOREIGN KEY ("submittedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scorecards" ADD CONSTRAINT "scorecards_reviewedByUserId_fkey" FOREIGN KEY ("reviewedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scorecards" ADD CONSTRAINT "scorecards_planSubmittedByUserId_fkey" FOREIGN KEY ("planSubmittedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scorecards" ADD CONSTRAINT "scorecards_planReviewedByUserId_fkey" FOREIGN KEY ("planReviewedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_events" ADD CONSTRAINT "review_events_scorecardId_fkey" FOREIGN KEY ("scorecardId") REFERENCES "scorecards"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_events" ADD CONSTRAINT "review_events_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
