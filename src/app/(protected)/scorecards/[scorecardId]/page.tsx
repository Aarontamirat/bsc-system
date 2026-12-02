import { notFound, redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";

import { getScorecardActorOrRedirect } from "@/lib/scorecard-actor";
import { getScorecardStructure } from "@/lib/services/scorecard-structure.service";
import { getReviewHistory } from "@/lib/services/review.service";
import { ScorecardServiceError } from "@/lib/services/scorecard.service";
import {
  canEditDepartment,
  canEditScorecardStructure,
  resolveDepartmentScope,
} from "@/lib/department-scope";

import { ScorecardEditor } from "@/components/scorecards/scorecard-editor";
import { ReviewPanel } from "@/components/scorecards/review-panel";

interface ScorecardPageProps {
  params: Promise<{
    scorecardId: string;
  }>;
}

function decimalToNumber(value: unknown): number {
  return Number(value);
}

function exactActivityValue(activity: { annualTarget?: unknown; baseline?: unknown; annualTargetExact?: string; baselineExact?: string }, field: "annualTarget" | "baseline"): string {
  return activity[`${field}Exact`] ?? String(activity[field]);
}

export default async function ScorecardPage({ params }: ScorecardPageProps) {
  const { scorecardId } = await params;
  const actor = await getScorecardActorOrRedirect();

  const structure = await getScorecardStructure(actor, scorecardId).catch(
    (error: unknown) => {
      if (
        error instanceof ScorecardServiceError &&
        error.code === "NOT_FOUND"
      ) {
        notFound();
      }

      if (
        error instanceof ScorecardServiceError &&
        error.code === "FORBIDDEN"
      ) {
        redirect("/scorecards");
      }

      throw error;
    },
  );

  if (!structure) {
    notFound();
  }

  const scope = await resolveDepartmentScope(actor);
  const departments = await prisma.department.findMany({
    where: {
      isActive: true,
      id: { in: scope.viewableDepartmentIds },
    },
    select: {
      id: true,
      name: true,
    },
    orderBy: {
      name: "asc",
    },
  });

  // The editor's edit controls mirror the server rule exactly: an
  // administrator of the owning department (or a company-wide administrator)
  // gets the edit controls while the structure is not under review, and
  // everyone else gets a read-only page.
  const canEditStructureBase = canEditScorecardStructure(scope, {
    departmentId: structure.departmentId,
    validatedAt: structure.validatedAt,
  });
  const structureEditable =
    canEditStructureBase &&
    (structure.status === "DRAFT" || structure.status === "REJECTED");
  const plansEditable =
    canEditDepartment(scope, structure.departmentId) &&
    (structure.planStatus === "DRAFT" || structure.planStatus === "REJECTED");

  const [planCount, reviewHistory, submitterUsers, reviewerDepartments] =
    await Promise.all([
      prisma.monthlyPlan.count({ where: { scorecardId: structure.id, plannedValue: { gt: 0 } } }),
      getReviewHistory(actor, structure.id),
      prisma.user.findMany({
        where: {
          id: {
            in: [
              structure.submittedByUserId,
              structure.planSubmittedByUserId,
            ].filter((id): id is string => Boolean(id)),
          },
        },
        select: { id: true, username: true },
      }),
      prisma.department.findMany({
        where: {
          id: {
            in: [
              structure.reviewerDepartmentId,
              structure.planReviewerDepartmentId,
            ].filter((id): id is string => Boolean(id)),
          },
        },
        select: { id: true, name: true },
      }),
    ]);

  const submitterNames = new Map(
    submitterUsers.map((user) => [user.id, user.username]),
  );
  const reviewerDepartmentNames = new Map(
    reviewerDepartments.map((department) => [department.id, department.name]),
  );

  function canReview(
    submittedByUserId: string | null,
  ): boolean {
    if (!scope.reviewableDepartmentIds.includes(structure!.departmentId)) return false;
    if (scope.isGlobalAdministrator) {
      return true;
    }

    if (submittedByUserId === actor.userId) {
      return false;
    }

    return true;
  }

  const structureSubmitBlockedReason = structureEditable
    ? structure.perspectives.length === 0
      ? "Add at least one perspective before submitting."
      : structure.validatedAt === null
        ? "Validate the weights before submitting."
        : null
    : null;

  const plansSubmitBlockedReason = plansEditable
    ? structure.status !== "APPROVED"
      ? "The scorecard structure must be approved before its plans can be submitted."
      : planCount === 0
        ? "Enter at least one monthly plan before submitting."
        : null
    : null;

  const editorData = {
    id: structure.id,
    departmentId: structure.departmentId,
    year: structure.year,
    departmentName: structure.department.name,

    perspectives: structure.perspectives.map((perspective) => ({
      id: perspective.id,
      scorecardId: perspective.scorecardId,
      name: perspective.name,
      weight: decimalToNumber(perspective.weight),

      objectives: perspective.objectives.map((objective) => ({
        id: objective.id,
        perspectiveId: objective.perspectiveId,
        name: objective.name,
        weight: decimalToNumber(objective.weight),

        activities: objective.activities.map((activity) => ({
          id: activity.id,
          objectiveId: activity.objectiveId,
          name: activity.name,
          weight: decimalToNumber(activity.weight),
          unitOfMeasure: activity.unitOfMeasure,
          direction: activity.direction,
          targetMetricMode: activity.targetMetricMode,
          annualTarget: decimalToNumber(activity.annualTarget),
          baseline: decimalToNumber(activity.baseline),
          annualTargetExact: exactActivityValue(activity, "annualTarget"),
          baselineExact: exactActivityValue(activity, "baseline"),
          remark: activity.remark,
          sortOrder: activity.sortOrder,
          responsibleUnitLabels: activity.responsibleUnitLabels,
          responsibleDepartmentIds: activity.responsibleUnits.map(
            (unit) => unit.departmentId,
          ),
          responsibleUnits: [
            ...activity.responsibleUnits.map((unit) => ({ id: unit.department.id, name: unit.department.name })),
            ...activity.responsibleUnitLabels.map((name) => ({ id: `label:${name}`, name })),
          ],
        })),
      })),
    })),
  };

  return (
    <div className="space-y-4">
      <ReviewPanel
        scorecardId={structure.id}
        canReopen={scope.isGlobalAdministrator && canEditDepartment(scope, structure.departmentId)}
        history={reviewHistory}
        structure={{
          status: structure.status,
          comment: structure.reviewComment,
          submittedAt: structure.submittedAt?.toISOString() ?? null,
          submittedBy: structure.submittedByUserId
            ? (submitterNames.get(structure.submittedByUserId) ?? null)
            : null,
          reviewerDepartmentName: structure.reviewerDepartmentId
            ? (reviewerDepartmentNames.get(structure.reviewerDepartmentId) ??
              null)
            : null,
          reviewedAt: structure.reviewedAt?.toISOString() ?? null,
          canSubmit: structureEditable && structureSubmitBlockedReason === null,
          canReview: canReview(
            structure.submittedByUserId,
          ),
          submitBlockedReason: structureSubmitBlockedReason,
        }}
        plans={{
          status: structure.planStatus,
          comment: structure.planReviewComment,
          submittedAt: structure.planSubmittedAt?.toISOString() ?? null,
          submittedBy: structure.planSubmittedByUserId
            ? (submitterNames.get(structure.planSubmittedByUserId) ?? null)
            : null,
          reviewerDepartmentName: structure.planReviewerDepartmentId
            ? (reviewerDepartmentNames.get(
                structure.planReviewerDepartmentId,
              ) ?? null)
            : null,
          reviewedAt: structure.planReviewedAt?.toISOString() ?? null,
          canSubmit: plansEditable && plansSubmitBlockedReason === null,
          canReview: canReview(
            structure.planSubmittedByUserId,
          ),
          submitBlockedReason: plansSubmitBlockedReason,
        }}
      />

      <ScorecardEditor
        data={editorData}
        departments={departments}
        canEdit={structureEditable}
        canDelete={scope.deletableDepartmentIds.includes(structure.departmentId)}
        structureValidated={structure.validatedAt !== null}
      />
    </div>
  );
}
