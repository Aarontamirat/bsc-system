import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import pg from "pg";

// Creates and removes only its own uniquely named database.
const testName = `bsc_workflow_test_${randomUUID().replaceAll("-", "")}`;
const connection = new URL(process.env.DATABASE_URL!);
connection.pathname = "/postgres";
const administrative = new pg.Client({ connectionString: connection.toString() });
await administrative.connect();
await administrative.query(`CREATE DATABASE "${testName}"`);
connection.pathname = `/${testName}`;
process.env.DATABASE_URL = connection.toString();
let prisma: typeof import("../src/lib/prisma").prisma | undefined;

try {
  const setup = new pg.Client({ connectionString: connection.toString() });
  await setup.connect();
  try {
    for (const migration of readdirSync(new URL("../prisma/migrations/", import.meta.url)).filter((name) => /^\d/.test(name)).sort()) {
      await setup.query(readFileSync(new URL(`../prisma/migrations/${migration}/migration.sql`, import.meta.url), "utf8"));
    }
  } finally { await setup.end(); }

  ({ prisma } = await import("../src/lib/prisma"));
  const cards = await import("../src/lib/services/scorecard.service");
  const structure = await import("../src/lib/services/scorecard-structure.service");
  const monthly = await import("../src/lib/services/monthly-data.service");
  const review = await import("../src/lib/services/review.service");
  const excel = await import("../src/lib/services/excel-import.service");
  const { loadWorkbook } = await import("../src/lib/excel/parsing");
  const { workbookToBuffer } = await import("../src/lib/excel/workbook-utils");
  const { getDepartmentDashboard } = await import("../src/lib/services/dashboard.service");
  const { assertValidDepartmentParent } = await import("../src/lib/department-scope");
  const { loadScorecardsForEvaluation, evaluateScorecard } = await import("../src/lib/services/scorecard-evaluation");

  const administration = await prisma.department.create({ data: { name: "Administration" } });
  const A = await prisma.department.create({ data: { name: "A" } });
  const B = await prisma.department.create({ data: { name: "B", parentId: A.id } });
  const C = await prisma.department.create({ data: { name: "C", parentId: B.id } });
  const emptyParent = await prisma.department.create({ data: { name: "Empty", parentId: A.id } });
  const childOfEmpty = await prisma.department.create({ data: { name: "Child of empty", parentId: emptyParent.id } });
  async function actor(name: string, departmentId: string, role: "USER" | "ADMIN", global = false) {
    const user = await prisma!.user.create({ data: { username: name, departmentId, role, passwordHash: "test-only" } });
    const departments = await prisma!.department.findMany({ where: global ? undefined : { OR: [{ id: departmentId }, { parentId: departmentId }] } });
    await prisma!.userDepartmentAccess.createMany({ data: departments.map((department) => ({ userId: user.id, departmentId: department.id, canView: true, canCreate: global || department.id === departmentId, canEdit: global || department.id === departmentId, canDelete: global || role === "ADMIN" && department.id === departmentId, canReview: global || department.parentId === departmentId })) });
    return { userId: user.id, departmentId, role, canAdministerAllDepartments: global };
  }
  const userC = await actor("user-c", C.id, "USER");
  const adminC = await actor("admin-c", C.id, "ADMIN");
  const userB = await actor("user-b", B.id, "USER");
  const adminB = await actor("admin-b", B.id, "ADMIN");
  const userA = await actor("user-a", A.id, "USER");
  const system = await actor("system", administration.id, "ADMIN", true);
  const recipients = await review.resolveReviewRecipients(C.id);
  assert.equal(recipients.reviewerDepartmentId, B.id);
  assert.deepEqual(new Set(recipients.recipientIds), new Set([userB.userId, adminB.userId, system.userId]));
  const fallback = await review.resolveReviewRecipients(childOfEmpty.id);
  assert.equal(fallback.reviewerDepartmentId, emptyParent.id);
  assert.deepEqual(fallback.recipientIds, [system.userId]);
  assert.equal((await review.resolveReviewRecipients(A.id)).reviewerDepartmentId, null);
  await assert.rejects(() => assertValidDepartmentParent(A.id, C.id), /cycle/);
  await assertValidDepartmentParent(C.id, A.id);

  const card = await cards.createScorecard(userC, { departmentId: C.id, year: 2026 });
  const p = await structure.createPerspective(userC, { scorecardId: card.id, name: "Service", weight: 100 });
  const o = await structure.createObjective(userC, { perspectiveId: p.id, name: "Delivery", weight: 100 });
  const higher = await structure.createActivity(userC, { objectiveId: o.id, name: "Output", weight: 50, unitOfMeasure: "COUNT", annualTarget: 1200, baseline: 900, direction: "HIGHER_IS_BETTER", responsibleDepartmentIds: [C.id] });
  const lower = await structure.createActivity(userC, { objectiveId: o.id, name: "Cost", weight: 50, unitOfMeasure: "ETB", annualTarget: 12000, baseline: 14000, direction: "LOWER_IS_BETTER", responsibleDepartmentIds: [], responsibleUnitLabels: ["Unlisted team"] });
  assert.equal((await excel.getImportOptions(userC)).canImport, true);
  await assert.rejects(() => cards.createScorecard(userB, { departmentId: C.id, year: 2027 }), /permission to create/);
  await cards.validateScorecardWeights(userC, card.id);
  await review.submitStructureForReview(userC, card.id);
  await assert.rejects(() => structure.createPerspective(adminC, { scorecardId: card.id, name: "Locked", weight: 10 }), /awaiting review/);
  await assert.rejects(() => review.reviewStructure(userA, card.id, "APPROVE", null), /access/);
  await assert.rejects(() => review.reviewStructure(userB, card.id, "REJECT", ""), /comment/);
  await review.reviewStructure(userB, card.id, "REJECT", "Please revise");
  await structure.updateActivity(userC, { id: lower.id, name: "Cost", weight: 50, unitOfMeasure: "ETB", annualTarget: 12000, baseline: 14000, direction: "LOWER_IS_BETTER", responsibleDepartmentIds: [], responsibleUnitLabels: ["Unlisted team"] });
  // Older/manual callers that omit labels must not discard imported labels.
  await structure.updateActivity(userC, { id: lower.id, name: "Cost", weight: 50, unitOfMeasure: "ETB", annualTarget: 12000, baseline: 14000, direction: "LOWER_IS_BETTER", responsibleDepartmentIds: [] });
  assert.deepEqual((await prisma.activity.findUniqueOrThrow({ where: { id: lower.id } })).responsibleUnitLabels, ["Unlisted team"]);
  assert.equal((await prisma.scorecard.findUniqueOrThrow({ where: { id: card.id } })).validatedAt, null);
  await cards.validateScorecardWeights(userC, card.id);
  const simultaneous = await Promise.allSettled([review.submitStructureForReview(userC, card.id), review.submitStructureForReview(adminC, card.id)]);
  assert.equal(simultaneous.filter((result) => result.status === "fulfilled").length, 1);
  await review.reviewStructure(adminB, card.id, "APPROVE", "Ready");
  await assert.rejects(() => structure.createObjective(adminC, { perspectiveId: p.id, name: "Locked", weight: 10 }), /approved/);

  const templateRequest = { scorecardId: card.id, departmentId: C.id, fiscalYear: 2026 };
  const planBook = await loadWorkbook((await excel.buildTemplate(userC, { ...templateRequest, kind: "plans" })).bytes);
  const planSheet = planBook.getWorksheet("Plans")!;
  const column = (planSheet.getRow(1).values as unknown[]).findIndex((value) => typeof value === "string" && value.includes("FY2026-M1"));
  assert.ok(column > 0);
  planSheet.getCell(2, column).value = 100;
  planSheet.getCell(3, column).value = 1000;
  const planRequest = { ...templateRequest, kind: "plans" as const, overwrite: false, validateAfterImport: false, file: { name: "plans.xlsx", bytes: await workbookToBuffer(planBook) } };
  assert.equal((await excel.previewImport(userC, planRequest)).canCommit, true);
  assert.equal((await excel.commitImport(userC, planRequest)).created, 2);
  const flatten = (workspace: Awaited<ReturnType<typeof monthly.getMonthlyWorkspace>>) => workspace.perspectives.flatMap((p) => p.objectives.flatMap((o) => o.activities));
  let workspace = await monthly.getMonthlyWorkspace(userC, card.id);
  assert.equal(flatten(workspace).find((a) => a.id === higher.id)!.plans[0], 100);
  assert.equal(workspace.canEditPlans, true);
  assert.equal(workspace.planStatus, "DRAFT");
  await review.submitPlansForReview(userC, card.id);
  await assert.rejects(() => monthly.saveMonthlyPlans(adminC, card.id, [{ activityId: higher.id, monthIndex: 0, value: 200 }]), /awaiting review/);
  await assert.rejects(() => monthly.initializeMonthlyPlans(userC, card.id), /awaiting review/);
  assert.equal((await excel.previewImport(adminC, planRequest)).canCommit, false);
  await review.reviewPlans(userB, card.id, "APPROVE", "Reviewed calculations");
  assert.equal((await monthly.getMonthlyWorkspace(adminC, card.id)).canEditPlans, false);

  const actualBook = await loadWorkbook((await excel.buildTemplate(userC, { ...templateRequest, kind: "actuals" })).bytes);
  const actualSheet = actualBook.getWorksheet("Actuals")!;
  const actualColumn = (actualSheet.getRow(1).values as unknown[]).findIndex((value) => typeof value === "string" && value.includes("FY2026-M1"));
  actualSheet.getCell(2, actualColumn).value = 80;
  actualSheet.getCell(3, actualColumn).value = 0;
  const actualRequest = { ...planRequest, kind: "actuals" as const, file: { name: "actuals.xlsx", bytes: await workbookToBuffer(actualBook) } };
  assert.equal((await excel.commitImport(adminC, actualRequest)).created, 2);
  workspace = await monthly.getMonthlyWorkspace(adminC, card.id);
  assert.equal(flatten(workspace).find((a) => a.id === higher.id)!.actuals[0], 80);
  assert.equal(flatten(workspace).find((a) => a.id === lower.id)!.actualEntered[0], true);
  assert.equal(flatten(workspace).find((a) => a.id === lower.id)!.achievementPercent, 100);
  assert.equal(workspace.canOverrideActuals, false);
  await assert.rejects(() => monthly.saveMonthlyActuals(adminC, card.id, [{ activityId: higher.id, monthIndex: 0, value: 90 }]), /already recorded/);
  await assert.rejects(() => monthly.saveMonthlyActuals(adminC, card.id, [{ activityId: higher.id, monthIndex: 0, value: 90 }], { onExisting: "CORRECT" }), /permission/);
  actualSheet.getCell(2, actualColumn).value = 99;
  actualSheet.getCell(2, actualColumn + 1).value = 10;
  const reimport = await excel.commitImport(adminC, { ...actualRequest, file: { name: "actuals.xlsx", bytes: await workbookToBuffer(actualBook) } });
  assert.equal(reimport.skipped, 2);
  assert.equal(flatten(await monthly.getMonthlyWorkspace(userC, card.id)).find((a) => a.id === higher.id)!.actuals[0], 80);
  const evaluated = evaluateScorecard((await loadScorecardsForEvaluation({ id: card.id }))[0], [0]);
  assert.equal(evaluated.score, 90);
  const dashboard = await getDepartmentDashboard(userB, { fiscalYear: 2026, monthIndex: 0, departmentId: C.id });
  const dashboardC = dashboard.selected!;
  assert.equal(dashboardC.score, 90);
  assert.equal(dashboardC.unavailableReason, null);
  assert.equal(dashboardC.perspectives[0].score, 90);
  assert.ok((await review.getNotifications(userC)).some((n) => n.kind === "PLANS_APPROVED"));
  // Read-only recent messages must not hide older unread review work.
  await prisma.notification.createMany({ data: Array.from({ length: 35 }, (_, i) => ({
    userId: userB.userId, kind: "STRUCTURE_APPROVED", title: `Read update ${i}`, body: "Test only",
    readAt: new Date(), createdAt: new Date(Date.now() + 60000 + i),
  })) });
  assert.ok((await review.getNotifications(userB, { unreadOnly: true, limit: 30 })).some((n) => n.kind === "PLANS_REVIEW_REQUESTED"));
  const unread = await review.getUnreadNotificationCount(userB);
  const notice = (await review.getNotifications(userB, { unreadOnly: true }))[0];
  await review.markNotificationRead(userC, notice.id);
  assert.equal(await review.getUnreadNotificationCount(userB), unread);
  await review.markNotificationRead(userB, notice.id);
  assert.equal(await review.getUnreadNotificationCount(userB), unread - 1);
  const racingActuals = await Promise.allSettled([
    monthly.saveMonthlyActuals(userC, card.id, [{ activityId: higher.id, monthIndex: 2, value: 10 }]),
    monthly.saveMonthlyActuals(adminC, card.id, [{ activityId: higher.id, monthIndex: 2, value: 20 }]),
  ]);
  assert.equal(racingActuals.filter((result) => result.status === "fulfilled").length, 1);

  await Promise.all([
    monthly.saveMonthlyActuals(system, card.id, [{ activityId: higher.id, monthIndex: 0, value: 81 }], { onExisting: "CORRECT" }),
    monthly.saveMonthlyActuals(system, card.id, [{ activityId: higher.id, monthIndex: 0, value: 82 }], { onExisting: "CORRECT" }),
  ]);
  const corrections = await prisma.auditLog.findMany({ where: { action: "ACTUAL_CORRECTED" } });
  const history = corrections.map((entry) => entry.details as { previousValue: string; newValue: string });
  assert.equal(history.length, 2);
  const firstCorrection = history.find((entry) => entry.previousValue === "80")!;
  assert.ok(firstCorrection);
  const secondCorrection = history.find((entry) => entry.previousValue === firstCorrection.newValue)!;
  assert.ok(secondCorrection, "Concurrent corrections must audit the actual preceding value.");
  const storedActual = await prisma.monthlyActual.findUniqueOrThrow({
    where: { scorecardId_activityId_year_month: { scorecardId: card.id, activityId: higher.id, year: 2026, month: 7 } },
  });
  assert.equal(storedActual.actualValue.toString(), secondCorrection.newValue);
  await review.reopenReview(system, card.id, "STRUCTURE");
  const reopened = await prisma.scorecard.findUniqueOrThrow({ where: { id: card.id } });
  assert.equal(reopened.status, "DRAFT");
  assert.equal(reopened.planStatus, "DRAFT");
  assert.equal(reopened.validatedAt, null);

  const structureBook = await loadWorkbook((await excel.buildTemplate(userC, { kind: "structure", departmentId: C.id, fiscalYear: 2027, scorecardId: "" })).bytes);
  assert.equal(structureBook.getWorksheet("Perspectives")!.getCell(2, 2).value, "Example: Service delivery");
  const activities = structureBook.getWorksheet("Activities")!;
  assert.equal(activities.getCell(3, 3).value, "Example: Average response time");
  activities.getCell(2, 9).value = "Free spelling unit";
  const structureRequest = { ...planRequest, kind: "structure" as const, fiscalYear: 2027, scorecardId: "", validateAfterImport: true, file: { name: "structure.xlsx", bytes: await workbookToBuffer(structureBook) } };
  const preview = await excel.previewImport(userC, structureRequest);
  assert.equal(preview.canCommit, true);
  assert.ok(preview.notes.some((note) => note.includes("Warning") && note.includes("Free spelling unit")));
  const imported = await excel.commitImport(userC, structureRequest);
  const importedCard = (await loadScorecardsForEvaluation({ id: imported.target.scorecardId! }))[0];
  assert.equal(importedCard.status, "DRAFT");
  assert.ok(evaluateScorecard(importedCard, [0]).perspectives[0].objectives[0].activities[0].responsibleUnits.includes("Free spelling unit"));
  await review.submitStructureForReview(userC, importedCard.id);
  assert.ok((await getDepartmentDashboard(userB, { fiscalYear: 2027, departmentId: C.id })).analytics.pendingReviews.some((item) => item.scorecardId === importedCard.id));
  console.log("Integration verified: hierarchy routing, editors/reviewers, returns, locks, imports/display, zero actuals, notifications, dashboard and reopen.");
} finally {
  await prisma?.$disconnect();
  await administrative.query(`DROP DATABASE "${testName}" WITH (FORCE)`);
  await administrative.end();
  console.log("Removed the isolated test database created by this script.");
}
