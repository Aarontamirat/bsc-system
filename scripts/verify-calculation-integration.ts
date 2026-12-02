import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import pg from "pg";
import * as oracle from "./calculation-audit-oracle";
import { UNIT_OF_MEASURE_VALUES } from "../src/lib/units";
import { TARGET_METRIC_MODES } from "../src/lib/target-metric";

const name = `bsc_calculation_test_${randomUUID().replaceAll("-", "")}`;
const connection = new URL(process.env.DATABASE_URL!);
connection.pathname = "/postgres";
const admin = new pg.Client({ connectionString: connection.toString() });
await admin.connect();
await admin.query(`CREATE DATABASE "${name}"`);
connection.pathname = `/${name}`;
process.env.DATABASE_URL = connection.toString();
let prisma: typeof import("../src/lib/prisma").prisma | undefined;
const failures: { name: string; error: string }[] = [];
let cases = 0;
const check = async (name: string, fn: () => unknown) => {
  cases++;
  try { await fn(); } catch (error) { failures.push({ name, error: error instanceof Error ? error.message : String(error) }); }
};
const targets = ["0", "0.0001", "0.0006", "1", "100.0001", "99999999999999.9999"];
try {
  const setup = new pg.Client({ connectionString: connection.toString() });
  await setup.connect();
  try {
    for (const folder of readdirSync(new URL("../prisma/migrations/", import.meta.url)).filter(n => /^\d/.test(n)).sort()) {
      await setup.query(readFileSync(new URL(`../prisma/migrations/${folder}/migration.sql`, import.meta.url), "utf8"));
    }
  } finally { await setup.end(); }
  ({ prisma } = await import("../src/lib/prisma"));
  const monthly = await import("../src/lib/services/monthly-data.service");
  const structure = await import("../src/lib/services/scorecard-structure.service");
  const excel = await import("../src/lib/services/excel-import.service");
  const { loadWorkbook } = await import("../src/lib/excel/parsing");
  const { workbookToBuffer } = await import("../src/lib/excel/workbook-utils");
  const { evaluateScorecard, loadScorecardsForEvaluation } = await import("../src/lib/services/scorecard-evaluation");
  const { getDepartmentDashboard } = await import("../src/lib/services/dashboard.service");
  const { getConsolidatedReport } = await import("../src/lib/services/report.service");
  const { toDecimal } = await import("../src/lib/bsc-calculations");
  const department = await prisma.department.create({ data: { name: "Calculation audit" } });
  const user = await prisma.user.create({ data: { username: "calculation.auditor", passwordHash: "test-only", departmentId: department.id, role: "ADMIN" } });
  await prisma.userDepartmentAccess.create({ data: { userId: user.id, departmentId: department.id, canView: true, canCreate: true, canEdit: true, canDelete: true, canReview: true } });
  const actor = { userId: user.id, departmentId: department.id, role: "ADMIN" as const, canAdministerAllDepartments: true };
  const card = await prisma.scorecard.create({ data: { departmentId: department.id, year: 2026 } });
  const perspective = await prisma.perspective.create({ data: { scorecardId: card.id, name: "All units and target methods", weight: 100 } });
  const total = UNIT_OF_MEASURE_VALUES.length * TARGET_METRIC_MODES.length * targets.length;
  const activities: { id: string; unit: typeof UNIT_OF_MEASURE_VALUES[number]; mode: typeof TARGET_METRIC_MODES[number]; target: string }[] = [];
  let index = 0;
  for (const unit of UNIT_OF_MEASURE_VALUES) for (const mode of TARGET_METRIC_MODES) for (const target of targets) {
    const weight = (Math.round((index + 1) * 1000000 / total) - Math.round(index * 1000000 / total)) / 10000;
    const objective = await prisma.objective.create({ data: { perspectiveId: perspective.id, name: `${unit}/${mode}/${target}`, weight, sortOrder: index++ } });
    const activity = await prisma.activity.create({ data: { objectiveId: objective.id, name: `${unit}/${mode}/${target}`, weight: 100, unitOfMeasure: unit, targetMetricMode: mode, annualTarget: target, baseline: 0 } });
    activities.push({ id: activity.id, unit, mode, target });
  }
  await check("initialization creates every missing row", async () => assert.equal((await monthly.initializeMonthlyPlans(actor, card.id)).created, total * 12));
  for (const a of activities) await check(`stored initialization ${a.unit}/${a.mode}/${a.target}`, async () => {
    const rows = await prisma!.monthlyPlan.findMany({ where: { activityId: a.id }, orderBy: { monthIndex: "asc" } });
    assert.equal(rows.length, 12);
    const storedTotal = oracle.sum(rows.map(r => oracle.decimal(r.plannedValue.toFixed(4))));
    const expected = oracle.decimal(a.target);
    if (a.mode === "CUMULATIVE_YTD") {
      assert.equal(rows[11].plannedValue.toFixed(4), toDecimal(a.target).toFixed(4));
      for (let i = 1; i < 12; i++) assert(rows[i].plannedValue.gte(rows[i - 1].plannedValue));
    } else if (a.mode === "PERIODIC" && a.unit === "PERCENT") {
      assert(rows.every(r => r.plannedValue.eq(a.target)));
    } else assert.equal(oracle.compare(storedTotal, expected), BigInt("0"), `initialized total ${oracle.decimalText(storedTotal, 4)} must equal ${a.target}`);
  });
  const chosen = activities.find(a => a.unit === "ETB" && a.mode === "PERIODIC" && a.target === "1")!;
  await monthly.saveMonthlyPlans(actor, card.id, [{ activityId: chosen.id, monthIndex: 0, value: 123.4567 }]);
  await check("initialization is idempotent and preserves manual plans", async () => {
    assert.equal((await monthly.initializeMonthlyPlans(actor, card.id)).created, 0);
    assert.equal((await prisma!.monthlyPlan.findFirstOrThrow({ where: { activityId: chosen.id, monthIndex: 0 } })).plannedValue.toString(), "123.4567");
  });
  for (const value of [79.99995, "79.99995", "100000000000000", -1, Infinity, "", "broken"]) {
    await check(`plans reject unpersistable ${String(value)}`, () => assert.rejects(() => monthly.saveMonthlyPlans(actor, card.id, [{ activityId: chosen.id, monthIndex: 0, value: value as never }])));
    await check(`actuals reject unpersistable ${String(value)}`, () => assert.rejects(() => monthly.saveMonthlyActuals(actor, card.id, [{ activityId: chosen.id, monthIndex: 0, value: value as never }], { onExisting: "CORRECT" })));
  }
  await check("strings preserve full database precision and correction audit", async () => {
    await monthly.saveMonthlyPlans(actor, card.id, [{ activityId: chosen.id, monthIndex: 0, value: "99999999999999.9999" as never }]);
    await monthly.saveMonthlyActuals(actor, card.id, [{ activityId: chosen.id, monthIndex: 0, value: "99999999999999.9998" as never }], { onExisting: "CORRECT" });
    assert.equal((await monthly.saveMonthlyActuals(actor, card.id, [{ activityId: chosen.id, monthIndex: 0, value: "99999999999999.9999" as never }], { onExisting: "CORRECT" })).corrected, 1);
    assert.equal((await monthly.saveMonthlyActuals(actor, card.id, [{ activityId: chosen.id, monthIndex: 0, value: "99999999999999.999900" as never }], { onExisting: "CORRECT" })).corrected, 0);
    assert.equal((await prisma!.monthlyActual.findFirstOrThrow({ where: { activityId: chosen.id, month: 7, year: 2026 } })).actualValue.toFixed(4), "99999999999999.9999");
    const event = await prisma!.auditLog.findFirstOrThrow({ where: { action: "ACTUAL_CORRECTED", details: { path: ["scorecardId"], equals: card.id } }, orderBy: { createdAt: "desc" } });
    assert(JSON.stringify(event.details).includes("99999999999999.9998"));
    assert(JSON.stringify(event.details).includes("99999999999999.9999"));
  });
  await check("atomic invalid batch cannot partly change saved plans", async () => {
    const before = await prisma!.monthlyPlan.findFirstOrThrow({ where: { activityId: chosen.id, monthIndex: 1 } });
    await assert.rejects(() => monthly.saveMonthlyPlans(actor, card.id, [{ activityId: chosen.id, monthIndex: 1, value: 777 }, { activityId: chosen.id, monthIndex: 2, value: 0.00001 }]));
    assert.equal((await prisma!.monthlyPlan.findUniqueOrThrow({ where: { id: before.id } })).plannedValue.toString(), before.plannedValue.toString());
  });
  const chosenObjective = (await prisma.activity.findUniqueOrThrow({ where: { id: chosen.id } })).objectiveId;
  for (const field of ["weight", "annualTarget", "baseline"] as const) await check(`structure refuses silent rounding of ${field}`, () => assert.rejects(() => structure.createActivity(actor, { objectiveId: chosenObjective, name: "Invalid", weight: 100, unitOfMeasure: "COUNT", annualTarget: 100, responsibleDepartmentIds: [department.id], [field]: 0.00001 }), /4 decimal places/));
  await check("Excel template, preview, conflict detection and commit preserve large decimals", async () => {
    const workbook = await loadWorkbook((await excel.buildTemplate(actor, { kind: "plans", scorecardId: card.id, fiscalYear: 2026, departmentId: department.id })).bytes);
    const sheet = workbook.getWorksheet("Plans")!;
    const column = (sheet.getRow(1).values as unknown[]).findIndex(value => typeof value === "string" && value.includes("FY2026-M1"));
    let rowNumber = 0;
    sheet.eachRow((row, index) => { if (row.getCell(1).value === chosen.id) rowNumber = index; });
    assert(rowNumber > 1 && column > 0);
    assert.equal(sheet.getCell(rowNumber, column).value, "99999999999999.9999");
    const request = { kind: "plans" as const, scorecardId: card.id, fiscalYear: 2026, departmentId: department.id, overwrite: true, validateAfterImport: false, file: { name: "audit-plans.xlsx", bytes: await workbookToBuffer(workbook) } };
    assert.equal((await excel.previewImport(actor, request)).issues.length, 0);
    sheet.getCell(rowNumber, column).value = "99999999999999.9998";
    request.file.bytes = await workbookToBuffer(workbook);
    const preview = await excel.previewImport(actor, request);
    assert.equal(preview.canCommit, true);
    assert.equal(preview.updated, 1);
    await excel.commitImport(actor, request);
    assert.equal((await prisma!.monthlyPlan.findFirstOrThrow({ where: { activityId: chosen.id, monthIndex: 0 } })).plannedValue.toFixed(4), "99999999999999.9998");
    sheet.getCell(rowNumber, column).value = "79.99995";
    request.file.bytes = await workbookToBuffer(workbook);
    const invalid = await excel.previewImport(actor, request);
    assert.equal(invalid.canCommit, false);
    assert(invalid.issues.some(issue => issue.reason.includes("4 decimal places")));
  });

  // A simple stored fixture makes threshold and calendar behavior unambiguous.
  const simple = await prisma.scorecard.create({ data: { departmentId: department.id, year: 2025, validatedAt: new Date() } });
  const p = await prisma.perspective.create({ data: { scorecardId: simple.id, name: "Financial", weight: 100 } });
  const o = await prisma.objective.create({ data: { perspectiveId: p.id, name: "Precision", weight: 100 } });
  const a = await prisma.activity.create({ data: { objectiveId: o.id, name: "Boundary", weight: 100, unitOfMeasure: "ETB", annualTarget: "99999999999999.9999", baseline: 0 } });
  await prisma.monthlyPlan.create({ data: { scorecardId: simple.id, activityId: a.id, year: 2025, monthIndex: 0, plannedValue: "99999999999999.9999", createdByUserId: user.id } });
  await prisma.monthlyActual.create({ data: { scorecardId: simple.id, activityId: a.id, year: 2025, month: 7, actualValue: "79999999999999.9999", createdByUserId: user.id } });
  const load = async () => (await loadScorecardsForEvaluation({ id: simple.id }))[0];
  await check("stored roll-up keeps a just-below-80 score below 80", async () => {
    const result = evaluateScorecard(await load(), [0]);
    assert.equal(result.perspectives[0].objectives[0].activities[0].status, "RED");
    assert(result.score !== null && result.score < 80, `score ${result.score} must stay below 80`);
  });
  await check("wrong-year records do not contaminate evaluation or entered count", async () => {
    const s = await load();
    const activity = s.perspectives[0].objectives[0].activities[0];
    activity.monthlyActuals[0].year = 2024;
    const result = evaluateScorecard(s, [0]);
    assert.equal(result.enteredActualCount, 0);
    assert.equal(result.score, 0);
    assert.equal(result.perspectives[0].objectives[0].activities[0].actualEntered[0], false);
    activity.monthlyPlans[0].year = 2024;
    assert.equal(evaluateScorecard(s, [0]).score, null);
  });
  await check("invalid stored month cannot crash an entire dashboard", async () => {
    const s = await load();
    s.perspectives[0].objectives[0].activities[0].monthlyActuals[0].month = 13;
    const result = evaluateScorecard(s, [0]);
    assert.equal(result.score, 0);
    assert.equal(result.enteredActualCount, 0);
  });
  await check("foreign scorecard rows cannot affect linked activity", async () => {
    const s = await load();
    s.perspectives[0].objectives[0].activities[0].monthlyActuals[0].scorecardId = card.id;
    assert.equal(evaluateScorecard(s, [0]).score, 0);
  });
  await check("zero weighted planned branch returns unavailable", async () => {
    const s = await load();
    const objective = s.perspectives[0].objectives[0];
    objective.activities[0].weight = toDecimal(0);
    objective.activities.push({ ...objective.activities[0], id: randomUUID(), weight: toDecimal(100), monthlyPlans: [], monthlyActuals: [] });
    assert.equal(evaluateScorecard(s, [0]).score, null);
  });
  await check("reports and dashboard retain the evaluated threshold status", async () => {
    const report = await getConsolidatedReport(actor, { scorecardId: simple.id, fiscalYear: 2025, startMonthIndex: 0, endMonthIndex: 0 });
    assert.equal(report.groups[0].perspectiveGroups[0].objectives[0].rows[0].status, "RED");
    const dash = await getDepartmentDashboard(actor, { departmentId: department.id, fiscalYear: 2025, periodKind: "MONTH", monthIndex: 0 });
    assert.equal(dash.selected?.status, "RED");
  });
} finally {
  await prisma?.$disconnect();
  await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
  await admin.end();
  const result = { cases, failures: failures.length, samples: failures, initializedActivities: 108, database: "Disposable PostgreSQL with all real migrations; removed after test" };
  writeFileSync("docs/audits/calculation-integration-results.json", JSON.stringify(result, null, 2) + "\n");
  console.log(JSON.stringify(result, null, 2));
  if (failures.length) process.exitCode = 1;
}
