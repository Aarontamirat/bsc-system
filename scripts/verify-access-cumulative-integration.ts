import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import pg from "pg";

// Apply real migrations and exercise real services in a disposable database.
const testName = `bsc_access_test_${randomUUID().replaceAll("-", "")}`;
const connection = new URL(process.env.DATABASE_URL!);
connection.pathname = "/postgres";
const administrative = new pg.Client({
  connectionString: connection.toString(),
});
await administrative.connect();
await administrative.query(`CREATE DATABASE "${testName}"`);
connection.pathname = `/${testName}`;
process.env.DATABASE_URL = connection.toString();
let prisma: typeof import("../src/lib/prisma").prisma | undefined;

try {
  const setup = new pg.Client({ connectionString: connection.toString() });
  await setup.connect();
  const ids = {
    administration: randomUUID(),
    A: randomUUID(),
    B: randomUUID(),
    C: randomUUID(),
    outsider: randomUUID(),
    userA: randomUUID(),
    userC: randomUUID(),
    system: randomUUID(),
  };
  try {
    const migrations = readdirSync(
      new URL("../prisma/migrations/", import.meta.url),
    )
      .filter((name) => /^\d/.test(name))
      .sort();
    for (const migration of migrations) {
      if (
        migration === "20261106120000_department_access_and_cumulative_targets"
      ) {
        // Existing accounts before migration: root, child, grandchild, unrelated.
        for (const [id, name, parent] of [
          [ids.administration, "Administration", null],
          [ids.A, "A", null],
          [ids.B, "B", ids.A],
          [ids.C, "C", ids.B],
          [ids.outsider, "Unrelated", null],
        ]) {
          await setup.query(
            'INSERT INTO departments (id, name, "parentId", "updatedAt") VALUES ($1, $2, $3, now())',
            [id, name, parent],
          );
        }
        for (const [id, name, department, role] of [
          [ids.userA, "user-a", ids.A, "USER"],
          [ids.userC, "user-c", ids.C, "USER"],
          [ids.system, "system", ids.administration, "ADMIN"],
        ]) {
          await setup.query(
            'INSERT INTO users (id, username, "departmentId", role, "passwordHash", "updatedAt") VALUES ($1, $2, $3, $4::"UserRole", $5, now())',
            [id, name, department, role, "test-only"],
          );
        }
      }
      await setup.query(
        readFileSync(
          new URL(
            `../prisma/migrations/${migration}/migration.sql`,
            import.meta.url,
          ),
          "utf8",
        ),
      );
    }
  } finally {
    await setup.end();
  }

  ({ prisma } = await import("../src/lib/prisma"));
  const cards = await import("../src/lib/services/scorecard.service");
  const structure =
    await import("../src/lib/services/scorecard-structure.service");
  const monthly = await import("../src/lib/services/monthly-data.service");
  const admin = await import("../src/lib/services/admin.service");
  const { resolveDepartmentScope } =
    await import("../src/lib/department-scope");
  const { defaultHomeGrant } =
    await import("../src/lib/department-permissions");
  const { getDepartmentDashboard } =
    await import("../src/lib/services/dashboard.service");
  const { getConsolidatedReport } =
    await import("../src/lib/services/report.service");
  const { evaluateScorecard, loadScorecardsForEvaluation } =
    await import("../src/lib/services/scorecard-evaluation");
  const excel = await import("../src/lib/services/excel-import.service");
  const review = await import("../src/lib/services/review.service");
  const { sumDecimals } = await import("../src/lib/bsc-calculations");
  const { loadWorkbook } = await import("../src/lib/excel/parsing");
  const userA = {
    userId: ids.userA,
    role: "USER" as const,
    departmentId: ids.A,
    canAdministerAllDepartments: false,
  };
  const userC = {
    userId: ids.userC,
    role: "USER" as const,
    departmentId: ids.C,
    canAdministerAllDepartments: false,
  };
  const system = {
    userId: ids.system,
    role: "ADMIN" as const,
    departmentId: ids.administration,
    canAdministerAllDepartments: true,
  };
  assert.deepEqual(
    new Set((await resolveDepartmentScope(userA)).viewableDepartmentIds),
    new Set([ids.A, ids.B]),
    "Migration grants root users only their home and direct child.",
  );
  assert.equal(
    (await resolveDepartmentScope(system)).viewableDepartmentIds.length,
    5,
  );
  await assert.rejects(
    () => getDepartmentDashboard(userA, { departmentId: ids.C }),
    /outside your assigned access/,
  );
  await assert.rejects(
    () => cards.createScorecard(userA, { departmentId: ids.B, year: 2026 }),
    /permission to create/,
  );

  const card = await cards.createScorecard(userC, {
    departmentId: ids.C,
    year: 2026,
  });
  const p1 = await structure.createPerspective(userC, {
    scorecardId: card.id,
    name: "Financial",
    weight: 50,
  });
  const p2 = await structure.createPerspective(userC, {
    scorecardId: card.id,
    name: "Customer",
    weight: 50,
  });
  const o1 = await structure.createObjective(userC, {
    perspectiveId: p1.id,
    name: "Cumulative output",
    weight: 100,
  });
  const o2 = await structure.createObjective(userC, {
    perspectiveId: p2.id,
    name: "Monthly increments",
    weight: 100,
  });
  const snapshot = await structure.createActivity(userC, {
    objectiveId: o1.id,
    name: "YTD output",
    weight: 100,
    unitOfMeasure: "COUNT",
    annualTarget: 1200,
    targetMetricMode: "CUMULATIVE_YTD",
    responsibleDepartmentIds: [ids.C],
  });
  const delta = await structure.createActivity(userC, {
    objectiveId: o2.id,
    name: "Increment output",
    weight: 100,
    unitOfMeasure: "COUNT",
    annualTarget: 1200,
    targetMetricMode: "CUMULATIVE_DELTA",
    responsibleDepartmentIds: [ids.C],
  });
  await cards.validateScorecardWeights(userC, card.id);
  await monthly.initializeMonthlyPlans(userC, card.id);
  const initial = await monthly.getMonthlyWorkspace(userC, card.id);
  const initialActivities = initial.perspectives.flatMap((perspective) =>
    perspective.objectives.flatMap((objective) => objective.activities),
  );
  assert.deepEqual(
    initialActivities.find((activity) => activity.id === snapshot.id)!.plans,
    Array.from({ length: 12 }, (_, index) => (index + 1) * 100),
  );
  assert.deepEqual(
    initialActivities.find((activity) => activity.id === delta.id)!.plans,
    Array(12).fill(100),
  );
  await monthly.saveMonthlyActuals(userC, card.id, [
    { activityId: snapshot.id, monthIndex: 0, value: 80 },
    { activityId: snapshot.id, monthIndex: 1, value: 180 },
    { activityId: snapshot.id, monthIndex: 2, value: 240 },
    { activityId: delta.id, monthIndex: 0, value: 80 },
    { activityId: delta.id, monthIndex: 2, value: 60 },
  ]);
  const incomplete = await getDepartmentDashboard(userC, {
    fiscalYear: 2026,
    monthIndex: 2,
    departmentId: ids.C,
  });
  assert.equal(
    incomplete.selected!.score,
    40,
    "An incomplete delta series cannot earn credit.",
  );
  assert.equal(incomplete.selected!.planVsActual.notEntered, 1);
  assert.equal(
    incomplete.analytics.plannedCells,
    4,
    "Snapshot requires one endpoint; delta requires all three increments.",
  );
  assert.equal(incomplete.analytics.recordedCells, 3);
  await monthly.saveMonthlyActuals(userC, card.id, [
    { activityId: delta.id, monthIndex: 1, value: 100 },
  ]);
  for (const periodKind of ["MONTH", "QUARTER", "YTD"]) {
    const dashboard = await getDepartmentDashboard(userC, {
      fiscalYear: 2026,
      monthIndex: 2,
      departmentId: ids.C,
      periodKind,
    });
    assert.equal(
      dashboard.selected!.score,
      80,
      `${periodKind} uses the same YTD endpoint.`,
    );
    assert.equal(dashboard.selected!.planVsActual.belowPlan, 2);
    assert.equal(dashboard.analytics.cumulativeCount, 2);
    assert.equal(dashboard.trend.points[1].score, 90);
    assert.equal(
      dashboard.selected!.perspectives.reduce(
        (total, perspective) => total + (perspective.weightedContribution ?? 0),
        0,
      ),
      80,
    );
    assert.equal(
      "organization" in dashboard,
      false,
      "Dashboard carries no organization aggregate.",
    );
  }
  const filtered = await getDepartmentDashboard(userC, {
    fiscalYear: 2026,
    monthIndex: 2,
    departmentId: ids.C,
    perspectiveId: p1.id,
  });
  assert.equal(filtered.selected!.activityCount, 1);
  assert.equal(filtered.selected!.score, 80);
  assert.equal(filtered.selected!.perspectives.length, 1);
  assert.equal(filtered.selected!.perspectives[0].weightedContribution, 80, "Filtered pie contributions sum to the displayed perspective score.");
  assert.equal(filtered.analytics.attention.length, 1);
  assert.equal(filtered.analytics.plannedCells, 1);
  assert.equal(filtered.analytics.dataCoverage[0].planned, 1);
  assert.ok(filtered.trend.scopeLabel.includes("Financial"));
  const report = await getConsolidatedReport(userC, {
    departmentId: ids.C,
    fiscalYear: 2026,
    startMonthIndex: 2,
    endMonthIndex: 2,
  });
  const rows = report.groups.flatMap((group) =>
    group.perspectiveGroups.flatMap((perspective) =>
      perspective.objectives.flatMap((objective) => objective.rows),
    ),
  );
  assert.deepEqual(
    rows.map((row) => [row.plan, row.actual, row.achievement]),
    [
      [300, 240, 80],
      [300, 240, 80],
    ],
  );
  assert.deepEqual(
    new Set(rows.map((row) => row.targetMetricMode)),
    new Set(["CUMULATIVE_YTD", "CUMULATIVE_DELTA"]),
  );
  assert.ok(report.columns.includes("targetMetricMode"));
  const evaluated = evaluateScorecard(
    (await loadScorecardsForEvaluation({ id: card.id }))[0],
    [2],
  );
  assert.equal(evaluated.score, filtered.selected!.score);
  await assert.rejects(
    () =>
      structure.updateActivity(userC, {
        id: snapshot.id,
        name: snapshot.name,
        weight: 100,
        unitOfMeasure: "COUNT",
        annualTarget: 1200,
        targetMetricMode: "PERIODIC",
        responsibleDepartmentIds: [ids.C],
      }),
    /cannot change after monthly data/,
  );
  const template = await loadWorkbook(
    (
      await excel.buildTemplate(userC, {
        kind: "plans",
        scorecardId: card.id,
        departmentId: ids.C,
        fiscalYear: 2026,
      })
    ).bytes,
  );
  const sheet = template.getWorksheet("Plans")!;
  const methodColumn = (sheet.getRow(1).values as string[]).indexOf(
    "Target Metric Method",
  );
  assert.ok(methodColumn > 0);
  assert.deepEqual(
    new Set([
      sheet.getCell(2, methodColumn).value,
      sheet.getCell(3, methodColumn).value,
    ]),
    new Set(["CUMULATIVE_YTD", "CUMULATIVE_DELTA"]),
  );

  // A USER can create and delete wherever separately granted, without edit rights.
  const grant = { ...defaultHomeGrant(ids.C), canEdit: false, canDelete: true };
  await admin.setUserDepartmentAccess(system, userA.userId, [grant]);
  const extra = await cards.createScorecard(userA, {
    departmentId: ids.C,
    year: 2028,
  });
  await assert.rejects(
    () =>
      structure.createPerspective(userA, {
        scorecardId: extra.id,
        name: "Forbidden edit",
        weight: 100,
      }),
    /permission to change/,
  );
  await cards.deleteScorecard(userA, extra.id);
  assert.equal(
    (
      await getDepartmentDashboard(userA, {
        departmentId: ids.C,
        fiscalYear: 2026,
        monthIndex: 2,
      })
    ).selected!.isReadOnly,
    true,
  );
  await assert.rejects(
    () =>
      monthly.saveMonthlyPlans(userA, card.id, [
        { activityId: delta.id, monthIndex: 2, value: 500 },
      ]),
    /edit access/,
  );
  await assert.rejects(
    () => admin.setUserDepartmentAccess(userA, userA.userId, []),
    /Administrator privileges/,
  );
  await assert.rejects(
    () =>
      admin.setUserDepartmentAccess(system, userA.userId, [
        { ...grant, canView: false },
      ]),
    /View access is required/,
  );
  await prisma.notification.create({ data: { userId: userA.userId, kind: "STRUCTURE_APPROVED", title: "Scoped scorecard update", body: "C department result", link: `/scorecards/${card.id}` } });
  assert.equal((await review.getNotifications(userA)).length, 1);
  await admin.setUserDepartmentAccess(system, userA.userId, []);
  assert.equal((await review.getNotifications(userA)).length, 0, "Old notifications cannot reveal a department after access is revoked.");
  assert.equal(await review.getUnreadNotificationCount(userA), 0);
  assert.equal(
    (await resolveDepartmentScope(userA)).viewableDepartmentIds.length,
    0,
  );
  await assert.rejects(() => cards.getScorecardById(userA, card.id), /access/);
  assert.equal((await getDepartmentDashboard(userA)).selected, null);
  assert.equal(
    await prisma.auditLog.count({
      where: { action: "DEPARTMENT_ACCESS_UPDATED", entityId: userA.userId },
    }),
    2,
  );

  // Initialization conserves a target that cannot be evenly divided at storage precision.
  const fractionalCard = await cards.createScorecard(userC, { departmentId: ids.C, year: 2030 });
  const fractionalPerspective = await structure.createPerspective(userC, { scorecardId: fractionalCard.id, name: "Fractional increments", weight: 100 });
  const fractionalObjective = await structure.createObjective(userC, { perspectiveId: fractionalPerspective.id, name: "Annual progress", weight: 100 });
  await structure.createActivity(userC, { objectiveId: fractionalObjective.id, name: "Progress", weight: 100, unitOfMeasure: "PERCENT", annualTarget: 100, targetMetricMode: "CUMULATIVE_DELTA", responsibleDepartmentIds: [ids.C] });
  await monthly.initializeMonthlyPlans(userC, fractionalCard.id);
  const fractionalValues = (await monthly.getMonthlyWorkspace(userC, fractionalCard.id)).perspectives[0].objectives[0].activities[0].plans;
  assert.equal(sumDecimals(fractionalValues).toNumber(), 100);
  assert.equal((await getDepartmentDashboard(userC, { departmentId: ids.C, fiscalYear: 2030 })).trend.points.every((point) => point.score === null), true, "Future unreported fiscal periods are not drawn as failed scores.");

  // Account administration remains available while explicit data access is restricted.
  await admin.setUserDepartmentAccess(system, system.userId, [
    {
      ...defaultHomeGrant(ids.administration),
      canCreate: false,
      canEdit: false,
    },
  ]);
  await assert.rejects(() => cards.getScorecardById(system, card.id), /access/);
  await assert.rejects(
    () => cards.createScorecard(system, { departmentId: ids.C, year: 2029 }),
    /access/,
  );
  const created = await admin.createUser(system, {
    username: "new-user",
    departmentId: ids.B,
    role: "USER",
    isActive: true,
    password: "integration-test-password",
  });
  const createdGrants = await prisma.userDepartmentAccess.findMany({
    where: { userId: created.id },
  });
  assert.equal(createdGrants.length, 1);
  assert.equal(
    createdGrants[0].departmentId,
    ids.B,
    "New accounts receive home access; children require explicit assignment.",
  );
  console.log(
    "Integration verified: migration grants, separate rights, revocation, cumulative evaluation, dashboard filters, pie contributions, reports and templates.",
  );
} finally {
  await prisma?.$disconnect();
  await administrative.query(`DROP DATABASE "${testName}" WITH (FORCE)`);
  await administrative.end();
  console.log("Removed the isolated test database created by this script.");
}
