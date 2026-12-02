import "server-only";

import { lockScorecard } from "./scorecard-write";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import {
  FISCAL_MONTHS,
  getFiscalPeriod,
  toDecimal,
  type FiscalMonthIndex,
} from "@/lib/bsc-calculations";
import { ALL_FISCAL_MONTH_INDEXES } from "@/lib/reporting";
import type {
  MonthlyActivityDto,
  MonthlyValueInput,
  MonthlyWorkspaceDto,
  ScorecardOptionDto,
} from "@/lib/monthly-data-types";
import {
  ScorecardServiceError,
  type ScorecardActor,
} from "@/lib/services/scorecard-errors";
import {
  assertCanEditDepartment,
  canEditDepartment,
  resolveDepartmentScope,
  type DepartmentScope,
} from "@/lib/department-scope";
import {
  evaluateScorecard,
  loadScorecardsForEvaluation,
  type LoadedScorecard,
} from "@/lib/services/scorecard-evaluation";
import { recordAudit } from "@/lib/services/review.service";
import { initialMonthlyPlan } from "@/lib/monthly-plan-initialization";
import { storedBscValue } from "@/lib/bsc-input";

function formatFiscalYear(year: number): string {
  return `FY${year}/${year + 1}`;
}

function assertMonthlyValue(input: MonthlyValueInput): void {
  if (!input.activityId) {
    throw new ScorecardServiceError(
      "Activity ID is required.",
      "VALIDATION_ERROR",
    );
  }

  if (
    !Number.isInteger(input.monthIndex) ||
    input.monthIndex < 0 ||
    input.monthIndex > 11
  ) {
    throw new ScorecardServiceError(
      "Fiscal month index must be an integer from 0 to 11.",
      "VALIDATION_ERROR",
    );
  }

  try {
    storedBscValue(input.value, "Monthly value");
  } catch (error) {
    throw new ScorecardServiceError(
      error instanceof Error ? error.message : "Enter a valid monthly value.",
      "VALIDATION_ERROR",
    );
  }
}

/**
 * Scorecards the actor may view through an explicit department grant.
 */
async function findScorecardForWorkspace(
  scope: DepartmentScope,
  scorecardId: string,
  client: Prisma.TransactionClient = prisma,
): Promise<LoadedScorecard> {
  const scorecards = await loadScorecardsForEvaluation({
    id: scorecardId,
    departmentId: { in: scope.viewableDepartmentIds },
  }, undefined, client);

  const scorecard = scorecards[0];

  if (!scorecard) {
    throw new ScorecardServiceError("Scorecard not found.", "NOT_FOUND");
  }

  return scorecard;
}

function toScorecardOption(
  scorecard: Pick<
    LoadedScorecard,
    "id" | "departmentId" | "year" | "validatedAt" | "department"
  >,
  scope: DepartmentScope,
): ScorecardOptionDto {
  const ownership: ScorecardOptionDto["ownership"] = scope.isGlobalAdministrator
    ? "GLOBAL"
    : scorecard.departmentId === scope.homeDepartmentId
      ? "OWN"
      : "DESCENDANT";

  return {
    id: scorecard.id,
    departmentId: scorecard.departmentId,
    departmentName: scorecard.department.name,
    year: scorecard.year,
    label: `${scorecard.department.name} - ${formatFiscalYear(scorecard.year)}`,
    validated: scorecard.validatedAt !== null,
    ownership,
  };
}

function mapWorkspaceScorecard(
  scorecard: LoadedScorecard,
): MonthlyWorkspaceDto["perspectives"] {
  const evaluated = evaluateScorecard(scorecard, ALL_FISCAL_MONTH_INDEXES);

  return evaluated.perspectives.map((perspective) => ({
    id: perspective.id,
    name: perspective.name,
    weight: perspective.weight,
    objectives: perspective.objectives.map((objective) => ({
      id: objective.id,
      name: objective.name,
      weight: objective.weight,
      activities: objective.activities.map<MonthlyActivityDto>((activity) => ({
        id: activity.id,
        name: activity.name,
        weight: activity.weight,
        unitOfMeasure: activity.unitOfMeasure,
        direction: activity.direction,
        targetMetricMode: activity.targetMetricMode,
        actualComplete: activity.actualComplete,
        planEntered: activity.planEntered,
        annualTarget: activity.annualTarget,
        baseline: activity.baseline,
        remark: activity.remark,
        responsibleUnits: activity.responsibleUnits,
        plans: activity.plans,
        actuals: activity.actuals,
        plansExact: activity.plansExact,
        actualsExact: activity.actualsExact,
        annualTargetExact: activity.annualTargetExact,
        baselineExact: activity.baselineExact,
        annualPlanExact: activity.annualPlanExact,
        annualActualExact: activity.annualActualExact,
        actualEntered: activity.actualEntered,
        annualPlan: activity.annualPlan,
        annualActual: activity.annualActual,
        achievementPercent: activity.achievementPercent,
        weightedScore: activity.weightedScore,
        status: activity.status,
      })),
    })),
  }));
}

export async function getMonthlyWorkspace(
  actor: ScorecardActor,
  scorecardId?: string,
): Promise<MonthlyWorkspaceDto> {
  const scope = await resolveDepartmentScope(actor);

  const scorecards = await prisma.scorecard.findMany({
    where: { departmentId: { in: scope.viewableDepartmentIds } },
    include: {
      department: {
        select: {
          id: true,
          name: true,
          parentId: true,
          isActive: true,
        },
      },
    },
    orderBy: [
      {
        year: "desc",
      },
      {
        department: {
          name: "asc",
        },
      },
    ],
  });

  const selectedId = scorecardId ?? scorecards[0]?.id;
  const selectedScorecard = selectedId
    ? await findScorecardForWorkspace(scope, selectedId)
    : null;

  const canEditSelected = selectedScorecard
    ? canEditDepartment(scope, selectedScorecard.departmentId)
    : false;

  // Department members may manage draft plans; submitted/approved plans lock.
  const plansLocked =
    selectedScorecard !== null &&
    (selectedScorecard.planStatus === "SUBMITTED" ||
      selectedScorecard.planStatus === "APPROVED");

  const canEditPlans =
    canEditSelected && !plansLocked;
  const canEditActuals = canEditSelected;
  const canOverrideActuals = canEditSelected && scope.isGlobalAdministrator;

  let readOnlyReason: string | null = null;

  if (selectedScorecard && !canEditSelected) {
    readOnlyReason =
      "You have view access to this scorecard. An administrator can grant edit rights in department access settings.";
  }

  let planLockReason: string | null = null;

  if (selectedScorecard) {
    if (selectedScorecard.planStatus === "SUBMITTED") {
      planLockReason =
        "These monthly plans are awaiting review and are locked.";
    } else if (selectedScorecard.planStatus === "APPROVED") {
      planLockReason =
        "These monthly plans have been approved and are locked. A company-wide administrator must reopen them.";
    } else if (
      selectedScorecard.status !== "APPROVED" &&
      canEditPlans
    ) {
      planLockReason =
        "You can save plans as a draft, but the scorecard structure must be approved before they can be submitted for review.";
    }
  }

  const canSubmitPlans =
    selectedScorecard !== null &&
    canEditSelected &&
    selectedScorecard.status === "APPROVED" &&
    (selectedScorecard.planStatus === "DRAFT" ||
      selectedScorecard.planStatus === "REJECTED") &&
    selectedScorecard.perspectives.some((perspective) =>
      perspective.objectives.some((objective) =>
        objective.activities.some((activity) =>
          activity.monthlyPlans.some((plan) => Number(plan.plannedValue) > 0),
        ),
      ),
    );

  return {
    months: FISCAL_MONTHS.map((month) => ({
      index: month.index,
      calendarMonth: month.calendarMonth,
      shortName: month.shortName,
      longName: month.longName,
    })),
    scorecards: scorecards.map((scorecard) =>
      toScorecardOption(scorecard, scope),
    ),
    selectedScorecard: selectedScorecard
      ? toScorecardOption(selectedScorecard, scope)
      : null,
    canEditPlans,
    canEditActuals,
    canOverrideActuals,
    structureStatus: selectedScorecard?.status ?? "DRAFT",
    planStatus: selectedScorecard?.planStatus ?? "DRAFT",
    planReviewComment: selectedScorecard?.planReviewComment ?? null,
    canSubmitPlans,
    planLockReason,
    readOnlyReason,
    perspectives: selectedScorecard
      ? mapWorkspaceScorecard(selectedScorecard)
      : [],
  };
}

async function getWritableScorecard(
  actor: ScorecardActor,
  scorecardId: string,
  client: Prisma.TransactionClient = prisma,
): Promise<{ scorecard: LoadedScorecard; scope: DepartmentScope }> {
  const scope = await resolveDepartmentScope(actor);
  const scorecard = await findScorecardForWorkspace(scope, scorecardId, client);

  assertCanEditDepartment(scope, scorecard.departmentId);

  return { scorecard, scope };
}

/**
 * Monthly plans obey the same review lock as the structure: a submission that
 * is awaiting review or approved is frozen until the workflow reopens it.
 * Actuals are deliberately *not* covered — reporting performance does not stop
 * because a plan is with a reviewer.
 */
function assertPlansEditable(scorecard: LoadedScorecard): void {
  if (scorecard.planStatus === "SUBMITTED") {
    throw new ScorecardServiceError(
      "These monthly plans are awaiting review and cannot be changed.",
      "CONFLICT",
    );
  }

  if (scorecard.planStatus === "APPROVED") {
    throw new ScorecardServiceError(
      "These monthly plans have been approved and are locked. A company-wide administrator must reopen them before they can change.",
      "CONFLICT",
    );
  }
}

/**
 * Initialize missing draft plans for users and administrators of the owner.
 */
export async function initializeMonthlyPlans(
  actor: ScorecardActor,
  scorecardId: string,
): Promise<{ created: number }> {
  return prisma.$transaction(async (tx) => {
    await lockScorecard(tx, scorecardId);
    const { scorecard } = await getWritableScorecard(actor, scorecardId, tx);
    assertPlansEditable(scorecard);

    const activities = scorecard.perspectives.flatMap((perspective) =>
      perspective.objectives.flatMap((objective) => objective.activities),
    );
    const records = activities.flatMap((activity) =>
      FISCAL_MONTHS.map((month) => ({
        scorecardId: scorecard.id,
        activityId: activity.id,
        year: scorecard.year,
        monthIndex: month.index,
        plannedValue: initialMonthlyPlan(
          activity.unitOfMeasure,
          activity.annualTarget,
          activity.targetMetricMode,
          month.index,
        ),
        createdByUserId: actor.userId,
        updatedByUserId: actor.userId,
      })),
    );

    if (!records.length) return { created: 0 };
    const created = await tx.monthlyPlan.createMany({
      data: records,
      skipDuplicates: true,
    });
    return { created: created.count };
  }, { timeout: 30000 });
}

function activityIdsForScorecard(scorecard: LoadedScorecard): Set<string> {
  return new Set(scorecard.perspectives.flatMap((perspective) =>
    perspective.objectives.flatMap((objective) =>
      objective.activities.map((activity) => activity.id),
    ),
  ));
}

function assertMonthlyBatch(values: MonthlyValueInput[]): void {
  const uniquePairs = new Set(values.map((value) =>
    `${value.activityId}:${value.monthIndex}`,
  ));
  if (uniquePairs.size !== values.length) {
    throw new ScorecardServiceError(
      "A batch cannot contain duplicate activity/month pairs.",
      "VALIDATION_ERROR",
    );
  }
  values.forEach(assertMonthlyValue);
}

function assertActivitiesBelongToScorecard(
  values: MonthlyValueInput[],
  activityIds: Set<string>,
): void {
  for (const value of values) {
    if (!activityIds.has(value.activityId)) {
      throw new ScorecardServiceError(
        "One or more activities do not belong to this scorecard.",
        "FORBIDDEN",
      );
    }
  }
}

export async function saveMonthlyPlans(
  actor: ScorecardActor,
  scorecardId: string,
  values: MonthlyValueInput[],
): Promise<{ saved: number }> {
  assertMonthlyBatch(values);

  return prisma.$transaction(async (tx) => {
    // Serialize with structure changes, submissions and identity changes.
    await lockScorecard(tx, scorecardId);
    const { scorecard } = await getWritableScorecard(actor, scorecardId, tx);
    assertPlansEditable(scorecard);
    assertActivitiesBelongToScorecard(values, activityIdsForScorecard(scorecard));

    for (const value of values) {
      await tx.monthlyPlan.upsert({
        where: {
          scorecardId_activityId_year_monthIndex: {
            scorecardId: scorecard.id,
            activityId: value.activityId,
            year: scorecard.year,
            monthIndex: value.monthIndex,
          },
        },
        create: {
          scorecardId: scorecard.id,
          activityId: value.activityId,
          year: scorecard.year,
          monthIndex: value.monthIndex,
          plannedValue: value.value,
          createdByUserId: actor.userId,
          updatedByUserId: actor.userId,
        },
        update: {
          plannedValue: value.value,
          updatedByUserId: actor.userId,
        },
      });
    }
    return { saved: values.length };
  }, { timeout: 30000 });
}

export type SaveActualsResult = {
  saved: number;
  /** Activity/month pairs a global administrator explicitly corrected. */
  corrected: number;
  /** Pairs deliberately left untouched because a value was already recorded. */
  skipped: Array<{ activityId: string; monthIndex: number }>;
};

export type SaveActualsOptions = {
  /**
   * How an actual that is already recorded is treated.
   *
   *  - `REJECT` (default for all accounts): refuse the whole save and name the
   *    locked fields.
   *  - `CORRECT` (explicit global administrator correction): replace it, with an audit
   *    entry naming the previous and new values.
   *  - `SKIP` (used by the importer): leave it untouched and report it, even
   *    for an administrator. An import never silently replaces recorded data.
   */
  onExisting?: "REJECT" | "CORRECT" | "SKIP";
};

/**
 * One-time entry for users and department administrators. A recorded zero also
 * locks the field. Only a global administrator may explicitly correct a value.
 * Reads, inserts and correction audit entries share the scorecard write lock,
 * so concurrent saves cannot overwrite results or report stale previous values.
 */
export async function saveMonthlyActuals(
  actor: ScorecardActor,
  scorecardId: string,
  values: MonthlyValueInput[],
  options: SaveActualsOptions = {},
): Promise<SaveActualsResult> {
  assertMonthlyBatch(values);
  const mode = options.onExisting ?? "REJECT";

  return prisma.$transaction(async (tx) => {
    await lockScorecard(tx, scorecardId);
    const { scorecard, scope } = await getWritableScorecard(actor, scorecardId, tx);
    assertActivitiesBelongToScorecard(values, activityIdsForScorecard(scorecard));

    if (mode === "CORRECT" && !scope.isGlobalAdministrator) {
      throw new ScorecardServiceError(
        "You do not have permission to correct a recorded actual.",
        "FORBIDDEN",
      );
    }
    if (!values.length) return { saved: 0, corrected: 0, skipped: [] };

    const targets = values.map((value) => {
      const period = getFiscalPeriod(scorecard.year, value.monthIndex);
      return {
        value,
        year: period.calendarYear,
        month: period.calendarMonth,
        monthLabel: period.longName,
        key: `${value.activityId}:${period.calendarYear}:${period.calendarMonth}`,
      };
    });
    const existing = await tx.monthlyActual.findMany({
      where: {
        scorecardId: scorecard.id,
        OR: targets.map((target) => ({
          activityId: target.value.activityId,
          year: target.year,
          month: target.month,
        })),
      },
      select: { activityId: true, year: true, month: true, actualValue: true },
    });
    const existingValues = new Map(existing.map((record) => [
      `${record.activityId}:${record.year}:${record.month}`,
      record.actualValue.toString(),
    ]));
    const existingTargets = targets.filter((target) => existingValues.has(target.key));
    const newTargets = targets.filter((target) => !existingValues.has(target.key));

    if (existingTargets.length && mode === "REJECT") {
      const description = existingTargets.slice(0, 5)
        .map((target) => target.monthLabel).join(", ");
      const more = existingTargets.length > 5
        ? ` and ${existingTargets.length - 5} more` : "";
      throw new ScorecardServiceError(
        `Actuals are already recorded and locked for ${description}${more}. Each activity's monthly actual can only be entered once.`,
        "VALIDATION_ERROR",
      );
    }

    for (const target of newTargets) {
      await tx.monthlyActual.create({
        data: {
          scorecardId: scorecard.id,
          activityId: target.value.activityId,
          year: target.year,
          month: target.month,
          actualValue: target.value.value,
          createdByUserId: actor.userId,
          updatedByUserId: actor.userId,
        },
      });
    }

    let corrected = 0;
    if (mode === "CORRECT") {
      const actorName = (await tx.user.findUnique({
        where: { id: actor.userId },
        select: { username: true },
      }))?.username ?? null;
      for (const target of existingTargets) {
        const previousValue = existingValues.get(target.key)!;
        if (toDecimal(previousValue).eq(toDecimal(target.value.value))) continue;

        await tx.monthlyActual.update({
          where: {
            scorecardId_activityId_year_month: {
              scorecardId: scorecard.id,
              activityId: target.value.activityId,
              year: target.year,
              month: target.month,
            },
          },
          data: {
            actualValue: target.value.value,
            updatedByUserId: actor.userId,
          },
        });
        await recordAudit(tx, {
          actor,
          actorName,
          action: "ACTUAL_CORRECTED",
          entityType: "MonthlyActual",
          entityId: target.key,
          details: {
            scorecardId: scorecard.id,
            activityId: target.value.activityId,
            year: target.year,
            month: target.month,
            monthLabel: target.monthLabel,
            previousValue,
            newValue: toDecimal(target.value.value).toString(),
          },
        });
        corrected++;
      }
    }

    return {
      saved: newTargets.length + (mode === "CORRECT" ? existingTargets.length : 0),
      corrected,
      skipped: mode === "SKIP" ? existingTargets.map((target) => ({
        activityId: target.value.activityId,
        monthIndex: target.value.monthIndex,
      })) : [],
    };
  }, { timeout: 30000 });
}

/** Fiscal month indexes, exported for callers building their own period lists. */
export type { FiscalMonthIndex };
