import "server-only";

import { prisma } from "@/lib/prisma";
import type {
  Prisma,
  ReviewStatus,
  UnitOfMeasure,
} from "@/generated/prisma/client";
import {
  FISCAL_MONTHS,
  aggregateActivityPeriod,
  calculateActivityPerformance,
  calculateScorecard,
  getPerformanceStatus,
  getFiscalYearFromCalendarDate,
  isValidCalendarMonth,
  isValidFiscalMonthIndex,
  toScoreNumber,
  type ActivityPerformanceInput,
  type FiscalMonthIndex,
  type PerformanceStatus,
} from "@/lib/bsc-calculations";
import type { MeasurementDirection } from "@/lib/measurement";
import type { TargetMetricMode } from "@/lib/target-metric";

/**
 * The single place that turns a stored scorecard — structure plus its monthly
 * plans and actuals — into evaluated, period-scoped figures.
 *
 * Activity views, the organization dashboard, consolidated reports and every
 * export read their numbers from here, so they cannot drift apart. Every
 * measured value ultimately comes from `@/lib/bsc-calculations`; this module
 * only decides *which* months feed it and shapes the result.
 */

export type EvaluatedActivity = {
  id: string;
  name: string;
  weight: number;
  unitOfMeasure: UnitOfMeasure;
  /** Whether a higher or a lower actual value is better. */
  direction: MeasurementDirection;
  targetMetricMode: TargetMetricMode;
  actualComplete: boolean;
  requiredActualMonthIndexes: FiscalMonthIndex[];
  missingActualMonthIndexes: FiscalMonthIndex[];
  annualTarget: number;
  baseline: number;
  remark: string | null;
  responsibleUnits: string[];
  /** Twelve entries, fiscal order (index 0 = July). */
  plans: number[];
  /** Twelve entries, fiscal order. Zero where nothing is stored. */
  actuals: number[];
  plansExact: string[];
  actualsExact: string[];
  annualTargetExact: string;
  baselineExact: string;
  annualPlanExact: string;
  annualActualExact: string;
  /**
   * Twelve flags: whether a plan is actually *stored* for that month, so the
   * report can tell an unplanned month from a month deliberately planned at
   * zero. Only months with a positive plan take part in scoring — see
   * `plannedScoringMonths`.
   */
  planEntered: boolean[];
  /**
   * Twelve flags: whether an actual is actually *stored* for that month. A
   * stored zero is an entry, so the value alone cannot answer this.
   */
  actualEntered: boolean[];
  annualPlan: number;
  annualActual: number;
  rawAchievementPercent: number | null;
  /** Reported achievement, capped at 100%. */
  achievementPercent: number | null;
  weightedScore: number;
  status: PerformanceStatus;
};

export type EvaluatedObjective = {
  id: string;
  name: string;
  weight: number;
  activities: EvaluatedActivity[];
  /**
   * Reported achievement of the objective, 0–100, as carried up by the
   * calculation engine. Null when no activity in it carries a plan, in which
   * case the objective contributes nothing rather than a zero.
   */
  achievementPercent: number | null;
  /** Weighted contribution of this objective, or null when unavailable. */
  score: number | null;
};

export type EvaluatedPerspective = {
  id: string;
  name: string;
  weight: number;
  objectives: EvaluatedObjective[];
  /** Reported achievement of this perspective, 0–100, or null. */
  achievementPercent: number | null;
  /** Weighted contribution of this perspective, or null when unavailable. */
  score: number | null;
};

export type EvaluatedScorecard = {
  id: string;
  departmentId: string;
  departmentName: string;
  departmentParentId: string | null;
  departmentIsActive: boolean;
  year: number;
  validatedAt: Date | null;
  isValidated: boolean;
  /** Review state of the structure. */
  status: ReviewStatus;
  /** Review state of the monthly plans. */
  planStatus: ReviewStatus;
  reviewComment: string | null;
  planReviewComment: string | null;
  submittedAt: Date | null;
  reviewedAt: Date | null;
  planSubmittedAt: Date | null;
  planReviewedAt: Date | null;
  perspectives: EvaluatedPerspective[];
  /**
   * Consolidated weighted score, or null when the structure cannot produce
   * one. Null is never rendered or averaged as a zero.
   */
  score: number | null;
  /** Why no score could be produced, in user-facing words. */
  scoreUnavailableReason: string | null;
  activityCount: number;
  /** Activities with a plan greater than zero in the selected period. */
  plannedActivityCount: number;
  /** Stored actual records inside the selected period. */
  enteredActualCount: number;
};

function toNumber(value: unknown): number {
  return Number(value);
}

/**
 * Loads scorecards with exactly the relations an evaluation needs. The include
 * is written inline so Prisma can infer the result type. Writes may pass their
 * transaction client to read the state protected by their scorecard lock.
 */
export async function loadScorecardsForEvaluation(
  where: Prisma.ScorecardWhereInput,
  orderBy: Prisma.ScorecardOrderByWithRelationInput[] = [
    { year: "desc" },
    { department: { name: "asc" } },
  ],
  client: Prisma.TransactionClient = prisma,
) {
  return client.scorecard.findMany({
    where,
    orderBy,
    include: {
      department: {
        select: {
          id: true,
          name: true,
          parentId: true,
          isActive: true,
        },
      },
      perspectives: {
        orderBy: { sortOrder: "asc" },
        include: {
          objectives: {
            orderBy: { sortOrder: "asc" },
            include: {
              activities: {
                orderBy: { sortOrder: "asc" },
                include: {
                  responsibleUnits: {
                    include: {
                      department: {
                        select: { name: true },
                      },
                    },
                  },
                  monthlyPlans: true,
                  monthlyActuals: true,
                },
              },
            },
          },
        },
      },
    },
  });
}

export type LoadedScorecard = Awaited<
  ReturnType<typeof loadScorecardsForEvaluation>
>[number];

function valuesByFiscalMonth<T>(
  points: { monthIndex: number; value: T }[],
  empty: T,
): T[] {
  const result = Array.from({ length: 12 }, () => empty);

  for (const point of points) {
    if (point.monthIndex >= 0 && point.monthIndex <= 11) {
      result[point.monthIndex] = point.value;
    }
  }

  return result;
}

function fiscalMonthIndexForCalendarMonth(month: number): FiscalMonthIndex | null {
  const match = FISCAL_MONTHS.find((entry) => entry.calendarMonth === month);

  return match ? match.index : null;
}

export function evaluateScorecard(
  scorecard: LoadedScorecard,
  monthIndexes: FiscalMonthIndex[],
): EvaluatedScorecard {
  const selectedMonths = new Set<number>(monthIndexes);
  const performanceInputs = new Map<string, ActivityPerformanceInput>();

  const perspectives: EvaluatedPerspective[] = scorecard.perspectives.map(
    (perspective) => ({
      id: perspective.id,
      name: perspective.name,
      weight: toNumber(perspective.weight),
      score: null,
      achievementPercent: null,
      objectives: perspective.objectives.map((objective) => ({
        id: objective.id,
        name: objective.name,
        weight: toNumber(objective.weight),
        score: null,
        achievementPercent: null,
        activities: objective.activities.map((activity) => {
          // Relations may contain historical or incorrectly linked records.
          // Only this scorecard's fiscal year belongs in its calculation/DTO.
          const monthlyPlans = activity.monthlyPlans.filter((plan) =>
            plan.scorecardId === scorecard.id && plan.year === scorecard.year && isValidFiscalMonthIndex(plan.monthIndex),
          );
          const monthlyActuals = activity.monthlyActuals.filter((actual) =>
            actual.scorecardId === scorecard.id && isValidCalendarMonth(actual.month) &&
            getFiscalYearFromCalendarDate(actual.year, actual.month) === scorecard.year,
          );
          const aggregation = aggregateActivityPeriod({
            unitOfMeasure: activity.unitOfMeasure,
            targetMetricMode: activity.targetMetricMode,
            monthIndexes,
            plans: monthlyPlans.map((plan) => ({ monthIndex: plan.monthIndex as FiscalMonthIndex, value: plan.plannedValue })),
            actuals: monthlyActuals.map((actual) => ({ monthIndex: fiscalMonthIndexForCalendarMonth(actual.month)!, value: actual.actualValue })),
          });
          const { plan: planAggregation, actual: actualAggregation } = aggregation;

          const performanceInput: ActivityPerformanceInput = {
            unitOfMeasure: activity.unitOfMeasure,
            weight: activity.weight,
            plan: planAggregation.value,
            actual: actualAggregation.value,
            actualComplete: aggregation.actualComplete,
            direction: activity.direction,
          };
          performanceInputs.set(activity.id, performanceInput);
          const performance = calculateActivityPerformance(performanceInput);

          const actualEntered = Array.from({ length: 12 }, () => false);

          for (const actual of monthlyActuals) {
            const index = fiscalMonthIndexForCalendarMonth(actual.month);

            if (index !== null) {
              actualEntered[index] = true;
            }
          }

          // A stored plan of zero is still a stored plan, so this mirrors
          // `actualEntered` and reports what exists rather than what scores.
          const planEntered = Array.from({ length: 12 }, () => false);

          for (const plan of monthlyPlans) {
            if (plan.monthIndex >= 0 && plan.monthIndex <= 11) {
              planEntered[plan.monthIndex] = true;
            }
          }

          return {
            id: activity.id,
            name: activity.name,
            weight: toNumber(activity.weight),
            unitOfMeasure: activity.unitOfMeasure,
            direction: activity.direction,
            annualTarget: toNumber(activity.annualTarget),
            targetMetricMode: activity.targetMetricMode,
            actualComplete: aggregation.actualComplete,
            requiredActualMonthIndexes: aggregation.requiredActualMonthIndexes,
            missingActualMonthIndexes: aggregation.missingActualMonthIndexes,
            baseline: toNumber(activity.baseline),
            remark: activity.remark,
            responsibleUnits: [
              ...activity.responsibleUnits.map((unit) => unit.department.name),
              ...activity.responsibleUnitLabels,
            ],
            plans: valuesByFiscalMonth(
              monthlyPlans.map((plan) => ({
                monthIndex: plan.monthIndex,
                value: toNumber(plan.plannedValue),
              })), 0,
            ),
            actuals: valuesByFiscalMonth(
              monthlyActuals.map((actual) => ({
                monthIndex:
                  fiscalMonthIndexForCalendarMonth(actual.month) ?? 0,
                value: toNumber(actual.actualValue),
              })), 0,
            ),
            plansExact: valuesByFiscalMonth(monthlyPlans.map((plan) => ({ monthIndex: plan.monthIndex, value: plan.plannedValue.toString() })), "0"),
            actualsExact: valuesByFiscalMonth(monthlyActuals.map((actual) => ({ monthIndex: fiscalMonthIndexForCalendarMonth(actual.month)!, value: actual.actualValue.toString() })), "0"),
            annualTargetExact: activity.annualTarget.toString(),
            baselineExact: activity.baseline.toString(),
            annualPlanExact: planAggregation.value.toString(),
            annualActualExact: actualAggregation.value.toString(),
            planEntered,
            actualEntered,
            annualPlan: toNumber(planAggregation.value),
            annualActual: toNumber(actualAggregation.value),
            rawAchievementPercent: performance.rawAchievementPercent
              ? toNumber(performance.rawAchievementPercent)
              : null,
            achievementPercent: performance.achievementPercent
              ? toScoreNumber(performance.achievementPercent)
              : null,
            weightedScore: toNumber(performance.weightedScore),
            status: performance.status,
          };
        }),
      })),
    }),
  );

  const activities = perspectives.flatMap((perspective) =>
    perspective.objectives.flatMap((objective) => objective.activities),
  );

  // Counted from the stored rows rather than the shaped DTO so a value can
  // never be mistaken for a missing record or vice versa.
  const enteredActualCount = scorecard.perspectives.reduce(
    (total, perspective) =>
      total +
      perspective.objectives.reduce(
        (objectiveTotal, objective) =>
          objectiveTotal +
          objective.activities.reduce(
            (activityTotal, activity) =>
              activityTotal +
              activity.monthlyActuals.filter((actual) => {
                const index = fiscalMonthIndexForCalendarMonth(actual.month);

                return actual.scorecardId === scorecard.id && index !== null &&
                  getFiscalYearFromCalendarDate(actual.year, actual.month) === scorecard.year && selectedMonths.has(index);
              }).length,
            0,
          ),
        0,
      ),
    0,
  );

  const plannedActivityCount = activities.filter(
    (activity) => activity.annualPlan > 0,
  ).length;

  const base = {
    id: scorecard.id,
    departmentId: scorecard.departmentId,
    departmentName: scorecard.department.name,
    departmentParentId: scorecard.department.parentId,
    departmentIsActive: scorecard.department.isActive,
    year: scorecard.year,
    validatedAt: scorecard.validatedAt,
    isValidated: scorecard.validatedAt !== null,
    status: scorecard.status,
    planStatus: scorecard.planStatus,
    reviewComment: scorecard.reviewComment,
    planReviewComment: scorecard.planReviewComment,
    submittedAt: scorecard.submittedAt,
    reviewedAt: scorecard.reviewedAt,
    planSubmittedAt: scorecard.planSubmittedAt,
    planReviewedAt: scorecard.planReviewedAt,
    perspectives,
    activityCount: activities.length,
    plannedActivityCount,
    enteredActualCount,
  };

  if (activities.length === 0) {
    return {
      ...base,
      score: null,
      scoreUnavailableReason: "This scorecard has no activities yet.",
    };
  }

  if (!scorecard.validatedAt) {
    return {
      ...base,
      score: null,
      scoreUnavailableReason:
        "The scorecard structure is still a draft and has not been validated.",
    };
  }

  if (plannedActivityCount === 0) {
    return {
      ...base,
      score: null,
      scoreUnavailableReason: "No activity has a plan for the selected period.",
    };
  }

  try {
    const result = calculateScorecard({
      perspectives: perspectives.map((perspective) => ({
        name: perspective.name,
        weight: perspective.weight,
        objectives: perspective.objectives.map((objective) => ({
          name: objective.name,
          weight: objective.weight,
          activities: objective.activities.map((activity) => performanceInputs.get(activity.id)!),
        })),
      })),
    });

    // `calculateScorecard` preserves input order, so each result lines up with
    // the perspective and objective it was computed from. Carrying the figures
    // back here — rather than recomputing them in the report layer — is what
    // lets a summarised report state the very numbers the consolidated score is
    // built from.
    result.perspectives.forEach((perspectiveResult, perspectiveIndex) => {
      const perspective = perspectives[perspectiveIndex];

      if (!perspective) {
        return;
      }

      perspective.achievementPercent = perspectiveResult.hasPlan
        ? toScoreNumber(perspectiveResult.score)
        : null;

      // A perspective with nothing planned contributes nothing, so it is
      // reported as unavailable rather than as a zero contribution.
      perspective.score = perspectiveResult.hasPlan
        ? toNumber(perspectiveResult.weightedScore)
        : null;

      perspectiveResult.objectives.forEach((objectiveResult, objectiveIndex) => {
        const objective = perspective.objectives[objectiveIndex];

        if (!objective) {
          return;
        }

        objective.achievementPercent = objectiveResult.hasPlan
          ? toScoreNumber(objectiveResult.score)
          : null;

        objective.score = objectiveResult.hasPlan
          ? toNumber(objectiveResult.weightedScore)
          : null;
      });
    });

    return {
      ...base,
      perspectives,
      score: result.hasPlan ? toScoreNumber(result.score) : null,
      scoreUnavailableReason: result.hasPlan ? null : "No planned activity with a positive weight can be scored.",
    };
  } catch (error) {
    // A structurally inconsistent scorecard must never crash a whole page, and
    // it must never be silently reported as a zero either.
    console.error(
      `Scorecard ${scorecard.id} could not be scored for this period`,
      error,
    );

    return {
      ...base,
      score: null,
      scoreUnavailableReason:
        "This scorecard's weights are not currently consistent, so no consolidated score can be produced.",
    };
  }
}

export function evaluatedStatus(
  score: number | null,
): PerformanceStatus | null {
  return score === null ? null : getPerformanceStatus(score);
}
