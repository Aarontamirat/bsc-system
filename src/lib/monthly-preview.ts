import { aggregateActivityPeriod, calculateActivityPerformance, calculateScorecard, toScoreNumber, type ActivityPerformanceInput, type FiscalMonthIndex } from "@/lib/bsc-calculations";
import { bscValueError } from "@/lib/bsc-input";
import type { MonthlyActivityDto, MonthlyWorkspaceDto } from "@/lib/monthly-data-types";

export function activityValuesKey(activityId: string, mode: "plans" | "actuals") {
  return `${mode}:${activityId}`;
}

/** Browser-safe draft evaluation; exact aggregates feed every hierarchy level. */
export function evaluateMonthlyPreview(
  data: Pick<MonthlyWorkspaceDto, "perspectives" | "months">,
  planValues: ReadonlyMap<string, readonly string[]>,
  actualValues: ReadonlyMap<string, readonly (string | null)[]>,
  months: FiscalMonthIndex[],
) {
  const byId = new Map<string, MonthlyActivityDto>();
  const inputs = new Map<string, ActivityPerformanceInput>();
  const errors: string[] = [];
  const invalidActivityIds = new Set<string>();
  for (const perspective of data.perspectives) for (const objective of perspective.objectives) for (const activity of objective.activities) {
    const plans = planValues.get(activityValuesKey(activity.id, "plans")) ?? activity.plansExact;
    const actuals = actualValues.get(activityValuesKey(activity.id, "actuals")) ?? activity.actualsExact.map((value, i) => activity.actualEntered[i] ? value : null);
    const activityErrors = data.months.flatMap(({ index, longName }) => {
      const planError = bscValueError(plans[index] ?? "0", `${activity.name}, ${longName} plan`);
      const actualError = actuals[index] === null || actuals[index] === undefined
        ? activity.actualEntered[index] ? `${activity.name}, ${longName}: a saved actual cannot be cleared. Enter a replacement value.` : null
        : bscValueError(actuals[index], `${activity.name}, ${longName} actual`);
      return [planError, actualError].filter((error): error is string => !!error);
    });
    errors.push(...activityErrors);
    if (activityErrors.length) {
      invalidActivityIds.add(activity.id);
      byId.set(activity.id, { ...activity, achievementPercent: null, weightedScore: 0 });
      continue;
    }
    const { plan, actual, actualComplete } = aggregateActivityPeriod({
      unitOfMeasure: activity.unitOfMeasure, targetMetricMode: activity.targetMetricMode, monthIndexes: months,
      plans: data.months.map(({ index }) => ({ monthIndex: index, value: plans[index] ?? "0" })),
      actuals: data.months.map(({ index }) => ({ monthIndex: index, value: actuals[index] ?? null })),
    });
    const input = { unitOfMeasure: activity.unitOfMeasure, weight: activity.weight, direction: activity.direction, plan: plan.value, actual: actual.value, actualComplete };
    inputs.set(activity.id, input);
    const result = calculateActivityPerformance(input);
    byId.set(activity.id, {
      ...activity, actualComplete,
      annualPlan: plan.value.toNumber(), annualActual: actual.value.toNumber(),
      annualPlanExact: plan.value.toString(), annualActualExact: actual.value.toString(),
      achievementPercent: result.achievementPercent === null ? null : toScoreNumber(result.achievementPercent),
      weightedScore: result.weightedScore.toNumber(), status: result.status,
    });
  }
  let score: number | null = null;
  let scoreExact: string | null = null;
  if (!errors.length) try {
    const result = calculateScorecard({ perspectives: data.perspectives.map(p => ({ weight: p.weight, objectives: p.objectives.map(o => ({ weight: o.weight, activities: o.activities.map(a => inputs.get(a.id)!) })) })) });
    if (result.hasPlan) { score = toScoreNumber(result.score); scoreExact = result.score.toString(); }
  } catch {
    // Draft structures with incomplete weights do not have a consolidated score.
  }
  return { byId, score, scoreExact, errors, invalidActivityIds };
}
