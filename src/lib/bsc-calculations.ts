import DecimalConstructor from "decimal.js";
import type { UnitOfMeasure } from "@/generated/prisma/client";
import type { Prisma } from "@/generated/prisma";
import {
  normalizeTargetMetricMode,
  type TargetMetricMode,
} from "@/lib/target-metric";
import {
  DEFAULT_MEASUREMENT_DIRECTION,
  isMeasurementDirection,
  type MeasurementDirection,
} from "@/lib/measurement";

/**
 * BSC numerical policy
 *
 * All internal calculations use Decimal arithmetic.
 * No score is converted to JavaScript number until a presentation
 * layer explicitly asks for one.
 */
// A private constructor also normalizes Prisma's separately configured Decimal
// instances. Never calculate on a caller's 20-digit constructor by accident.
const Decimal = DecimalConstructor.clone({
  precision: 40,
  rounding: DecimalConstructor.ROUND_HALF_UP,
});
type Decimal = DecimalConstructor;

export const HUNDRED = new Decimal("100");
export const ZERO = new Decimal("0");

export const PERFORMANCE_THRESHOLDS = {
  GREEN: new Decimal("100"),
  YELLOW: new Decimal("80"),
} as const;

export type FiscalMonthIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11;

export type CalendarMonth = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;

export type DecimalInput = Prisma.Decimal | number | string | null | undefined;

export type PerformanceStatus = "GREEN" | "YELLOW" | "RED" | "NO_PLAN";

export interface FiscalMonthDefinition {
  readonly index: FiscalMonthIndex;
  readonly calendarMonth: CalendarMonth;
  readonly shortName: string;
  readonly longName: string;
}

export const FISCAL_MONTHS: readonly FiscalMonthDefinition[] = [
  {
    index: 0,
    calendarMonth: 7,
    shortName: "Jul",
    longName: "July",
  },
  {
    index: 1,
    calendarMonth: 8,
    shortName: "Aug",
    longName: "August",
  },
  {
    index: 2,
    calendarMonth: 9,
    shortName: "Sep",
    longName: "September",
  },
  {
    index: 3,
    calendarMonth: 10,
    shortName: "Oct",
    longName: "October",
  },
  {
    index: 4,
    calendarMonth: 11,
    shortName: "Nov",
    longName: "November",
  },
  {
    index: 5,
    calendarMonth: 12,
    shortName: "Dec",
    longName: "December",
  },
  {
    index: 6,
    calendarMonth: 1,
    shortName: "Jan",
    longName: "January",
  },
  {
    index: 7,
    calendarMonth: 2,
    shortName: "Feb",
    longName: "February",
  },
  {
    index: 8,
    calendarMonth: 3,
    shortName: "Mar",
    longName: "March",
  },
  {
    index: 9,
    calendarMonth: 4,
    shortName: "Apr",
    longName: "April",
  },
  {
    index: 10,
    calendarMonth: 5,
    shortName: "May",
    longName: "May",
  },
  {
    index: 11,
    calendarMonth: 6,
    shortName: "Jun",
    longName: "June",
  },
] as const;

/**
 * Units whose monthly values are additive across the fiscal year.
 *
 * ETB is a monetary measurement and therefore sums exactly like the other
 * count-style units. Monetary amounts are never averaged or combined with
 * values expressed in a different unit.
 */
export const SUM_UNITS = ["COUNT", "NUMBER", "MINUTE", "HOUR", "ETB"] as const;

export const AVERAGE_UNITS = ["PERCENT"] as const;

export type AggregationMethod = "SUM" | "AVERAGE" | "SNAPSHOT";

export interface FiscalPeriod {
  fiscalYear: number;
  monthIndex: FiscalMonthIndex;
  calendarYear: number;
  calendarMonth: CalendarMonth;
  shortName: string;
  longName: string;
}

export interface FiscalMonthValue {
  monthIndex: FiscalMonthIndex;
  value: DecimalInput;
}

export interface MonthlyPlanPoint {
  year: number;
  monthIndex: number;
  plannedValue: DecimalInput;
}

export interface MonthlyActualPoint {
  year: number;
  month: number;
  actualValue: DecimalInput;
}

export interface MonthlyAggregation {
  unitOfMeasure: UnitOfMeasure;
  method: AggregationMethod;
  value: Decimal;
  sampleCount: number;
  expectedCount: number;
  missingCount: number;
  missingMonthIndexes: FiscalMonthIndex[];
}

export interface ActivityPerformanceInput {
  unitOfMeasure: UnitOfMeasure;
  weight: DecimalInput;
  plan: DecimalInput;
  actual: DecimalInput;
  /** False when one or more planned months have no recorded actual. */
  actualComplete?: boolean;
  /**
   * Which way the indicator moves towards its target. Optional and defaulted
   * to HIGHER_IS_BETTER so every caller written before measurement direction
   * existed keeps its exact historical behaviour.
   */
  direction?: MeasurementDirection;
}

export interface ActivityPerformanceResult {
  direction: MeasurementDirection;
  plan: Decimal;
  actual: Decimal;
  weight: Decimal;
  /**
   * Raw Actual / Plan * 100. Kept for diagnostics and exports that must show
   * the uncapped ratio; every reported percentage uses `achievementPercent`.
   */
  rawAchievementPercent: Decimal | null;
  /** Reported achievement, capped at 100%. Never exceeds 100. */
  achievementPercent: Decimal | null;
  /** Reported achievement / 100 * weight. Never exceeds `weight`. */
  weightedScore: Decimal;
  status: PerformanceStatus;
}

export interface ObjectiveScoreInput {
  name?: string;
  weight: DecimalInput;
  activities: ActivityPerformanceInput[];
}

export interface ObjectiveScoreResult {
  name?: string;
  weight: Decimal;
  score: Decimal;
  weightedScore: Decimal;
  /**
   * Whether at least one activity carries a plan. When false the objective has
   * no measurable performance at all, so it is excluded from its perspective
   * instead of being counted as a zero.
   */
  hasPlan: boolean;
  activities: ActivityPerformanceResult[];
}

export interface PerspectiveScoreInput {
  name?: string;
  weight: DecimalInput;
  objectives: ObjectiveScoreInput[];
}

export interface PerspectiveScoreResult {
  name?: string;
  weight: Decimal;
  score: Decimal;
  weightedScore: Decimal;
  /** As `ObjectiveScoreResult.hasPlan`, one level up. */
  hasPlan: boolean;
  objectives: ObjectiveScoreResult[];
}

export interface ScorecardCalculationInput {
  perspectives: PerspectiveScoreInput[];
}

export interface ScorecardCalculationResult {
  score: Decimal;
  /** Whether at least one perspective could be scored. */
  hasPlan: boolean;
  perspectives: PerspectiveScoreResult[];
}

export function toDecimal(value: DecimalInput): Decimal {
  if (value === null || value === undefined) return new Decimal(0);
  if (
    typeof value === "string" &&
    !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())
  ) {
    throw new Error("Enter a finite decimal number.");
  }

  let result: Decimal;
  try {
    result = new Decimal(
      typeof value === "object"
        ? value.toString()
        : typeof value === "string"
          ? value.trim()
          : value,
    );
  } catch {
    throw new Error(`Invalid decimal value: ${String(value)}`);
  }
  if (!result.isFinite()) {
    throw new Error("Numeric BSC values must be finite.");
  }
  return result;
}

export function toDisplayDecimal(
  value: DecimalInput,
  decimalPlaces = 2,
): string {
  if (!Number.isInteger(decimalPlaces) || decimalPlaces < 0) {
    throw new Error("decimalPlaces must be a non-negative integer.");
  }

  return toDecimal(value).toFixed(decimalPlaces);
}

/** Keep threshold classification intact when chart/DTO numbers round upward. */
export function toScoreNumber(value: DecimalInput): number {
  const decimal = toDecimal(value);
  const numeric = decimal.toNumber();
  if (decimal.lt(80) && numeric >= 80) return 79.99999999999999;
  if (decimal.lt(100) && numeric >= 100) return 99.99999999999999;
  return numeric;
}

export function validateWeight(
  weight: DecimalInput,
  label = "Weight",
): Decimal {
  const decimalWeight = toDecimal(weight);

  if (decimalWeight.lessThan(ZERO)) {
    throw new Error(`${label} cannot be negative.`);
  }

  if (decimalWeight.greaterThan(HUNDRED)) {
    throw new Error(`${label} cannot exceed 100%.`);
  }

  return decimalWeight;
}

export function sumDecimals(values: DecimalInput[]): Decimal {
  return values.reduce<Decimal>(
    (sum, value) => sum.plus(toDecimal(value)),
    new Decimal(0),
  );
}

export interface WeightValidationResult {
  total: Decimal;
  difference: Decimal;
  valid: boolean;
}

/**
 * Tolerance used when deciding whether a sibling-weight group "totals 100%".
 *
 * Weights are stored as DECIMAL(7,4), so four decimal places are exact; the
 * tolerance only absorbs binary floating-point noise introduced by callers
 * that hand us plain JavaScript numbers.
 */
export const WEIGHT_TOLERANCE = new Decimal("0.0001");

/**
 * Draft rule — an incomplete structure may allocate *less* than 100%, but a
 * sibling-weight group must never exceed 100% at any point.
 */
export function isDraftWeightTotalValid(total: DecimalInput): boolean {
  return toDecimal(total).lessThanOrEqualTo(HUNDRED.plus(WEIGHT_TOLERANCE));
}

/**
 * Final rule — a structure can only pass validation when every applicable
 * sibling-weight group totals exactly 100%.
 */
export function isFinalWeightTotalValid(total: DecimalInput): boolean {
  return toDecimal(total)
    .minus(HUNDRED)
    .abs()
    .lessThanOrEqualTo(WEIGHT_TOLERANCE);
}

export function validateWeights(
  weights: readonly DecimalInput[],
): WeightValidationResult {
  const normalized = weights.map((weight) => validateWeight(weight));

  const total = sumDecimals(normalized);
  const difference = total.minus(HUNDRED);

  return {
    total,
    difference,
    // Same rule the structure validator applies, so a group that is accepted
    // as validated can always be scored. See `isFinalWeightTotalValid`.
    valid: isFinalWeightTotalValid(total),
  };
}

export function assertWeightsSumTo100(
  weights: readonly DecimalInput[],
  hierarchyName: string,
): void {
  if (weights.length === 0) {
    throw new Error(`${hierarchyName} must contain at least one item.`);
  }

  const result = validateWeights(weights);

  if (!result.valid) {
    throw new Error(
      `${hierarchyName} weights must total exactly 100%. Current total: ${result.total.toFixed(4)}%.`,
    );
  }
}

export function isValidFiscalMonthIndex(
  value: number,
): value is FiscalMonthIndex {
  return Number.isInteger(value) && value >= 0 && value <= 11;
}

export function isValidCalendarMonth(value: number): value is CalendarMonth {
  return Number.isInteger(value) && value >= 1 && value <= 12;
}

export function assertValidFiscalMonthIndex(
  value: number,
): asserts value is FiscalMonthIndex {
  if (!isValidFiscalMonthIndex(value)) {
    throw new Error(
      `Invalid fiscal month index: ${value}. Expected an integer from 0 to 11.`,
    );
  }
}

export function assertValidCalendarMonth(
  value: number,
): asserts value is CalendarMonth {
  if (!isValidCalendarMonth(value)) {
    throw new Error(
      `Invalid calendar month: ${value}. Expected an integer from 1 to 12.`,
    );
  }
}

export function assertValidFiscalYear(year: number): void {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new Error(
      `Invalid fiscal year: ${year}. Expected an integer from 2000 to 2100.`,
    );
  }
}

export function getCurrentFiscalYear(date: Date = new Date()): number {
  const calendarYear = date.getFullYear();
  const calendarMonth = date.getMonth() + 1;

  return calendarMonth >= 7 ? calendarYear : calendarYear - 1;
}

/**
 * Converts:
 *
 * fiscal year 2026 + index 0 -> July 2026
 * fiscal year 2026 + index 6 -> January 2027
 */
export function getFiscalPeriod(
  fiscalYear: number,
  monthIndex: number,
): FiscalPeriod {
  assertValidFiscalYear(fiscalYear);
  assertValidFiscalMonthIndex(monthIndex);

  const definition = FISCAL_MONTHS[monthIndex];

  const calendarYear = monthIndex <= 5 ? fiscalYear : fiscalYear + 1;

  return {
    fiscalYear,
    monthIndex,
    calendarYear,
    calendarMonth: definition.calendarMonth,
    shortName: definition.shortName,
    longName: definition.longName,
  };
}

export function getFiscalMonthIndexFromCalendarMonth(
  month: number,
): FiscalMonthIndex {
  assertValidCalendarMonth(month);

  if (month >= 7) {
    return (month - 7) as FiscalMonthIndex;
  }

  return (month + 5) as FiscalMonthIndex;
}

export function getFiscalYearFromCalendarDate(
  calendarYear: number,
  calendarMonth: number,
): number {
  assertValidCalendarMonth(calendarMonth);

  return calendarMonth >= 7 ? calendarYear : calendarYear - 1;
}

/**
 * Stable, sortable identifier for one fiscal month inside one fiscal year.
 *
 * Fiscal months are numbered M1..M12 starting at July, so fiscal year 2027
 * month M3 is September 2027. Reports, exports and imports all use this same
 * spelling so a row can be traced back to exactly one period.
 */
export function getFiscalMonthIdentifier(
  fiscalYear: number,
  monthIndex: number,
): string {
  assertValidFiscalYear(fiscalYear);
  assertValidFiscalMonthIndex(monthIndex);

  return `FY${fiscalYear}-M${monthIndex + 1}`;
}

/** Human label combining the identifier with the calendar month name. */
export function getFiscalMonthLabel(
  fiscalYear: number,
  monthIndex: number,
): string {
  const period = getFiscalPeriod(fiscalYear, monthIndex);

  return `${getFiscalMonthIdentifier(fiscalYear, monthIndex)} · ${period.longName} ${period.calendarYear}`;
}

/** First and last fiscal month of a complete fiscal year. */
export function getFiscalYearBounds(fiscalYear: number): {
  first: FiscalMonthIndex;
  last: FiscalMonthIndex;
} {
  assertValidFiscalYear(fiscalYear);

  return {
    first: 0 as FiscalMonthIndex,
    last: 11 as FiscalMonthIndex,
  };
}

export function formatFiscalYearLabel(fiscalYear: number): string {
  assertValidFiscalYear(fiscalYear);

  return `FY${fiscalYear}/${fiscalYear + 1}`;
}

export function fiscalRange(
  startIndex: number,
  endIndex: number,
): FiscalMonthIndex[] {
  assertValidFiscalMonthIndex(startIndex);
  assertValidFiscalMonthIndex(endIndex);

  const result: FiscalMonthIndex[] = [];

  let current = startIndex;

  while (true) {
    result.push(current as FiscalMonthIndex);

    if (current === endIndex) {
      break;
    }

    current = (current + 1) % 12;
  }

  return result;
}

export function getAggregationMethod(
  unitOfMeasure: UnitOfMeasure,
): AggregationMethod {
  if (SUM_UNITS.includes(String(unitOfMeasure) as (typeof SUM_UNITS)[number])) {
    return "SUM";
  }

  if (
    AVERAGE_UNITS.includes(
      String(unitOfMeasure) as (typeof AVERAGE_UNITS)[number],
    )
  ) {
    return "AVERAGE";
  }

  throw new Error(`Unsupported unit of measure: ${String(unitOfMeasure)}`);
}

function normalizeFiscalMonthValues(
  values: readonly FiscalMonthValue[],
): FiscalMonthValue[] {
  const seen = new Set<number>();
  const normalized: FiscalMonthValue[] = [];

  for (const point of values) {
    assertValidFiscalMonthIndex(point.monthIndex);

    if (seen.has(point.monthIndex)) {
      throw new Error(
        `Duplicate value detected for fiscal month index ${point.monthIndex}.`,
      );
    }

    seen.add(point.monthIndex);

    // Null is absence of a measurement; a recorded zero is a real sample.
    if (point.value === null || point.value === undefined) continue;

    const value = toDecimal(point.value);

    if (value.lessThan(ZERO)) {
      throw new Error(`BSC monthly values cannot be negative.`);
    }

    normalized.push({
      monthIndex: point.monthIndex,
      value,
    });
  }

  return normalized;
}

export function aggregateFiscalMonthValues(
  unitOfMeasure: UnitOfMeasure,
  values: readonly FiscalMonthValue[],
  selectedMonthIndexes: readonly FiscalMonthIndex[],
  targetMetricMode: TargetMetricMode = "PERIODIC",
): MonthlyAggregation {
  if (selectedMonthIndexes.length === 0) {
    throw new Error("At least one fiscal month must be selected.");
  }

  const mode = normalizeTargetMetricMode(targetMetricMode);
  const periodicMethod = getAggregationMethod(unitOfMeasure);
  const method: AggregationMethod =
    mode === "CUMULATIVE_YTD"
      ? "SNAPSHOT"
      : mode === "CUMULATIVE_DELTA"
        ? "SUM"
        : periodicMethod;
  const selectedIndexes = metricMonthIndexes(selectedMonthIndexes, mode);
  const selected = new Set<number>(selectedIndexes);

  const normalized = normalizeFiscalMonthValues(values);

  const selectedValues = normalized.filter((point) =>
    selected.has(point.monthIndex),
  );

  const missingMonthIndexes = selectedIndexes.filter(
    (monthIndex) =>
      !selectedValues.some((point) => point.monthIndex === monthIndex),
  );

  let value = ZERO;

  if (method === "SUM" || method === "SNAPSHOT") {
    value = sumDecimals(selectedValues.map((point) => point.value));
  } else if (selectedValues.length > 0) {
    value = sumDecimals(selectedValues.map((point) => point.value)).div(
      selectedValues.length,
    );
  }

  return {
    unitOfMeasure,
    method,
    value,
    sampleCount: selectedValues.length,
    expectedCount: selectedIndexes.length,
    missingCount: missingMonthIndexes.length,
    missingMonthIndexes,
  };
}

/** Cumulative periods always start in July, even for a quarter or one-month filter. */
export function metricMonthIndexes(
  selectedMonthIndexes: readonly FiscalMonthIndex[],
  mode: TargetMetricMode = "PERIODIC",
): FiscalMonthIndex[] {
  mode = normalizeTargetMetricMode(mode);
  if (!selectedMonthIndexes.length)
    throw new Error("At least one fiscal month must be selected.");
  selectedMonthIndexes.forEach(assertValidFiscalMonthIndex);
  const end = Math.max(...selectedMonthIndexes) as FiscalMonthIndex;
  if (mode === "CUMULATIVE_YTD") return [end];
  if (mode === "CUMULATIVE_DELTA")
    return FISCAL_MONTHS.filter((month) => month.index <= end).map(
      (month) => month.index,
    );
  return [...new Set(selectedMonthIndexes)];
}

/** Shared by stored evaluations and the unsaved data-entry preview. */
export function aggregateActivityPeriod(input: {
  unitOfMeasure: UnitOfMeasure;
  targetMetricMode?: TargetMetricMode;
  plans: readonly FiscalMonthValue[];
  actuals: readonly FiscalMonthValue[];
  monthIndexes: readonly FiscalMonthIndex[];
}): {
  plan: MonthlyAggregation;
  actual: MonthlyAggregation;
  actualComplete: boolean;
  requiredActualMonthIndexes: FiscalMonthIndex[];
  missingActualMonthIndexes: FiscalMonthIndex[];
} {
  const mode = normalizeTargetMetricMode(input.targetMetricMode);
  const indexes = metricMonthIndexes(input.monthIndexes, mode);
  const positivePlanMonths = indexes.filter((index) =>
    input.plans.some(
      (point) =>
        point.monthIndex === index && toDecimal(point.value).greaterThan(ZERO),
    ),
  );
  const scoringMonths =
    mode === "PERIODIC" && positivePlanMonths.length
      ? positivePlanMonths
      : indexes;
  const actuals = input.actuals.filter(
    (point) => point.value !== null && point.value !== undefined,
  );
  const plan = aggregateFiscalMonthValues(
    input.unitOfMeasure,
    input.plans,
    scoringMonths,
    mode,
  );
  const actual = aggregateFiscalMonthValues(
    input.unitOfMeasure,
    actuals,
    scoringMonths,
    mode,
  );
  const requiredActualMonthIndexes = positivePlanMonths;
  const missingActualMonthIndexes = requiredActualMonthIndexes.filter(
    (index) => !actuals.some((point) => point.monthIndex === index),
  );
  return {
    plan,
    actual,
    actualComplete: missingActualMonthIndexes.length === 0,
    requiredActualMonthIndexes,
    missingActualMonthIndexes,
  };
}

/**
 * Narrows a selected month window to the months an activity is actually
 * planned for.
 *
 * A month the activity was never planned for is not a month of zero
 * performance, so it must not take part in scoring: a missing month is summed
 * as a zero and would dilute the plan, while an actual entered in an unplanned
 * month would count toward achievement the plan never asked for. Plan and
 * actual are therefore aggregated over exactly these months.
 *
 * Only a positive planned value counts as planned, which mirrors the
 * activity-level rule that a plan of zero is NO_PLAN rather than a target of
 * zero. An activity with no planned month anywhere in the window is left on
 * the full selection, so it still reports NO_PLAN through the ordinary path
 * instead of being handed an empty window.
 */
export function plannedScoringMonths(
  plans: readonly MonthlyPlanPoint[],
  selectedMonthIndexes: readonly FiscalMonthIndex[],
): FiscalMonthIndex[] {
  const selected = new Set<number>(selectedMonthIndexes);
  const plannedMonths = new Set<number>();

  for (const plan of plans) {
    if (
      selected.has(plan.monthIndex) &&
      toDecimal(plan.plannedValue).greaterThan(ZERO)
    ) {
      plannedMonths.add(plan.monthIndex);
    }
  }

  if (plannedMonths.size === 0) {
    return [...selectedMonthIndexes];
  }

  return selectedMonthIndexes.filter((monthIndex) =>
    plannedMonths.has(monthIndex),
  );
}

export function aggregateMonthlyPlans(
  fiscalYear: number,
  unitOfMeasure: UnitOfMeasure,
  plans: readonly MonthlyPlanPoint[],
  selectedMonthIndexes: readonly FiscalMonthIndex[],
  targetMetricMode: TargetMetricMode = "PERIODIC",
): MonthlyAggregation {
  assertValidFiscalYear(fiscalYear);

  const fiscalValues: FiscalMonthValue[] = plans.map((plan) => {
    if (plan.year !== fiscalYear) {
      throw new Error(
        `Monthly plan year ${plan.year} does not belong to fiscal year ${fiscalYear}.`,
      );
    }

    assertValidFiscalMonthIndex(plan.monthIndex);

    return {
      monthIndex: plan.monthIndex,
      value: plan.plannedValue,
    };
  });

  return aggregateFiscalMonthValues(
    unitOfMeasure,
    fiscalValues,
    selectedMonthIndexes,
    targetMetricMode,
  );
}

export function aggregateMonthlyActuals(
  fiscalYear: number,
  unitOfMeasure: UnitOfMeasure,
  actuals: readonly MonthlyActualPoint[],
  selectedMonthIndexes: readonly FiscalMonthIndex[],
  targetMetricMode: TargetMetricMode = "PERIODIC",
): MonthlyAggregation {
  assertValidFiscalYear(fiscalYear);

  const fiscalValues: FiscalMonthValue[] = actuals.map((actual) => {
    assertValidCalendarMonth(actual.month);

    const derivedFiscalYear = getFiscalYearFromCalendarDate(
      actual.year,
      actual.month,
    );

    if (derivedFiscalYear !== fiscalYear) {
      throw new Error(
        `Monthly actual ${actual.year}-${String(actual.month).padStart(2, "0")} does not belong to fiscal year ${fiscalYear}.`,
      );
    }

    return {
      monthIndex: getFiscalMonthIndexFromCalendarMonth(actual.month),
      value: actual.actualValue,
    };
  });

  return aggregateFiscalMonthValues(
    unitOfMeasure,
    fiscalValues,
    selectedMonthIndexes,
    targetMetricMode,
  );
}

/**
 * Activity achievement, respecting the indicator's measurement direction.
 *
 * Higher is better (the historical default):
 *
 *   Raw Achievement %      = Actual / Plan * 100
 *   Reported Achievement % = min(Raw Achievement %, 100)
 *
 * Lower is better (cost, downtime, waste):
 *
 *   Raw Achievement %      = Plan / Actual * 100
 *   Reported Achievement % = min(Raw Achievement %, 100)
 *
 * In both directions Weighted Score = Reported Achievement % / 100 * Weight.
 *
 * The 100% cap is deliberate and is applied here — in the single authoritative
 * calculation module — so dashboards, reports, exports and imports cannot
 * disagree. Over-achievement is real information, but it is retained only in
 * `rawAchievementPercent`; it must never inflate a reported percentage or push
 * a weighted activity score above the activity's own weight.
 *
 * When Plan = 0 the mathematical result is undefined. We therefore return null
 * and NO_PLAN rather than inventing an infinite or artificial percentage.
 *
 * A lower-is-better indicator with a positive plan and a zero actual is the one
 * case where the ratio itself is infinite: nothing was spent or emitted. The
 * best possible score (100%) is awarded, and `rawAchievementPercent` is null
 * because there is no finite ratio to report — never `Infinity`, which must not
 * reach a score, a report or a CSV cell.
 */
export function calculateActivityPerformance(
  input: ActivityPerformanceInput,
): ActivityPerformanceResult {
  const direction = input.direction ?? DEFAULT_MEASUREMENT_DIRECTION;
  getAggregationMethod(input.unitOfMeasure);
  if (!isMeasurementDirection(direction))
    throw new Error("Unsupported measurement direction.");
  const plan = toDecimal(input.plan);
  const actual = toDecimal(input.actual);
  const weight = validateWeight(input.weight, "Activity weight");

  if (plan.lessThan(ZERO) || actual.lessThan(ZERO)) {
    throw new Error("Plan and actual values cannot be negative.");
  }

  if (plan.isZero()) {
    return {
      direction,
      plan,
      actual,
      weight,
      rawAchievementPercent: null,
      achievementPercent: null,
      weightedScore: ZERO,
      status: "NO_PLAN",
    };
  }

  if (
    input.actual === null ||
    input.actual === undefined ||
    input.actualComplete === false
  ) {
    return {
      direction,
      plan,
      actual,
      weight,
      rawAchievementPercent: null,
      achievementPercent: ZERO,
      weightedScore: ZERO,
      status: "RED",
    };
  }

  if (direction === "LOWER_IS_BETTER" && actual.isZero()) {
    return {
      direction,
      plan,
      actual,
      weight,
      // Plan / 0 is infinite; the capped score is what the methodology asks
      // for, but a non-finite raw ratio is never produced or persisted.
      rawAchievementPercent: null,
      achievementPercent: HUNDRED,
      weightedScore: weight,
      status: getPerformanceStatus(HUNDRED),
    };
  }

  const rawAchievementPercent =
    direction === "LOWER_IS_BETTER"
      ? plan.div(actual).mul(HUNDRED)
      : actual.div(plan).mul(HUNDRED);

  const achievementPercent = Decimal.min(rawAchievementPercent, HUNDRED);

  const weightedScore = achievementPercent.div(HUNDRED).mul(weight);

  return {
    direction,
    plan,
    actual,
    weight,
    rawAchievementPercent,
    achievementPercent,
    weightedScore,
    status: getPerformanceStatus(achievementPercent),
  };
}

export function getPerformanceStatus(
  achievementPercent: DecimalInput | null,
): PerformanceStatus {
  if (achievementPercent === null) {
    return "NO_PLAN";
  }

  const achievement = toDecimal(achievementPercent);

  if (achievement.greaterThanOrEqualTo(PERFORMANCE_THRESHOLDS.GREEN)) {
    return "GREEN";
  }

  if (achievement.greaterThanOrEqualTo(PERFORMANCE_THRESHOLDS.YELLOW)) {
    return "YELLOW";
  }

  return "RED";
}

/**
 * Combines sibling figures into one 0–100 score.
 *
 * A sibling with no plan has no measurable performance. Treating it as a zero
 * would punish a scorecard for being unplanned rather than for performing
 * badly, so it is left out and the remaining siblings are renormalised over
 * their own weights — the score answers "how well did the planned work go",
 * not "how much of the work was planned".
 *
 * In the ordinary case every sibling is planned, their weights already total
 * 100 and `includedWeight / 100` is exactly 1, so this reduces to the plain sum
 * of weighted scores that the BSC methodology defines.
 */
function combineChildScores(
  children: readonly {
    weight: Decimal;
    weightedScore: Decimal;
    hasPlan: boolean;
  }[],
): { score: Decimal; hasPlan: boolean } {
  const scored = children.filter((child) => child.hasPlan);

  if (scored.length === 0) {
    return { score: ZERO, hasPlan: false };
  }

  const includedWeight = sumDecimals(scored.map((child) => child.weight));

  // Every planned sibling carries zero weight, so nothing can be measured.
  // `assertWeightsSumTo100` has already guaranteed the weights across all
  // siblings total 100, which means the unplanned ones carry all of it.
  if (includedWeight.isZero()) {
    return { score: ZERO, hasPlan: false };
  }

  const includedScore = sumDecimals(scored.map((child) => child.weightedScore));

  return {
    score: includedScore.div(includedWeight.div(HUNDRED)),
    hasPlan: true,
  };
}

/**
 * Objective calculation:
 *
 * Activity Weighted Score =
 *     Achievement / 100 * Activity Weight
 *
 * Objective Score =
 *     SUM(Activity Weighted Scores)
 *
 * Objective Contribution to Perspective =
 *     Objective Score / 100 * Objective Weight
 *
 * The last step is essential. Without it, the prototype's
 * Objective Weight has no effect on the final score.
 *
 * Activities with no plan are excluded from the sum and the remaining activity
 * weights are renormalised — see `combineChildScores`.
 */
export function calculateObjectiveScore(
  input: ObjectiveScoreInput,
): ObjectiveScoreResult {
  const weight = validateWeight(input.weight, "Objective weight");

  assertWeightsSumTo100(
    input.activities.map((activity) => activity.weight),
    "Activity",
  );

  const activities = input.activities.map(calculateActivityPerformance);

  // The weight rule across *all* activities is a structural property of the
  // scorecard and is checked above regardless of which ones carry a plan.
  const { score, hasPlan } = combineChildScores(
    activities.map((activity) => ({
      weight: activity.weight,
      weightedScore: activity.weightedScore,
      hasPlan: activity.status !== "NO_PLAN",
    })),
  );

  const weightedScore = score.div(HUNDRED).mul(weight);

  return {
    name: input.name,
    weight,
    score,
    weightedScore,
    hasPlan,
    activities,
  };
}

export function calculatePerspectiveScore(
  input: PerspectiveScoreInput,
): PerspectiveScoreResult {
  const weight = validateWeight(input.weight, "Perspective weight");

  assertWeightsSumTo100(
    input.objectives.map((objective) => objective.weight),
    "Objective",
  );

  const objectives = input.objectives.map(calculateObjectiveScore);

  const { score, hasPlan } = combineChildScores(objectives);

  const weightedScore = score.div(HUNDRED).mul(weight);

  return {
    name: input.name,
    weight,
    score,
    weightedScore,
    hasPlan,
    objectives,
  };
}

export function calculateScorecard(
  input: ScorecardCalculationInput,
): ScorecardCalculationResult {
  assertWeightsSumTo100(
    input.perspectives.map((perspective) => perspective.weight),
    "Perspective",
  );

  const perspectives = input.perspectives.map(calculatePerspectiveScore);

  const { score, hasPlan } = combineChildScores(perspectives);

  return {
    score,
    hasPlan,
    perspectives,
  };
}
