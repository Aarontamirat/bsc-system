import "dotenv/config";
import assert from "node:assert/strict";
import Decimal from "decimal.js";
import { writeFileSync } from "node:fs";
import * as oracle from "./calculation-audit-oracle";
import { aggregateActivityPeriod, calculateActivityPerformance, calculateScorecard, getFiscalPeriod, getPerformanceStatus, toDecimal, toScoreNumber, type FiscalMonthIndex } from "../src/lib/bsc-calculations";
import { initialMonthlyPlan } from "../src/lib/monthly-plan-initialization";
import { bscValueError } from "../src/lib/bsc-input";
import { evaluateMonthlyPreview, activityValuesKey } from "../src/lib/monthly-preview";
import { evaluateScorecard, type LoadedScorecard } from "../src/lib/services/scorecard-evaluation";
import { UNIT_OF_MEASURE_VALUES } from "../src/lib/units";
import { TARGET_METRIC_MODES } from "../src/lib/target-metric";
import { SheetTable, parseDecimalText, readCell } from "../src/lib/excel/parsing";
import { buildPlansWorkbook, buildStructureWorkbook } from "../src/lib/excel/templates";
import { reportCellRaw, reportMonthlyCellRaw } from "../src/lib/report-cells";
import type { ReportRow } from "../src/lib/report-types";
import ExcelJS from "exceljs";

const Exact = Decimal.clone({ precision: 80 });
const months = Array.from({ length: 12 }, (_, i) => i as FiscalMonthIndex);
let cases = 0;
const failures: { name: string; error: string }[] = [];
const check = (name: string, fn: () => unknown) => {
  cases++;
  try { fn(); } catch (error) { failures.push({ name, error: error instanceof Error ? error.message : String(error) }); }
};
const close = (actual: string, expected: oracle.Fraction) => assert(new Exact(actual).minus(oracle.decimalText(expected)).abs().lte("1e-28"), `${actual} differs from independent ${oracle.decimalText(expected)}`);
const random = oracle.seededRandom(746625);
for (let run = 0; run < 1200; run++) check(`stored/preview/oracle parity ${run}`, () => {
  const from = random(12), to = from + random(12 - from);
  const selection = months.slice(from, to + 1);
  const expected: { score: oracle.Fraction; hasPlan: boolean; weight: oracle.Fraction }[] = [];
  const activities = UNIT_OF_MEASURE_VALUES.map((unit, i) => {
    const mode = TARGET_METRIC_MODES[(run + i) % 3];
    const plans = months.map(() => oracle.fixed4(BigInt(random(5) ? random(100000000) : 0)));
    const actuals = months.map(() => random(6) ? oracle.fixed4(BigInt(random(100000000))) : null);
    const direction = random(2) ? "HIGHER_IS_BETTER" as const : "LOWER_IS_BETTER" as const;
    const weight = i === 5 ? "16.6665" : "16.6667";
    const result = oracle.activity({ plans, actuals }, unit, mode, direction, selection, weight);
    expected.push({ score: result.achievement ?? oracle.ZERO, hasPlan: result.status !== "NO_PLAN", weight: oracle.decimal(weight) });
    return {
      id: `a-${i}`, name: unit, weight: toDecimal(weight), unitOfMeasure: unit, direction, targetMetricMode: mode,
      annualTarget: toDecimal(100), baseline: toDecimal(0), remark: null, responsibleUnits: [], responsibleUnitLabels: [],
      monthlyPlans: months.map(monthIndex => ({ scorecardId: "card", year: 2026, monthIndex, plannedValue: toDecimal(plans[monthIndex]) })),
      monthlyActuals: months.filter(index => actuals[index] !== null).map(index => {
        const period = getFiscalPeriod(2026, index);
        return { scorecardId: "card", year: period.calendarYear, month: period.calendarMonth, actualValue: toDecimal(actuals[index]) };
      }),
    };
  });
  const stored = {
    id: "card", year: 2026, departmentId: "department", department: { name: "Test", parentId: null, isActive: true }, validatedAt: new Date(),
    status: "APPROVED", planStatus: "APPROVED", perspectives: [{ id: "p", name: "P", weight: toDecimal(100), objectives: [{ id: "o", name: "O", weight: toDecimal(100), activities }] }],
  } as unknown as LoadedScorecard;
  const evaluated = evaluateScorecard(stored, selection);
  const data = { perspectives: evaluated.perspectives, months: months.map(index => ({ index, calendarMonth: getFiscalPeriod(2026, index).calendarMonth, shortName: String(index), longName: String(index) })) };
  const plans = new Map(evaluated.perspectives[0].objectives[0].activities.map(a => [activityValuesKey(a.id, "plans"), a.plansExact]));
  const actuals = new Map(evaluated.perspectives[0].objectives[0].activities.map(a => [activityValuesKey(a.id, "actuals"), a.actualsExact.map((value, i) => a.actualEntered[i] ? value : null)]));
  const preview = evaluateMonthlyPreview(data, plans, actuals, selection);
  if (run === 0) check("clearing a saved actual blocks an unsavable preview", () => {
    const activity = evaluated.perspectives[0].objectives[0].activities.find(a => a.actualEntered.some(Boolean))!;
    const index = activity.actualEntered.findIndex(Boolean);
    const cleared = new Map(actuals);
    const row = [...cleared.get(activityValuesKey(activity.id, "actuals"))!];
    row[index] = null;
    cleared.set(activityValuesKey(activity.id, "actuals"), row);
    const invalid = evaluateMonthlyPreview(data, plans, cleared, selection);
    assert.equal(invalid.score, null);
    assert(invalid.invalidActivityIds.has(activity.id));
    assert(invalid.errors.some(message => message.includes("saved actual cannot be cleared")));
  });
  const reference = oracle.combine(expected);
  assert.equal(preview.errors.length, 0);
  assert.equal(preview.score, evaluated.score);
  assert.equal(preview.score === null, !reference.hasPlan);
  if (reference.hasPlan) close(preview.scoreExact!, reference.score);
  for (const activity of evaluated.perspectives[0].objectives[0].activities) {
    const drafted = preview.byId.get(activity.id)!;
    assert.equal(drafted.status, activity.status);
    assert.equal(drafted.annualPlanExact, activity.annualPlanExact);
    assert.equal(drafted.annualActualExact, activity.annualActualExact);
    assert.equal(drafted.weightedScore, activity.weightedScore);
  }
  // Scaling a measure without changing its direction must not change achievement.
  const activity = activities[run % 6];
  const aggregate = aggregateActivityPeriod({ unitOfMeasure: activity.unitOfMeasure, targetMetricMode: activity.targetMetricMode, monthIndexes: selection, plans: activity.monthlyPlans.map(p => ({ monthIndex: p.monthIndex, value: p.plannedValue })), actuals: activity.monthlyActuals.map(a => ({ monthIndex: months.find(index => getFiscalPeriod(2026, index).calendarMonth === a.month)!, value: a.actualValue })) });
  const base = { unitOfMeasure: activity.unitOfMeasure, direction: activity.direction, weight: activity.weight, actualComplete: aggregate.actualComplete };
  const normal = calculateActivityPerformance({ ...base, plan: aggregate.plan.value, actual: aggregate.actual.value });
  const scaled = calculateActivityPerformance({ ...base, plan: aggregate.plan.value.mul(1000), actual: aggregate.actual.value.mul(1000) });
  assert.equal(normal.achievementPercent?.toString(), scaled.achievementPercent?.toString());
  assert.equal(normal.status, scaled.status);
});
for (const unit of UNIT_OF_MEASURE_VALUES) for (const mode of TARGET_METRIC_MODES) for (const target of ["0", "0.0001", "0.0006", "1", "99.9999", "100.0001", "99999999999999.9999"]) check(`independent initialization ${unit}/${mode}/${target}`, () => {
  const cents = BigInt(toDecimal(target).toFixed(4).replace(".", ""));
  const roundedEndpoint = (index: number) => (cents * BigInt(index) * BigInt(2) + BigInt(12)) / BigInt(24);
  for (let i = 0; i < 12; i++) {
    const expected = mode === "PERIODIC" && unit === "PERCENT" ? cents : mode === "CUMULATIVE_YTD" ? roundedEndpoint(i + 1) : roundedEndpoint(i + 1) - roundedEndpoint(i);
    assert.equal(initialMonthlyPlan(unit, target, mode, i), oracle.fixed4(expected));
  }
});
for (const threshold of ["79.9999999999999999999999", "80", "80.0000000000000001", "99.99999999999999999999", "100"]) check(`presentation threshold ${threshold}`, () => assert.equal(getPerformanceStatus(toScoreNumber(threshold)), getPerformanceStatus(threshold)));
for (const value of ["0.00001", "79.99995", "100000000000000", "-0.1", "", "broken", NaN, Infinity, "0x10", "0b10", "0o10", "1_000"]) check(`persistable input rejects ${value}`, () => assert(bscValueError(value)));
check("plain decimals tolerate surrounding whitespace", () => assert.equal(toDecimal(" 80.0001 ").toString(), "80.0001"));
for (const value of ["0", "0.0001", "79.9999", "80.0000", "99999999999999.9999"]) check(`persistable input accepts ${value}`, () => assert.equal(bscValueError(value), null));
check("hierarchy reordering leaves consolidated score unchanged", () => {
  const perspectives = [30, 70].map(weight => ({ weight, objectives: [{ weight: 100, activities: [{ unitOfMeasure: "COUNT" as const, weight: 20, plan: 10, actual: 7 }, { unitOfMeasure: "COUNT" as const, weight: 80, plan: 10, actual: weight }] }] }));
  assert.equal(calculateScorecard({ perspectives }).score.toString(), calculateScorecard({ perspectives: perspectives.toReversed().map(p => ({ ...p, objectives: p.objectives.map(o => ({ ...o, activities: o.activities.toReversed() })) })) }).score.toString());
});
check("Excel decimal text and percentage handling preserve precision", () => {
  assert.equal(parseDecimalText("ETB 99,999,999,999,999.9999"), "99999999999999.9999");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Values");
  sheet.addRow(["Large", "Percentage", "Too precise"]);
  sheet.addRow(["99999999999999.9999", 0.7999995, "79.99995"]);
  sheet.getCell(2, 2).numFmt = "0.00000%";
  const table = SheetTable.from(workbook, sheet.name);
  table.eachRow(row => {
    assert.equal(row.decimal("Large"), "99999999999999.9999");
    assert.equal(row.decimal("Percentage"), null);
    assert.equal(row.decimal("Too precise"), null);
    assert.equal(row.issues.length, 2);
  });
  assert.equal(readCell(sheet.getCell(2, 2)).kind, "number");
});
check("Excel templates preserve large monthly and annual values as text", () => {
  const context = { departmentName: "Test", fiscalYear: 2026, scorecardId: "card" };
  const value = "99999999999999.9999";
  const monthly = buildPlansWorkbook({ ...context, activities: [{ id: "a", name: "Amount", perspectiveName: "Financial", objectiveName: "Test", unitOfMeasure: "ETB", direction: "HIGHER_IS_BETTER", weight: 100, monthly: months.map(() => value) }] });
  assert(monthly.worksheets.some(sheet => sheet.getRow(2).values.toString().includes(value)));
  const structure = buildStructureWorkbook({ ...context, perspectives: [{ name: "P", weight: 100, objectives: [{ name: "O", weight: 100, activities: [{ name: "A", weight: 100, unitOfMeasure: "ETB", annualTarget: value, baseline: value, remark: null, responsibleUnits: ["Test"] }] }] }] });
  assert(structure.getWorksheet("Activities")!.getRow(2).values.toString().includes(value));
});
check("report raw values retain all stored decimals", () => {
  const row = { baseline: 1e14, plan: 1e14, actual: 1e14, baselineExact: "99999999999999.9999", planExact: "99999999999999.9999", actualExact: "79999999999999.9999", plans: [1e14], actuals: [1e14], plansExact: ["99999999999999.9999"], actualsExact: ["79999999999999.9999"], planEntered: [true], actualEntered: [true] } as ReportRow;
  assert.equal(reportCellRaw(row, "plan", "FY2026-M1"), row.planExact);
  assert.equal(reportCellRaw(row, "actual", "FY2026-M1"), row.actualExact);
  assert.equal(reportMonthlyCellRaw(row, 0, "plan"), row.plansExact![0]);
  assert.equal(reportMonthlyCellRaw(row, 0, "actual"), row.actualsExact![0]);
});
const result = { cases, failures: failures.length, samples: failures, seed: 746625, randomizedStoredPreviewOracleComparisons: 1200, initializedCases: 126, oracle: "Independent BigInt rational arithmetic" };
writeFileSync("docs/audits/calculation-parity-results.json", JSON.stringify(result, null, 2) + "\n");
console.log(JSON.stringify(result, null, 2));
if (failures.length) process.exitCode = 1;
