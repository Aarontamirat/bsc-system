import assert from "node:assert/strict";

import {
  calculateActivityPerformance,
  toDecimal,
  calculateObjectiveScore,
  calculatePerspectiveScore,
  calculateScorecard,
  aggregateFiscalMonthValues,
  aggregateActivityPeriod,
  aggregateMonthlyActuals,
  aggregateMonthlyPlans,
  fiscalRange,
  getFiscalMonthIndexFromCalendarMonth,
  getFiscalMonthIdentifier,
  getFiscalMonthLabel,
  getFiscalPeriod,
  getFiscalYearFromCalendarDate,
  getPerformanceStatus,
  isDraftWeightTotalValid,
  isFinalWeightTotalValid,
  plannedScoringMonths,
} from "../src/lib/bsc-calculations";
import { parseMeasurementDirection } from "../src/lib/measurement";

const PERCENT = "PERCENT" as const;
const COUNT = "COUNT" as const;
const ETB = "ETB" as const;
const NUMBER = "NUMBER" as const;

function assertDecimalEqual(
  actual: { toString(): string },
  expected: string,
  message: string,
): void {
  assert.equal(actual.toString(), expected, message);
}

/**
 * Fiscal mapping
 */
{
  const july2026 = getFiscalPeriod(2026, 0);

  assert.equal(july2026.calendarYear, 2026);
  assert.equal(july2026.calendarMonth, 7);
  assert.equal(july2026.longName, "July");

  const january2027 = getFiscalPeriod(2026, 6);

  assert.equal(january2027.calendarYear, 2027);
  assert.equal(january2027.calendarMonth, 1);
  assert.equal(january2027.longName, "January");

  assert.equal(getFiscalMonthIndexFromCalendarMonth(7), 0);

  assert.equal(getFiscalMonthIndexFromCalendarMonth(1), 6);

  assert.equal(getFiscalYearFromCalendarDate(2027, 1), 2026);

  assert.equal(getFiscalYearFromCalendarDate(2026, 7), 2026);
}

/**
 * Fiscal ranges
 */
{
  assert.deepEqual(fiscalRange(0, 2), [0, 1, 2]);

  assert.deepEqual(fiscalRange(10, 1), [10, 11, 0, 1]);
}

/**
 * Percentage average
 */
{
  const result = aggregateFiscalMonthValues(
    PERCENT,
    [
      { monthIndex: 0, value: "80" },
      { monthIndex: 1, value: "90" },
      { monthIndex: 2, value: "100" },
    ],
    [0, 1, 2],
  );

  assert.equal(result.method, "AVERAGE");

  assertDecimalEqual(result.value, "90", "Percentage average should equal 90.");

  assert.equal(result.sampleCount, 3);
  assert.equal(result.missingCount, 0);
}

/**
 * Sum unit
 */
{
  const result = aggregateFiscalMonthValues(
    COUNT,
    [
      { monthIndex: 0, value: "10" },
      { monthIndex: 1, value: "15" },
      { monthIndex: 2, value: "20" },
    ],
    [0, 1, 2],
  );

  assert.equal(result.method, "SUM");

  assertDecimalEqual(result.value, "45", "Count aggregation should equal 45.");
}

/**
 * Missing-month detection
 */
{
  const result = aggregateFiscalMonthValues(
    COUNT,
    [
      { monthIndex: 0, value: "10" },
      { monthIndex: 2, value: "30" },
    ],
    [0, 1, 2],
  );

  assert.equal(result.sampleCount, 2);
  assert.equal(result.expectedCount, 3);
  assert.equal(result.missingCount, 1);
  assert.deepEqual(result.missingMonthIndexes, [1]);

  assertDecimalEqual(
    result.value,
    "40",
    "Available count values should sum to 40.",
  );
}

/**
 * Activity calculation
 *
 * Plan = 100
 * Actual = 120
 * Raw achievement = 120%
 * Reported achievement = 100%  (capped)
 * Weight = 25%
 * Weighted score = 25
 */
{
  const result = calculateActivityPerformance({
    unitOfMeasure: COUNT,
    weight: "25",
    plan: "100",
    actual: "120",
  });

  assertDecimalEqual(
    result.rawAchievementPercent!,
    "120",
    "Raw achievement should equal 120%.",
  );

  assertDecimalEqual(
    result.achievementPercent!,
    "100",
    "Reported achievement must be capped at 100%.",
  );

  assertDecimalEqual(
    result.weightedScore,
    "25",
    "Capped weighted score should equal the activity weight.",
  );

  assert.equal(result.status, "GREEN");
}

/**
 * Achievement cap — specification worked example
 *
 * Plan = 80, Actual = 90, Weight = 10
 * Raw achievement = 112.5%
 * Reported achievement = 100%
 * Weighted score = 10
 *
 * The cap must never leak into the weighted score: no activity may contribute
 * more than its own weight, otherwise a scorecard could report over 100.
 */
{
  const result = calculateActivityPerformance({
    unitOfMeasure: PERCENT,
    weight: "10",
    plan: "80",
    actual: "90",
  });

  assertDecimalEqual(
    result.rawAchievementPercent!,
    "112.5",
    "Raw achievement should be preserved for diagnostics.",
  );

  assertDecimalEqual(
    result.achievementPercent!,
    "100",
    "Reported achievement should be capped at 100%.",
  );

  assertDecimalEqual(
    result.weightedScore,
    "10",
    "Weighted score should equal 10.",
  );
}

/**
 * Achievement cap inside a full scorecard
 *
 * Perspective weight 100, objective weight 100, activity weight 100.
 * The activity over-delivers threefold, so the scorecard must still report
 * exactly 100 — not 300.
 */
{
  const result = calculateScorecard({
    perspectives: [
      {
        name: "Operations",
        weight: "100",
        objectives: [
          {
            weight: "100",
            activities: [
              {
                unitOfMeasure: COUNT,
                weight: "100",
                plan: "50",
                actual: "150",
              },
            ],
          },
        ],
      },
    ],
  });

  assertDecimalEqual(
    result.score,
    "100",
    "A capped scorecard can never exceed 100.",
  );
}

/**
 * Measurement direction — parsing the workbook's free text
 *
 * The importer accepts the spellings people type, but never guesses: anything
 * unrecognised returns null so the row can be reported.
 */
{
  assert.equal(parseMeasurementDirection("Higher is better"), "HIGHER_IS_BETTER");
  assert.equal(parseMeasurementDirection("  LOWER   IS   BETTER "), "LOWER_IS_BETTER");
  assert.equal(parseMeasurementDirection("higher_is_better"), "HIGHER_IS_BETTER");
  assert.equal(parseMeasurementDirection("Lower"), "LOWER_IS_BETTER");
  assert.equal(parseMeasurementDirection("↓"), "LOWER_IS_BETTER");
  assert.equal(parseMeasurementDirection("↑"), "HIGHER_IS_BETTER");
  assert.equal(parseMeasurementDirection(""), null);
  assert.equal(parseMeasurementDirection(null), null);
  assert.equal(parseMeasurementDirection("sideways"), null);
}

/**
 * Measurement direction — lower is better
 *
 * Plan = 100, Actual = 80 (cost below plan), Weight = 10
 * Raw achievement = 100 / 80 * 100 = 125%
 * Reported achievement = 100% (capped)
 * Weighted score = 10
 *
 * Spending less than planned must never be punished, and the cap keeps a
 * single activity from contributing more than its own weight.
 */
{
  const result = calculateActivityPerformance({
    unitOfMeasure: ETB,
    weight: "10",
    plan: "100",
    actual: "80",
    direction: "LOWER_IS_BETTER",
  });

  assert.equal(result.direction, "LOWER_IS_BETTER");
  assertDecimalEqual(
    result.rawAchievementPercent!,
    "125",
    "Lower-is-better raw achievement should be plan / actual.",
  );
  assertDecimalEqual(
    result.achievementPercent!,
    "100",
    "Over-delivery on a cost indicator should be capped at 100.",
  );
  assertDecimalEqual(result.weightedScore, "10", "Weighted score should be 10.");
  assert.equal(result.status, "GREEN");
}

/**
 * Measurement direction — lower is better, actual above plan
 *
 * Plan = 100, Actual = 200, Weight = 10
 * Raw achievement = 50%
 * Reported achievement = 50%
 * Weighted score = 5
 */
{
  const result = calculateActivityPerformance({
    unitOfMeasure: ETB,
    weight: "10",
    plan: "100",
    actual: "200",
    direction: "LOWER_IS_BETTER",
  });

  assertDecimalEqual(
    result.rawAchievementPercent!,
    "50",
    "Spending twice the plan should score 50%.",
  );
  assertDecimalEqual(
    result.achievementPercent!,
    "50",
    "A below-target cost result is not capped upward.",
  );
  assertDecimalEqual(result.weightedScore, "5", "Weighted score should be 5.");
  assert.equal(result.status, "RED");
}

/**
 * Measurement direction — lower is better with a zero actual
 *
 * Plan = 100, Actual = 0. Plan / 0 has no finite ratio, but nothing spent or
 * emitted is the best possible outcome, so the reported score is 100%. The raw
 * ratio stays null: Infinity must never reach a score, a report or a CSV cell.
 */
{
  const result = calculateActivityPerformance({
    unitOfMeasure: ETB,
    weight: "10",
    plan: "100",
    actual: "0",
    direction: "LOWER_IS_BETTER",
  });

  assert.equal(
    result.rawAchievementPercent,
    null,
    "A zero actual must never produce a raw Infinity ratio.",
  );
  assertDecimalEqual(
    result.achievementPercent!,
    "100",
    "Zero cost against a positive plan is full achievement.",
  );
  assertDecimalEqual(result.weightedScore, "10", "Weighted score should be 10.");
  assert.ok(Number.isFinite(result.weightedScore.toNumber()));
}

/**
 * Measurement direction — decimals are preserved, not rounded early
 *
 * Plan = 2.5, Actual = 2, Weight = 25
 * Raw achievement = 2.5 / 2 * 100 = 125%, capped to 100; weighted score 25.
 */
{
  const result = calculateActivityPerformance({
    unitOfMeasure: NUMBER,
    weight: "25",
    plan: "2.5",
    actual: "2",
    direction: "LOWER_IS_BETTER",
  });

  assertDecimalEqual(
    result.rawAchievementPercent!,
    "125",
    "Decimal plans must not be rounded before scoring.",
  );
  assertDecimalEqual(result.weightedScore, "25", "Weighted score should be 25.");
}

/**
 * Measurement direction — no plan and missing actual
 *
 * Plan = 0 has no defined achievement in either direction and must report
 * NO_PLAN rather than 0% or Infinity. A missing (null) actual is read as zero:
 * for a lower-is-better cost indicator that is the best possible result, while
 * for a higher-is-better indicator it scores 0.
 */
{
  const noPlanLower = calculateActivityPerformance({
    unitOfMeasure: ETB,
    weight: "10",
    plan: "0",
    actual: "5",
    direction: "LOWER_IS_BETTER",
  });

  assert.equal(noPlanLower.status, "NO_PLAN");
  assert.equal(noPlanLower.achievementPercent, null);
  assertDecimalEqual(noPlanLower.weightedScore, "0", "No plan means no score.");

  const missingActualLower = calculateActivityPerformance({
    unitOfMeasure: ETB,
    weight: "10",
    plan: "100",
    actual: null,
    direction: "LOWER_IS_BETTER",
  });

  assertDecimalEqual(
    missingActualLower.achievementPercent!,
    "0",
    "A missing cost actual must not receive credit before it is recorded.",
  );

  const missingActualHigher = calculateActivityPerformance({
    unitOfMeasure: COUNT,
    weight: "10",
    plan: "100",
    actual: null,
  });

  assertDecimalEqual(
    missingActualHigher.achievementPercent!,
    "0",
    "A missing output actual is treated as zero output.",
  );
}

/**
 * Measurement direction — non-finite inputs are refused
 */
{
  assert.throws(
    () =>
      calculateActivityPerformance({
        unitOfMeasure: COUNT,
        weight: "10",
        plan: "100",
        actual: Number.NaN,
      }),
    /finite/i,
    "NaN must be rejected rather than silently scored.",
  );

  assert.throws(
    () =>
      calculateActivityPerformance({
        unitOfMeasure: COUNT,
        weight: "10",
        plan: "100",
        actual: Number.POSITIVE_INFINITY,
      }),
    /finite/i,
    "Infinity must be rejected rather than silently scored.",
  );
}

/**
 * Measurement direction — mixed scorecard
 *
 * A higher-is-better activity at 100% and a lower-is-better activity at 50%,
 * each weighted 50, average to 75.
 */
{
  const result = calculateScorecard({
    perspectives: [
      {
        name: "Mixed",
        weight: "100",
        objectives: [
          {
            weight: "100",
            activities: [
              {
                unitOfMeasure: COUNT,
                weight: "50",
                plan: "100",
                actual: "100",
              },
              {
                unitOfMeasure: ETB,
                weight: "50",
                plan: "100",
                actual: "200",
                direction: "LOWER_IS_BETTER",
              },
            ],
          },
        ],
      },
    ],
  });

  assertDecimalEqual(
    result.score,
    "75",
    "Each activity must be scored in its own direction before combining.",
  );
}

/**
 * ETB aggregation
 *
 * ETB is a monetary unit and behaves exactly like the other additive units:
 * monthly amounts are summed across the fiscal year, never averaged.
 */
{
  const result = aggregateFiscalMonthValues(
    ETB,
    [
      { monthIndex: 0, value: "1250.75" },
      { monthIndex: 1, value: "980.25" },
      { monthIndex: 2, value: "0" },
    ],
    [0, 1, 2],
  );

  assert.equal(result.method, "SUM", "ETB must aggregate by summing.");

  assertDecimalEqual(
    result.value,
    "2231",
    "ETB monthly amounts should sum exactly.",
  );

  assert.equal(result.sampleCount, 3);
}

/**
 * ETB activity scoring
 *
 * Plan 200000 ETB, actual 150000 ETB, weight 30 -> achievement 75%, score 22.5
 */
{
  const result = calculateActivityPerformance({
    unitOfMeasure: ETB,
    weight: "30",
    plan: "200000",
    actual: "150000",
  });

  assertDecimalEqual(
    result.achievementPercent!,
    "75",
    "ETB achievement should equal 75%.",
  );

  assertDecimalEqual(
    result.weightedScore,
    "22.5",
    "ETB weighted score should equal 22.5.",
  );

  assert.equal(result.status, "RED");
}

/**
 * Weight-total rules
 *
 * Draft: a sibling group may total less than 100, but never more.
 * Final:  a sibling group must total exactly 100 within decimal tolerance.
 */
{
  assert.equal(
    isDraftWeightTotalValid("60"),
    true,
    "A draft may allocate less than 100%.",
  );

  assert.equal(
    isDraftWeightTotalValid("100"),
    true,
    "A draft may allocate exactly 100%.",
  );

  assert.equal(
    isDraftWeightTotalValid("100.0001"),
    true,
    "Floating-point noise inside the tolerance is accepted.",
  );

  assert.equal(
    isDraftWeightTotalValid("100.5"),
    false,
    "A draft must never exceed 100%.",
  );

  assert.equal(
    isFinalWeightTotalValid("100"),
    true,
    "A final group totalling 100% is valid.",
  );

  assert.equal(
    isFinalWeightTotalValid("99.9999"),
    true,
    "A final group within the decimal tolerance is valid.",
  );

  assert.equal(
    isFinalWeightTotalValid("99.99"),
    false,
    "A final group must total 100%, not merely round to it.",
  );

  assert.equal(
    isFinalWeightTotalValid("100.01"),
    false,
    "A final group above 100% is invalid.",
  );

  assert.equal(
    isFinalWeightTotalValid("60"),
    false,
    "An incomplete final group is invalid.",
  );
}

/**
 * Fiscal month identifiers used by reports and Excel workbooks
 */
{
  assert.equal(getFiscalMonthIdentifier(2027, 2), "FY2027-M3");

  assert.equal(getFiscalMonthLabel(2026, 0), "FY2026-M1 · July 2026");

  assert.equal(getFiscalMonthLabel(2026, 6), "FY2026-M7 · January 2027");
}

/**
 * Performance bands
 */
{
  assert.equal(getPerformanceStatus("100"), "GREEN");

  assert.equal(getPerformanceStatus("99.9999"), "YELLOW");

  assert.equal(getPerformanceStatus("80"), "YELLOW");

  assert.equal(getPerformanceStatus("79.9999"), "RED");

  assert.equal(getPerformanceStatus(null), "NO_PLAN");
}

/**
 * Objective calculation
 *
 * Two activities:
 *
 * Activity A:
 *   weight 40%
 *   achievement 100%
 *   contribution 40
 *
 * Activity B:
 *   weight 60%
 *   achievement 50%
 *   contribution 30
 *
 * Objective Score = 70
 *
 * Objective Weight = 50%
 *
 * Objective contribution to perspective = 35
 */
{
  const result = calculateObjectiveScore({
    name: "Customer Service Objective",
    weight: "50",
    activities: [
      {
        unitOfMeasure: COUNT,
        weight: "40",
        plan: "100",
        actual: "100",
      },
      {
        unitOfMeasure: COUNT,
        weight: "60",
        plan: "100",
        actual: "50",
      },
    ],
  });

  assertDecimalEqual(
    result.score,
    "70",
    "Objective raw score should equal 70.",
  );

  assertDecimalEqual(
    result.weightedScore,
    "35",
    "Objective weighted contribution should equal 35.",
  );
}

/**
 * Perspective calculation
 */
{
  const result = calculatePerspectiveScore({
    name: "Financial Perspective",
    weight: "50",
    objectives: [
      {
        weight: "50",
        activities: [
          {
            unitOfMeasure: COUNT,
            weight: "100",
            plan: "100",
            actual: "100",
          },
        ],
      },
      {
        weight: "50",
        activities: [
          {
            unitOfMeasure: COUNT,
            weight: "100",
            plan: "100",
            actual: "60",
          },
        ],
      },
    ],
  });

  assertDecimalEqual(result.score, "80", "Perspective score should equal 80.");

  assertDecimalEqual(
    result.weightedScore,
    "40",
    "Perspective contribution should equal 40.",
  );
}

/**
 * Complete scorecard
 *
 * Perspective A:
 *   score = 80
 *   weight = 50
 *   contribution = 40
 *
 * Perspective B:
 *   score = 60
 *   weight = 50
 *   contribution = 30
 *
 * Grand score = 70
 */
{
  const result = calculateScorecard({
    perspectives: [
      {
        name: "Financial",
        weight: "50",
        objectives: [
          {
            weight: "100",
            activities: [
              {
                unitOfMeasure: COUNT,
                weight: "100",
                plan: "100",
                actual: "80",
              },
            ],
          },
        ],
      },
      {
        name: "Customer",
        weight: "50",
        objectives: [
          {
            weight: "100",
            activities: [
              {
                unitOfMeasure: COUNT,
                weight: "100",
                plan: "100",
                actual: "60",
              },
            ],
          },
        ],
      },
    ],
  });

  assertDecimalEqual(result.score, "70", "Overall score should equal 70.");
}

/**
 * Zero-plan handling
 */
{
  const result = calculateActivityPerformance({
    unitOfMeasure: COUNT,
    weight: "100",
    plan: "0",
    actual: "25",
  });

  assert.equal(result.achievementPercent, null);

  assertDecimalEqual(
    result.weightedScore,
    "0",
    "An activity without a plan must not generate a score.",
  );

  assert.equal(result.status, "NO_PLAN");
}

/**
 * Objective excludes an activity that has no plan
 *
 * Activity A: weight 40, achievement 100% -> contribution 40
 * Activity B: weight 20, no plan at all   -> excluded
 * Activity C: weight 40, achievement 50%  -> contribution 20
 *
 * The planned activities carry 80% of the objective's weight between them, so
 * the objective is scored out of those 80 rather than out of 100:
 *
 *   (40 + 20) / 0.8 = 75
 *
 * Summing the contributions blindly would report 60 and punish the objective
 * for work that was never planned.
 */
{
  const result = calculateObjectiveScore({
    name: "Mixed objective",
    weight: "50",
    activities: [
      { unitOfMeasure: COUNT, weight: "40", plan: "100", actual: "100" },
      { unitOfMeasure: COUNT, weight: "20", plan: "0", actual: "0" },
      { unitOfMeasure: COUNT, weight: "40", plan: "100", actual: "50" },
    ],
  });

  assert.equal(result.hasPlan, true, "One planned activity is enough to score.");

  assertDecimalEqual(
    result.score,
    "75",
    "Unplanned activity weights must be renormalised away, not counted as zeros.",
  );

  assertDecimalEqual(
    result.weightedScore,
    "37.5",
    "Objective contribution should scale the renormalised score by its weight.",
  );
}

/**
 * An objective with nothing planned has no score at all.
 */
{
  const result = calculateObjectiveScore({
    name: "Unplanned objective",
    weight: "50",
    activities: [
      { unitOfMeasure: COUNT, weight: "50", plan: "0", actual: "10" },
      { unitOfMeasure: COUNT, weight: "50", plan: "0", actual: "0" },
    ],
  });

  assert.equal(result.hasPlan, false, "Nothing planned means nothing to score.");

  assertDecimalEqual(result.score, "0", "An unmeasurable objective scores zero.");
  assertDecimalEqual(
    result.weightedScore,
    "0",
    "An unmeasurable objective contributes nothing.",
  );
}

/**
 * A planned activity carrying zero weight cannot produce a score on its own.
 */
{
  const result = calculateObjectiveScore({
    name: "Zero-weight survivor",
    weight: "100",
    activities: [
      { unitOfMeasure: COUNT, weight: "100", plan: "0", actual: "0" },
      { unitOfMeasure: COUNT, weight: "0", plan: "100", actual: "50" },
    ],
  });

  assert.equal(
    result.hasPlan,
    false,
    "The only planned activity carries no weight, so nothing can be measured.",
  );

  assertDecimalEqual(result.score, "0", "A zero-weight objective scores zero.");
}

/**
 * Perspective excludes an objective with nothing planned
 *
 * Objective A: weight 60, achievement 80% -> score 80, contribution 48
 * Objective B: weight 40, no plan at all  -> excluded
 *
 *   Perspective score = 48 / 0.6 = 80
 */
{
  const result = calculatePerspectiveScore({
    name: "Partly planned perspective",
    weight: "100",
    objectives: [
      {
        weight: "60",
        activities: [
          { unitOfMeasure: COUNT, weight: "100", plan: "100", actual: "80" },
        ],
      },
      {
        weight: "40",
        activities: [
          { unitOfMeasure: COUNT, weight: "100", plan: "0", actual: "0" },
        ],
      },
    ],
  });

  assert.equal(result.hasPlan, true, "One planned objective is enough to score.");
  assertDecimalEqual(
    result.score,
    "80",
    "An unplanned objective must not drag its perspective down.",
  );
  assertDecimalEqual(
    result.weightedScore,
    "80",
    "Perspective contribution should be the renormalised score at full weight.",
  );
}

/**
 * Scorecard excludes a perspective with nothing planned
 *
 * Perspective A: weight 50, achievement 80% -> contribution 40
 * Perspective B: weight 50, no plan at all  -> excluded
 *
 *   Scorecard score = 40 / 0.5 = 80
 */
{
  const result = calculateScorecard({
    perspectives: [
      {
        name: "Planned",
        weight: "50",
        objectives: [
          {
            weight: "100",
            activities: [
              { unitOfMeasure: COUNT, weight: "100", plan: "100", actual: "80" },
            ],
          },
        ],
      },
      {
        name: "Unplanned",
        weight: "50",
        objectives: [
          {
            weight: "100",
            activities: [
              { unitOfMeasure: COUNT, weight: "100", plan: "0", actual: "0" },
            ],
          },
        ],
      },
    ],
  });

  assert.equal(result.hasPlan, true, "A scorecard scores whatever is planned.");
  assertDecimalEqual(
    result.score,
    "80",
    "An unplanned perspective must not be averaged in as a zero.",
  );
  assert.equal(
    result.perspectives[1]?.hasPlan,
    false,
    "The unplanned perspective must report that it has no plan.",
  );
}

/**
 * A fully planned scorecard is unaffected by renormalisation.
 *
 * This is the guarantees-the-refactor-is-inert case: with every sibling
 * planned the included weights already total 100, so the score must be exactly
 * the plain sum of weighted scores that the methodology defines.
 */
{
  const result = calculateScorecard({
    perspectives: [
      {
        name: "Financial",
        weight: "60",
        objectives: [
          {
            weight: "40",
            activities: [
              { unitOfMeasure: COUNT, weight: "70", plan: "100", actual: "100" },
              { unitOfMeasure: COUNT, weight: "30", plan: "100", actual: "50" },
            ],
          },
          {
            weight: "60",
            activities: [
              { unitOfMeasure: COUNT, weight: "100", plan: "200", actual: "150" },
            ],
          },
        ],
      },
      {
        name: "Customer",
        weight: "40",
        objectives: [
          {
            weight: "100",
            activities: [
              { unitOfMeasure: PERCENT, weight: "100", plan: "90", actual: "90" },
            ],
          },
        ],
      },
    ],
  });

  // Objective 1: 70 + 15 = 85   Objective 2: 75
  // Perspective: 85 * 0.4 + 75 * 0.6 = 34 + 45 = 79
  // Scorecard:   79 * 0.6 + 100 * 0.4 = 47.4 + 40 = 87.4
  assertDecimalEqual(
    result.score,
    "87.4",
    "A fully planned scorecard must score exactly as it did before.",
  );
}

/**
 * Planned-month selection
 *
 * Only months the activity is actually planned for take part in scoring, so an
 * actual entered in an unplanned month cannot inflate achievement and an
 * unplanned month cannot dilute an additive plan.
 */
{
  const plans = [
    { year: 2026, monthIndex: 0, plannedValue: "100" },
    { year: 2026, monthIndex: 1, plannedValue: "100" },
    { year: 2026, monthIndex: 2, plannedValue: "0" },
  ];

  assert.deepEqual(
    plannedScoringMonths(plans, [0, 1, 2, 3, 4, 5]),
    [0, 1],
    "Only the months with a positive plan may score.",
  );

  assert.deepEqual(
    plannedScoringMonths(plans, [0, 1]),
    [0, 1],
    "A fully planned window is returned unchanged.",
  );

  assert.deepEqual(
    plannedScoringMonths(plans, [3, 4]),
    [3, 4],
    "An activity with no plan in the window keeps the full selection so it still reports NO_PLAN.",
  );

  assert.deepEqual(
    plannedScoringMonths([], [0, 1, 2]),
    [0, 1, 2],
    "An activity with no plan rows at all keeps the full selection.",
  );

  assert.deepEqual(
    plannedScoringMonths(
      [{ year: 2026, monthIndex: 5, plannedValue: "50" }],
      [0, 1],
    ),
    [0, 1],
    "A plan outside the selected window does not widen it.",
  );

  // The rule applied end to end: an ETB activity planned for July only, with
  // an actual also entered in August. Scoring over the unplanned month would
  // report 150% achievement; restricted to the planned month it is 100%.
  const restricted = plannedScoringMonths(
    [{ year: 2026, monthIndex: 0, plannedValue: "1000" }],
    [0, 1],
  );

  const plan = aggregateFiscalMonthValues(
    ETB,
    [{ monthIndex: 0, value: "1000" }],
    restricted,
  );

  const actual = aggregateFiscalMonthValues(
    ETB,
    [
      { monthIndex: 0, value: "1000" },
      { monthIndex: 1, value: "500" },
    ],
    restricted,
  );

  assertDecimalEqual(plan.value, "1000", "The plan covers the planned month.");
  assertDecimalEqual(
    actual.value,
    "1000",
    "An actual in an unplanned month must not count toward achievement.",
  );

  const performance = calculateActivityPerformance({
    unitOfMeasure: ETB,
    weight: "100",
    plan: plan.value,
    actual: actual.value,
  });

  assertDecimalEqual(
    performance.achievementPercent!,
    "100",
    "Achievement must be measured against the planned months only.",
  );
}

// All accepted decimal representations must reject non-finite input.
for (const invalid of [NaN, Infinity, -Infinity, "NaN", "Infinity", "-Infinity"]) {
  assert.throws(() => toDecimal(invalid), /finite/);
}
assert.equal(toDecimal(null).toNumber(), 0);
assert.equal(toDecimal("0").toNumber(), 0);

for (const direction of ["HIGHER_IS_BETTER", "LOWER_IS_BETTER"] as const) {
  const incomplete = calculateActivityPerformance({
    unitOfMeasure: COUNT,
    weight: 50,
    plan: 100,
    actual: 80,
    actualComplete: false,
    direction,
  });
  assertDecimalEqual(incomplete.weightedScore, "0", "Incomplete planned-period actuals cannot receive credit.");
}

// Cumulative snapshots compare the endpoint; monthly deltas include July even
// when the visible filter is only September or a later quarter.
{
  const snapshots = aggregateActivityPeriod({
    unitOfMeasure: ETB, targetMetricMode: "CUMULATIVE_YTD", monthIndexes: [2],
    plans: [{ monthIndex: 0, value: 100 }, { monthIndex: 1, value: 200 }, { monthIndex: 2, value: 300 }, { monthIndex: 3, value: 400 }],
    actuals: [{ monthIndex: 0, value: 80 }, { monthIndex: 1, value: 180 }, { monthIndex: 2, value: 240 }, { monthIndex: 3, value: 400 }],
  });
  assertDecimalEqual(snapshots.plan.value, "300", "YTD plans use the selected month's snapshot.");
  assertDecimalEqual(snapshots.actual.value, "240", "YTD actuals are never double-counted.");
  assert.equal(snapshots.actualComplete, true);
  assertDecimalEqual(calculateActivityPerformance({ unitOfMeasure: ETB, weight: 100, plan: snapshots.plan.value, actual: snapshots.actual.value }).achievementPercent!, "80", "Cumulative actual versus target.");
  const missingSnapshot = aggregateActivityPeriod({ unitOfMeasure: COUNT, targetMetricMode: "CUMULATIVE_YTD", monthIndexes: [2], plans: [{ monthIndex: 2, value: 300 }], actuals: [{ monthIndex: 1, value: 250 }] });
  assert.equal(missingSnapshot.actualComplete, false, "An earlier actual cannot substitute for a missing endpoint.");
  assert.deepEqual(missingSnapshot.missingActualMonthIndexes, [2]);
  const deltas = aggregateActivityPeriod({
    unitOfMeasure: PERCENT, targetMetricMode: "CUMULATIVE_DELTA", monthIndexes: [2],
    plans: [{ monthIndex: 0, value: "10.1" }, { monthIndex: 1, value: "20.2" }, { monthIndex: 2, value: "30.3" }, { monthIndex: 3, value: 90 }],
    actuals: [{ monthIndex: 0, value: "8.08" }, { monthIndex: 1, value: "16.16" }, { monthIndex: 2, value: "24.24" }, { monthIndex: 3, value: 90 }],
  });
  assertDecimalEqual(deltas.plan.value, "60.6", "Cumulative percentages accumulate increments.");
  assertDecimalEqual(deltas.actual.value, "48.48", "Cumulative sums use Decimal arithmetic.");
  assertDecimalEqual(calculateActivityPerformance({ unitOfMeasure: PERCENT, weight: 100, plan: deltas.plan.value, actual: deltas.actual.value }).achievementPercent!, "80", "Delta inputs match YTD running-total performance.");
  assert.deepEqual(deltas.requiredActualMonthIndexes, [0, 1, 2]);
  const incomplete = aggregateActivityPeriod({ unitOfMeasure: ETB, targetMetricMode: "CUMULATIVE_DELTA", monthIndexes: [2], plans: [{ monthIndex: 0, value: 100 }, { monthIndex: 2, value: 100 }], actuals: [{ monthIndex: 2, value: 0 }] });
  assert.equal(incomplete.actualComplete, false);
  assertDecimalEqual(calculateActivityPerformance({ unitOfMeasure: ETB, weight: 100, plan: incomplete.plan.value, actual: incomplete.actual.value, actualComplete: incomplete.actualComplete, direction: "LOWER_IS_BETTER" }).achievementPercent!, "0", "A missing earlier increment cannot earn lower-is-better credit.");
  const zeroPlanMonth = aggregateActivityPeriod({ unitOfMeasure: COUNT, targetMetricMode: "CUMULATIVE_DELTA", monthIndexes: [1], plans: [{ monthIndex: 0, value: 100 }, { monthIndex: 1, value: 0 }], actuals: [{ monthIndex: 0, value: 80 }, { monthIndex: 1, value: 20 }] });
  assertDecimalEqual(zeroPlanMonth.actual.value, "100", "Recorded increments count toward YTD even in a month with no new target.");
  const periodic = aggregateActivityPeriod({ unitOfMeasure: PERCENT, monthIndexes: [0, 1], plans: [{ monthIndex: 0, value: 60 }, { monthIndex: 1, value: 80 }], actuals: [{ monthIndex: 0, value: 30 }, { monthIndex: 1, value: 50 }] });
  assertDecimalEqual(periodic.plan.value, "70", "Existing periodic percentage averaging is preserved.");
  assertDecimalEqual(periodic.actual.value, "40", "Existing periodic actual averaging is preserved.");
  const fiscalActual = aggregateMonthlyActuals(2026, COUNT, [{ year: 2026, month: 7, actualValue: 10 }, { year: 2027, month: 1, actualValue: 20 }], [6], "CUMULATIVE_DELTA");
  assertDecimalEqual(fiscalActual.value, "30", "YTD includes July through January across the calendar-year boundary.");
  const fiscalTarget = aggregateMonthlyPlans(2026, COUNT, [{ year: 2026, monthIndex: 0, plannedValue: 10 }, { year: 2026, monthIndex: 6, plannedValue: 60 }], [6], "CUMULATIVE_YTD");
  assertDecimalEqual(fiscalTarget.value, "60", "Plan fiscal-year keys remain consistent for YTD.");
  assert.throws(() => aggregateMonthlyActuals(2026, COUNT, [{ year: 2025, month: 7, actualValue: 10 }], [0], "CUMULATIVE_DELTA"), /does not belong/);
}
console.log("BSC calculation verification completed successfully, including cumulative YTD snapshots and deltas.");
