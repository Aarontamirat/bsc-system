import "dotenv/config";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import Decimal from "decimal.js";
import {
  aggregateActivityPeriod, aggregateFiscalMonthValues, aggregateMonthlyActuals, aggregateMonthlyPlans,
  calculateActivityPerformance, calculateScorecard, getFiscalPeriod, getFiscalYearFromCalendarDate,
  getFiscalMonthIndexFromCalendarMonth, metricMonthIndexes, toDecimal,
  type FiscalMonthIndex, type ScorecardCalculationInput,
} from "../src/lib/bsc-calculations";
import { UNIT_OF_MEASURE_VALUES } from "../src/lib/units";
import { TARGET_METRIC_MODES } from "../src/lib/target-metric";
import * as oracle from "./calculation-audit-oracle";

const Exact = Decimal.clone({ precision: 80 });
const failures: { name: string; error: string }[] = [];
let cases = 0, failureCount = 0;
function check(name: string, fn: () => void) {
  cases++;
  try { fn(); } catch (error) { failureCount++; if (failures.length < 30) failures.push({ name, error: String(error) }); }
}
function equalDecimal(actual: { toString(): string }, expected: oracle.Fraction, message: string) {
  const value = new Exact(actual.toString());
  const reference = new Exact(oracle.decimalText(expected));
  const tolerance = Exact.max(reference.abs(), 1).mul("1e-28");
  assert(value.minus(reference).abs().lte(tolerance), `${message}: ${value} != ${reference}`);
}
const months = Array.from({ length: 12 }, (_, i) => i as FiscalMonthIndex);
const periods = months.flatMap(start => months.filter(end => end >= start).map(end => months.slice(start, end + 1)));
const patterns = ["complete", "missing-first", "missing-end", "all-missing", "zero-actuals", "no-plan", "sparse", "unplanned-actuals", "overachievement", "unequal", "smallest", "largest"];
function series(mode: oracle.Mode, pattern: string): oracle.Series {
  let plans: (string | null)[] = months.map(i => oracle.fixed4(BigInt((i + 1) * 12345)));
  let actuals: (string | null)[] = plans.map(value => oracle.fixed4(BigInt(value!.replace(".", "")) * BigInt("8") / BigInt("10")));
  if (pattern === "smallest") { plans = months.map(() => "0.0001"); actuals = [...plans]; }
  if (pattern === "largest") { plans = months.map(() => "99999999999999.9999"); actuals = months.map(() => "79999999999999.9999"); }
  if (pattern === "no-plan") plans = months.map(i => i % 2 ? null : "0");
  if (pattern === "sparse" || pattern === "unplanned-actuals") {
    plans = plans.map((value, i) => i % 3 ? (i % 2 ? "0" : null) : value);
    if (pattern === "unplanned-actuals") actuals = actuals.map((value, i) => i % 3 ? "999999" : value);
  }
  if (pattern === "unequal") actuals = months.map(i => oracle.fixed4(BigInt((12 - i) * 2719)));
  if (pattern === "overachievement") actuals = plans.map(value => value === null ? "0" : oracle.fixed4(BigInt(value.replace(".", "")) * BigInt("2")));
  if (mode === "CUMULATIVE_YTD") {
    const running = (values: (string | null)[]) => { let total = BigInt("0"); return values.map(value => { total += BigInt((value ?? "0").includes(".") ? (value ?? "0").replace(".", "").padEnd((value ?? "0").split(".")[0].length + 4, "0") : (value ?? "0") + "0000"); return oracle.fixed4(total); }); };
    plans = running(plans); actuals = running(actuals);
  }
  if (pattern === "missing-first") actuals[0] = null;
  if (pattern === "missing-end") actuals[11] = null;
  if (pattern === "all-missing") actuals = months.map(() => null);
  if (pattern === "zero-actuals") actuals = months.map(() => "0");
  return { plans, actuals };
}
const started = Date.now();
for (const unit of UNIT_OF_MEASURE_VALUES) for (const mode of TARGET_METRIC_MODES) for (const pattern of patterns) {
  const data = series(mode, pattern);
  for (const period of periods) for (const direction of ["HIGHER_IS_BETTER", "LOWER_IS_BETTER"] as const) {
    check(`${unit}/${mode}/${pattern}/${direction}/${period[0]}-${period.at(-1)}`, () => {
      const expected = oracle.activity(data, unit, mode, direction, period, "37.1256");
      const actual = aggregateActivityPeriod({ unitOfMeasure: unit, targetMetricMode: mode, monthIndexes: period, plans: months.map(i => ({ monthIndex: i, value: data.plans[i] })), actuals: months.map(i => ({ monthIndex: i, value: data.actuals[i] })) });
      equalDecimal(actual.plan.value, expected.plan, "plan"); equalDecimal(actual.actual.value, expected.actual, "actual");
      assert.equal(actual.actualComplete, expected.complete); assert.deepEqual(actual.requiredActualMonthIndexes, expected.required); assert.deepEqual(actual.missingActualMonthIndexes, expected.missing);
      const score = calculateActivityPerformance({ unitOfMeasure: unit, direction, weight: "37.1256", plan: actual.plan.value, actual: actual.actual.value, actualComplete: actual.actualComplete });
      assert.equal(score.status, expected.status);
      assert.equal(score.achievementPercent === null, expected.achievement === null);
      if (score.achievementPercent && expected.achievement) equalDecimal(score.achievementPercent, expected.achievement, "achievement");
      if (score.rawAchievementPercent && expected.raw) equalDecimal(score.rawAchievementPercent, expected.raw, "raw achievement");
      equalDecimal(score.weightedScore, expected.weighted, "weighted points");
      assert(score.weightedScore.gte(0) && score.weightedScore.lte("37.1256"));
    });
  }
}
const matrixCases = cases;
// Every supported fiscal year and month must survive a calendar round trip.
for (let year = 2000; year <= 2100; year++) for (const index of months) check(`fiscal ${year}/${index}`, () => {
  const calendar = getFiscalPeriod(year, index);
  assert.equal(getFiscalMonthIndexFromCalendarMonth(calendar.calendarMonth), index);
  assert.equal(getFiscalYearFromCalendarDate(calendar.calendarYear, calendar.calendarMonth), year);
  assert.equal(aggregateMonthlyPlans(year, "COUNT", [{ year, monthIndex: index, plannedValue: "3.0001" }], [index]).value.toString(), "3.0001");
  assert.equal(aggregateMonthlyActuals(year, "COUNT", [{ year: calendar.calendarYear, month: calendar.calendarMonth, actualValue: "3.0001" }], [index]).value.toString(), "3.0001");
});
// Independent randomized hierarchy calculations, including no-plan and missing actuals.
const random = oracle.seededRandom(20261106);
const weights = (count: number) => {
  const cuts = [0, ...Array.from({ length: count - 1 }, () => random(1000000)), 1000000].sort((a, b) => a - b);
  return Array.from({ length: count }, (_, i) => oracle.fixed4(BigInt(cuts[i + 1] - cuts[i])));
};
for (let iteration = 0; iteration < 1800; iteration++) check(`random hierarchy ${iteration}`, () => {
  const pw = weights(random(4) + 1);
  const expectedPerspectives: { score: oracle.Fraction; hasPlan: boolean; weight: oracle.Fraction }[] = [];
  const input: ScorecardCalculationInput = { perspectives: pw.map(pWeight => {
    const ow = weights(random(4) + 1);
    const expectedObjectives: { score: oracle.Fraction; hasPlan: boolean; weight: oracle.Fraction }[] = [];
    const objectives = ow.map(oWeight => {
      const aw = weights(random(5) + 1);
      const expectedActivities: { score: oracle.Fraction; hasPlan: boolean; weight: oracle.Fraction }[] = [];
      const activities = aw.map(aWeight => {
        const plan = oracle.fixed4(BigInt(random(5) ? random(10000000) + 1 : 0));
        const actual = oracle.fixed4(BigInt(random(10000000)));
        const direction = random(2) ? "HIGHER_IS_BETTER" as const : "LOWER_IS_BETTER" as const;
        const complete = random(7) !== 0;
        const expected = oracle.performance(oracle.decimal(plan), oracle.decimal(actual), complete, direction, oracle.decimal(aWeight));
        expectedActivities.push({ score: expected.achievement ?? oracle.ZERO, hasPlan: expected.status !== "NO_PLAN", weight: oracle.decimal(aWeight) });
        return { unitOfMeasure: UNIT_OF_MEASURE_VALUES[random(6)], weight: aWeight, plan, actual, direction, actualComplete: complete };
      });
      expectedObjectives.push({ ...oracle.combine(expectedActivities), weight: oracle.decimal(oWeight) });
      return { weight: oWeight, activities };
    });
    expectedPerspectives.push({ ...oracle.combine(expectedObjectives), weight: oracle.decimal(pWeight) });
    return { weight: pWeight, objectives };
  }) };
  const expected = oracle.combine(expectedPerspectives);
  const result = calculateScorecard(input);
  equalDecimal(result.score, expected.score, "hierarchy score");
  assert.equal(result.hasPlan, expected.hasPlan);
  assert(result.score.gte(0) && result.score.lte(100));
});
check("null monthly values remain missing, not saved zero", () => {
  const value = aggregateFiscalMonthValues("PERCENT", [{ monthIndex: 0, value: "80" }, { monthIndex: 1, value: null }], [0, 1]);
  assert.equal(value.value.toString(), "80"); assert.equal(value.sampleCount, 1); assert.equal(value.missingCount, 1);
});
check("unknown metric mode refused by public month selector", () => assert.throws(() => metricMonthIndexes([0], "INVALID" as never)));
check("unknown direction refused by activity calculator", () => assert.throws(() => calculateActivityPerformance({ unitOfMeasure: "COUNT", plan: 10, actual: 10, weight: 100, direction: "INVALID" as never })));
check("unknown unit refused by activity calculator", () => assert.throws(() => calculateActivityPerformance({ unitOfMeasure: "INVALID" as never, plan: 10, actual: 10, weight: 100 })));
for (const invalid of [NaN, Infinity, -Infinity, "NaN", "Infinity", "-Infinity", "broken"]) check(`invalid decimal ${invalid}`, () => assert.throws(() => toDecimal(invalid)));
for (const unit of UNIT_OF_MEASURE_VALUES) for (const mode of TARGET_METRIC_MODES) check(`order/duplicate selections ${unit}/${mode}`, () => {
  const input = { unitOfMeasure: unit, targetMetricMode: mode, plans: months.map(i => ({ monthIndex: i, value: i + 1 })), actuals: months.map(i => ({ monthIndex: i, value: i + 1 })) };
  const ordered = aggregateActivityPeriod({ ...input, monthIndexes: [0, 1, 2] });
  const shuffled = aggregateActivityPeriod({ ...input, monthIndexes: [2, 0, 1, 2] });
  assert.equal(ordered.plan.value.toString(), shuffled.plan.value.toString());
  assert.equal(ordered.actual.value.toString(), shuffled.actual.value.toString());
});
const result = { seed: 20261106, units: UNIT_OF_MEASURE_VALUES, methods: TARGET_METRIC_MODES, directions: 2, periodRanges: periods.length, patterns, matrixCases, randomizedHierarchies: 1800, cases, failures: failureCount, samples: failures, elapsedMs: Date.now() - started, oracle: "Independent BigInt rational arithmetic" };
mkdirSync("docs/audits", { recursive: true });
writeFileSync("docs/audits/calculation-scenarios-results.json", JSON.stringify(result, null, 2) + "\n");
console.log(JSON.stringify(result, null, 2));
if (failureCount) process.exitCode = 1;
