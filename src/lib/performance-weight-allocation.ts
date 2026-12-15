import Decimal from "decimal.js";

import type { UnitOfMeasure } from "@/generated/prisma/client";
import { FISCAL_MONTHS, type FiscalMonthIndex } from "@/lib/bsc-calculations";
import { measurementDirectionLabel, type MeasurementDirection } from "@/lib/measurement";
import type { TargetMetricMode } from "@/lib/target-metric";

const Amount = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
const ZERO = new Amount(0);
const HUNDRED = new Amount(100);

export type PerformanceWeightPeriod = {
  target: string | null;
  actual: string | null;
  allocatedWeight: string | null;
  achievement: string | null;
  score: string | null;
  issue: string | null;
  overAnnualTarget?: true;
  knownAllocatedWeight?: string;
  knownScore?: string;
};

export type PerformanceWeightAllocation = {
  monthly: PerformanceWeightPeriod[];
  range: PerformanceWeightPeriod;
  asOf: PerformanceWeightPeriod;
};

export type ActivityAllocationInput = {
  annualWeight: number | string;
  annualTarget: string;
  mode: TargetMetricMode;
  unit: UnitOfMeasure;
  direction: MeasurementDirection;
  plans: readonly (string | null)[];
  actuals: readonly (string | null)[];
  startMonthIndex: FiscalMonthIndex;
  endMonthIndex: FiscalMonthIndex;
};

export type WeightCalculationStep = {
  label: string;
  expression: string;
  result: string | null;
};

type MonthValues = {
  index: FiscalMonthIndex;
  target: Decimal | null;
  actual: Decimal | null;
};

type SavedTarget = { index: FiscalMonthIndex; target: Decimal };

type Calculation = {
  input: ActivityAllocationInput;
  annualWeight: Decimal;
  annualTarget: Decimal;
  annualBasis: Decimal;
  months: MonthValues[];
  plannedMonths: MonthValues[];
  hasPlan: boolean;
  isPeriodicRate: boolean;
  isLevelSeries: boolean;
  firstDecrease: { earlier: SavedTarget; later: SavedTarget } | null;
};

type PeriodValues = {
  allocationTarget: Decimal | null;
  phasedTarget: Decimal | null;
  target: Decimal | null;
  actual: Decimal | null;
  displayDivisor: number;
  selectedMonths: MonthValues[];
  scoredMonths: MonthValues[];
  opening: Pick<MonthValues, "target" | "actual"> | null;
  closing: MonthValues;
  levelEndpoint: MonthValues | null;
  useClosingAchievement: boolean;
  missingActuals: MonthValues[];
};

type AchievementInputs = {
  numerator: Decimal;
  denominator: Decimal;
  fullCredit: boolean;
};

function readAmount(value: string | null | undefined): Decimal | null {
  return value == null ? null : new Amount(value);
}

function readAnnualTarget(value: string): Decimal | null {
  if (!value?.trim()) return null;
  try {
    const target = new Amount(value);
    return target.isFinite() ? target : null;
  } catch {
    return null;
  }
}

function text(value: Decimal | null): string | null {
  return value?.toFixed() ?? null;
}

function sumAmounts<T>(rows: readonly T[], amount: (row: T) => Decimal | null): Decimal {
  return rows.reduce((sum, row) => sum.add(amount(row) ?? ZERO), ZERO);
}

function difference(closing: Decimal | null, opening: Decimal | null): Decimal | null {
  return closing === null || opening === null ? null : closing.sub(opening);
}

function hasPositiveTarget(month: MonthValues): boolean {
  return month.target !== null && month.target.gt(0);
}

function classifyRunningTargets(input: ActivityAllocationInput): {
  isLevelSeries: boolean;
  firstDecrease: Calculation["firstDecrease"];
} {
  if (input.mode !== "CUMULATIVE_YTD") return { isLevelSeries: false, firstDecrease: null };

  const savedTargets = FISCAL_MONTHS.flatMap(({ index }): SavedTarget[] => {
    const target = readAmount(input.plans[index]);
    return target === null ? [] : [{ index, target }];
  });
  const decreaseIndex = savedTargets.findIndex(({ target }, index) =>
    index > 0 && target.lt(savedTargets[index - 1].target),
  );
  const firstDecrease = decreaseIndex < 0
    ? null
    : { earlier: savedTargets[decreaseIndex - 1], later: savedTargets[decreaseIndex] };
  return { isLevelSeries: input.unit === "PERCENT" || firstDecrease !== null, firstDecrease };
}

export function usesRunningLevelAllocation(input: ActivityAllocationInput): boolean {
  return classifyRunningTargets(input).isLevelSeries;
}

function createCalculation(
  input: ActivityAllocationInput,
  savedAnnualTarget: Decimal | null,
): Calculation | null {
  const { isLevelSeries, firstDecrease } = classifyRunningTargets(input);
  const annualTarget = savedAnnualTarget ?? ZERO;
  if (!isLevelSeries && !annualTarget.gt(0)) return null;

  const months = FISCAL_MONTHS.map(({ index }) => ({
    index,
    target: readAmount(input.plans[index]),
    actual: readAmount(input.actuals[index]),
  }));
  const savedPlans = months.filter(({ target }) => target !== null);
  const plannedMonths = savedPlans.filter(hasPositiveTarget);
  const isPeriodicRate = input.mode === "PERIODIC" && input.unit === "PERCENT";
  const annualBasis = isLevelSeries
    ? sumAmounts(plannedMonths, (month) => month.target)
    : isPeriodicRate
      ? annualTarget.mul(plannedMonths.length)
      : annualTarget;

  return {
    input,
    annualWeight: new Amount(input.annualWeight),
    annualTarget,
    annualBasis,
    months,
    plannedMonths,
    hasPlan: savedPlans.length > 0,
    isPeriodicRate,
    isLevelSeries,
    firstDecrease,
  };
}

function readPeriod(
  calculation: Calculation,
  start: FiscalMonthIndex,
  end: FiscalMonthIndex,
): PeriodValues {
  const { input, months, hasPlan, isLevelSeries, isPeriodicRate } = calculation;
  const selectedMonths = months.slice(start, end + 1);
  const planned = selectedMonths.filter(hasPositiveTarget);
  const closing = months[end];
  const common = {
    selectedMonths,
    closing,
    opening: null,
    levelEndpoint: null,
    useClosingAchievement: false,
    displayDivisor: 1,
  };

  if (isLevelSeries) {
    const levelEndpoint = planned.at(-1) ?? null;
    return {
      ...common,
      allocationTarget: hasPlan ? sumAmounts(planned, (month) => month.target) : null,
      phasedTarget: null,
      target: levelEndpoint?.target ?? (hasPlan ? ZERO : null),
      actual: levelEndpoint?.actual ?? null,
      scoredMonths: levelEndpoint ? [levelEndpoint] : [],
      missingActuals: levelEndpoint?.actual === null ? [levelEndpoint] : [],
      levelEndpoint,
    };
  }

  if (input.mode === "CUMULATIVE_YTD") {
    const opening = start === 0 ? { target: ZERO, actual: ZERO } : months[start - 1];
    const allocationTarget = difference(closing.target, opening.target);
    const actualChange = difference(closing.actual, opening.actual);
    const useClosingAchievement = Boolean(allocationTarget?.gt(0) && actualChange?.lt(0));
    return {
      ...common,
      allocationTarget,
      phasedTarget: closing.target,
      target: useClosingAchievement ? closing.target : allocationTarget,
      actual: useClosingAchievement ? closing.actual : actualChange,
      scoredMonths: [],
      missingActuals: [],
      opening,
      useClosingAchievement,
    };
  }

  const allocationTarget = hasPlan
    ? sumAmounts(selectedMonths, (month) => month.target)
    : null;
  const phasedTarget = hasPlan
    ? sumAmounts(months.slice(0, end + 1), (month) => month.target)
    : null;
  const scoredMonths = input.mode === "PERIODIC" ? planned : selectedMonths;
  const missingActuals = planned.filter(({ actual }) => actual === null);
  const actual = missingActuals.length === 0 && scoredMonths.length > 0
    ? sumAmounts(scoredMonths, (month) => month.actual)
    : null;

  return {
    ...common,
    allocationTarget,
    phasedTarget,
    target: allocationTarget,
    actual,
    displayDivisor: isPeriodicRate ? Math.max(1, planned.length) : 1,
    scoredMonths,
    missingActuals,
  };
}

function achievementInputs(
  target: Decimal,
  actual: Decimal,
  direction: MeasurementDirection,
): AchievementInputs {
  const [numerator, denominator] =
    direction === "LOWER_IS_BETTER" ? [target, actual] : [actual, target];
  return { numerator, denominator, fullCredit: numerator.gte(denominator) };
}

function cappedAchievement({ numerator, denominator, fullCredit }: AchievementInputs): Decimal {
  return fullCredit ? HUNDRED : numerator.mul(HUNDRED).div(denominator);
}

function achievementExpression(inputs: AchievementInputs): string {
  return inputs.denominator.isZero()
    ? "A recorded zero actual meets a positive lower-is-better target in full."
    : `Minimum of (${inputs.numerator.toFixed()} ÷ ${inputs.denominator.toFixed()}) × 100 and 100%`;
}

function monthName(index: FiscalMonthIndex): string {
  return FISCAL_MONTHS[index].longName;
}

function monthAmounts(rows: readonly MonthValues[], field: "target" | "actual"): string {
  return rows.map((month) =>
    `${monthName(month.index)} (${text(month[field]) ?? "no saved value"})`,
  ).join(" + ");
}

function explainCalculationInputs(calculation: Calculation): WeightCalculationStep[] {
  const { annualTarget, annualBasis, isPeriodicRate, isLevelSeries } = calculation;
  const steps: WeightCalculationStep[] = [];
  if (isLevelSeries) {
    const decline = calculation.firstDecrease;
    steps.push({
      label: "Running target levels",
      expression: decline
        ? `The saved target declined from ${monthName(decline.earlier.index)} (${decline.earlier.target.toFixed()}) to ${monthName(decline.later.index)} (${decline.later.target.toFixed()}). The annual weight follows the positive planned levels.`
        : "Running percentages are planned levels. The annual weight follows the positive planned levels.",
      result: null,
    });
  }
  steps.push({
    label: "Annual allocation basis",
    expression: isLevelSeries
      ? monthAmounts(calculation.plannedMonths, "target") || "There are no positive saved levels."
      : isPeriodicRate
        ? `${annualTarget.toFixed()} annual percentage target × ${calculation.plannedMonths.length} positively planned fiscal months`
        : "The saved annual target.",
    result: annualBasis.toFixed(),
  });
  return steps;
}

function explainPeriodValues(
  calculation: Calculation,
  values: PeriodValues,
  period: PerformanceWeightPeriod,
  start: FiscalMonthIndex,
  steps: WeightCalculationStep[],
): void {
  const { opening, closing, levelEndpoint, selectedMonths, scoredMonths, displayDivisor } = values;
  if (opening) {
    const openingMonth = start === 0 ? "Fiscal-year opening in July" : monthName((start - 1) as FiscalMonthIndex);
    const closingMonth = monthName(closing.index);
    steps.push(
      { label: "Opening running target", expression: openingMonth, result: text(opening.target) },
      { label: "Closing running target", expression: closingMonth, result: text(closing.target) },
      {
        label: "Target increase used for allocation",
        expression: `${text(closing.target) ?? "Missing closing target"} − ${text(opening.target) ?? "missing opening target"}`,
        result: text(values.allocationTarget),
      },
      { label: "Opening running actual", expression: openingMonth, result: text(opening.actual) },
      { label: "Closing running actual", expression: closingMonth, result: text(closing.actual) },
      {
        label: "Actual used for achievement",
        expression: values.useClosingAchievement
          ? `${text(closing.actual)} is the saved ${closingMonth} actual. The running actual declined, so achievement uses the closing target and actual.`
          : `${text(closing.actual) ?? "Missing closing actual"} − ${text(opening.actual) ?? "missing opening actual"}`,
        result: text(values.actual),
      },
    );
    return;
  }

  const contributingTargets = calculation.isLevelSeries
    ? selectedMonths.filter(hasPositiveTarget)
    : selectedMonths.filter(({ target }) => target !== null);
  steps.push({
    label: calculation.isLevelSeries ? "Planned levels in the period" : "Target used for allocation",
    expression: monthAmounts(contributingTargets, "target") || "No contributing targets saved for the period.",
    result: text(values.allocationTarget),
  });

  if (calculation.isLevelSeries) {
    steps.push(
      {
        label: "Target used for achievement",
        expression: levelEndpoint ? `${monthName(levelEndpoint.index)} is the last positively planned month in the period.` : "No positive target level was scheduled.",
        result: levelEndpoint ? text(values.target) : null,
      },
      {
        label: "Actual used for achievement",
        expression: levelEndpoint ? monthName(levelEndpoint.index) : "No positive target level was scheduled.",
        result: text(values.actual),
      },
    );
    return;
  }

  steps.push({
    label: "Recorded actuals used",
    expression: scoredMonths.length ? monthAmounts(scoredMonths, "actual") : "No positively planned month in the period.",
    result: text(values.actual),
  });
  if (calculation.isPeriodicRate) {
    steps.push(
      {
        label: "Average target displayed",
        expression: values.allocationTarget?.gt(0) ? `${text(values.target)} ÷ ${displayDivisor} positively planned months` : "No positive target in the period.",
        result: period.target,
      },
      {
        label: "Average actual displayed",
        expression: values.actual ? `${text(values.actual)} ÷ ${displayDivisor} positively planned months` : "Required actuals are unavailable.",
        result: period.actual,
      },
    );
  }
}

function applyPeriodicAchievement(
  calculation: Calculation,
  values: PeriodValues,
  allocationTarget: Decimal,
  period: PerformanceWeightPeriod,
  steps?: WeightCalculationStep[],
): void {
  const { input, annualWeight, annualBasis } = calculation;
  let earnedTarget = ZERO;
  let hasRecordedActual = false;

  for (const month of values.scoredMonths) {
    const { target, actual } = month;
    if (target === null || actual === null) continue;

    hasRecordedActual = true;
    const inputs = achievementInputs(target, actual, input.direction);
    const earned = inputs.fullCredit
      ? target
      : target.mul(inputs.numerator).div(inputs.denominator);
    earnedTarget = earnedTarget.add(earned);
    if (steps) {
      const monthWeight = annualWeight.mul(target).div(annualBasis);
      const achievement = cappedAchievement(inputs);
      steps.push(
        {
          label: `${monthName(month.index)} allocated weight`,
          expression: `${annualWeight.toFixed()} × ${target.toFixed()} ÷ ${annualBasis.toFixed()}`,
          result: monthWeight.toFixed(),
        },
        {
          label: `${monthName(month.index)} capped achievement`,
          expression: achievementExpression(inputs),
          result: achievement.toFixed(),
        },
        {
          label: `${monthName(month.index)} earned portion of target`,
          expression: inputs.fullCredit
            ? `The full target of ${target.toFixed()} was earned.`
            : `${target.toFixed()} × ${inputs.numerator.toFixed()} ÷ ${inputs.denominator.toFixed()}`,
          result: earned.toFixed(),
        },
        {
          label: `${monthName(month.index)} points`,
          expression: `${annualWeight.toFixed()} × ${earned.toFixed()} ÷ ${annualBasis.toFixed()}`,
          result: annualWeight.mul(earned).div(annualBasis).toFixed(),
        },
      );
    }
  }

  // Sum this interval’s earned target amounts directly. Subtracting rounded
  // cumulative earnings can put an isolated month above its exact maximum.
  const cappedEarnedTarget = Amount.min(earnedTarget, allocationTarget);
  const earnedPoints = annualWeight.mul(cappedEarnedTarget).div(annualBasis);
  if (values.actual !== null) {
    period.achievement = cappedEarnedTarget.mul(HUNDRED).div(allocationTarget).toFixed();
    period.score = earnedPoints.toFixed();
  } else if (hasRecordedActual) {
    period.knownScore = earnedPoints.toFixed();
  }

  if (hasRecordedActual) {
    steps?.push({
      label: period.score === null ? "Points from recorded months" : "Period points",
      expression: `${annualWeight.toFixed()} × ${cappedEarnedTarget.toFixed()} earned target total ÷ ${annualBasis.toFixed()}. This adds the capped monthly contributions.`,
      result: earnedPoints.toFixed(),
    });
  }
  if (period.achievement !== null) {
    steps?.push({
      label: "Period achievement",
      expression: `${cappedEarnedTarget.toFixed()} ÷ ${allocationTarget.toFixed()} × 100, using capped monthly contributions.`,
      result: period.achievement,
    });
  }
}

function allocatePeriod(
  calculation: Calculation,
  start: FiscalMonthIndex,
  end: FiscalMonthIndex,
  steps?: WeightCalculationStep[],
): PerformanceWeightPeriod {
  const values = readPeriod(calculation, start, end);
  const { allocationTarget, target, actual, phasedTarget, displayDivisor } = values;
  const { annualWeight, annualBasis, input } = calculation;
  const overAnnualTarget = phasedTarget?.gt(annualBasis) ?? false;
  const period: PerformanceWeightPeriod = {
    target: text(target?.div(displayDivisor) ?? null),
    actual: text(actual?.div(displayDivisor) ?? null),
    allocatedWeight: null,
    achievement: null,
    score: null,
    issue: null,
    ...(overAnnualTarget ? { overAnnualTarget: true } : {}),
  };

  if (steps) {
    explainPeriodValues(calculation, values, period, start, steps);
    if (phasedTarget !== null) {
      const relation = phasedTarget.eq(annualBasis) ? "=" : overAnnualTarget ? ">" : "<";
      steps.push({
        label: `Phased target through ${monthName(end)}`,
        expression: `${phasedTarget.toFixed()} ${relation} ${annualBasis.toFixed()} annual allocation basis`,
        result: phasedTarget.toFixed(),
      });
    }
  }

  const issues: string[] = [];
  if (allocationTarget === null) {
    issues.push("A required target is missing.");
  } else if (allocationTarget.isZero()) {
    period.allocatedWeight = "0";
    issues.push("No target scheduled for this period.");
    steps?.push({
      label: "Allocated weight",
      expression: "The period has no positive target.",
      result: "0",
    });
  } else {
    const weightedTarget = annualWeight.mul(allocationTarget);
    const allocatedWeight = weightedTarget.div(annualBasis);
    period.allocatedWeight = allocatedWeight.toFixed();
    steps?.push({
      label: "Allocated weight",
      expression: `${annualWeight.toFixed()} × ${allocationTarget.toFixed()} ÷ ${annualBasis.toFixed()}`,
      result: period.allocatedWeight,
    });

    if (actual === null) {
      issues.push("A required actual is missing.");
      if (values.missingActuals.length > 0) {
        steps?.push({
          label: "Required actuals missing",
          expression: values.missingActuals.map(({ index }) => monthName(index)).join(", "),
          result: null,
        });
      }
    }

    if (input.mode === "PERIODIC") {
      applyPeriodicAchievement(calculation, values, allocationTarget, period, steps);
    } else if (target !== null && actual !== null) {
      const inputs = achievementInputs(target, actual, input.direction);
      const achievement = cappedAchievement(inputs);
      period.achievement = achievement.toFixed();
      period.score = inputs.fullCredit
        ? period.allocatedWeight
        : weightedTarget.mul(inputs.numerator).div(annualBasis.mul(inputs.denominator)).toFixed();
      steps?.push(
        {
          label: "Capped achievement",
          expression: `${measurementDirectionLabel(input.direction)}. ${achievementExpression(inputs)}`,
          result: period.achievement,
        },
        {
          label: "Points",
          expression: inputs.fullCredit
            ? `${period.allocatedWeight} × 100 ÷ 100`
            : `(${annualWeight.toFixed()} × ${allocationTarget.toFixed()} × ${inputs.numerator.toFixed()}) ÷ (${annualBasis.toFixed()} × ${inputs.denominator.toFixed()})`,
          result: period.score,
        },
      );
    }

    if (values.useClosingAchievement) {
      issues.push("The running actual decreased. Achievement uses the closing running target and actual.");
    }
  }

  if (overAnnualTarget) {
    issues.push("The phased target through this month exceeds the annual target.");
  }
  period.issue = issues.join(" ") || null;
  if (period.issue !== null) {
    steps?.push({ label: "Calculation notes", expression: period.issue, result: null });
  }
  return period;
}

function allocateMonths(calculation: Calculation): PerformanceWeightPeriod[] {
  const { startMonthIndex, endMonthIndex } = calculation.input;
  return calculation.months.slice(startMonthIndex, endMonthIndex + 1).map(({ index }) =>
    allocatePeriod(calculation, index, index),
  );
}

/** Calculate the reporting-period weights and points from the saved scorecard. */
export function calculatePerformanceWeightAllocation(
  input: ActivityAllocationInput,
): PerformanceWeightAllocation {
  const calculation = createCalculation(input, readAnnualTarget(input.annualTarget));
  if (!calculation) {
    throw new RangeError("Performance weight allocation requires a positive annual target.");
  }

  return {
    monthly: allocateMonths(calculation),
    range: allocatePeriod(calculation, input.startMonthIndex, input.endMonthIndex),
    asOf: allocatePeriod(calculation, 0, input.endMonthIndex),
  };
}

/** Explain the selected interval with the same operands used by the report. */
export function explainActivityWeightAllocation(input: ActivityAllocationInput): {
  result: PerformanceWeightPeriod | null;
  steps: WeightCalculationStep[];
  monthly: PerformanceWeightPeriod[];
} {
  const annualTarget = readAnnualTarget(input.annualTarget);
  const calculation = createCalculation(input, annualTarget);
  if (!calculation) {
    return {
      result: null,
      steps: [{
        label: "Annual target",
        expression: "A positive annual target is required to allocate the activity weight.",
        result: text(annualTarget),
      }],
      monthly: [],
    };
  }

  const steps = explainCalculationInputs(calculation);
  return {
    result: allocatePeriod(calculation, input.startMonthIndex, input.endMonthIndex, steps),
    steps,
    monthly: allocateMonths(calculation),
  };
}
