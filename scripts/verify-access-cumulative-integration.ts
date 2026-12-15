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
  const { getConsolidatedReport, getPerformanceWeightTrace } =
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
  assert.equal(
    filtered.selected!.perspectives[0].weightedContribution,
    80,
    "Filtered pie contributions sum to the displayed perspective score.",
  );
  assert.equal(filtered.analytics.attention.length, 1);
  assert.equal(filtered.analytics.plannedCells, 1);
  assert.equal(filtered.analytics.dataCoverage[0].planned, 1);
  assert.ok(filtered.trend.scopeLabel.includes("Financial"));
  const reportQuery = {
    departmentId: ids.C,
    fiscalYear: 2026,
    startMonthIndex: 2,
    endMonthIndex: 2,
  };
  const report = await getConsolidatedReport(userC, reportQuery);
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
  const allocationKinds = [
    "scorecard",
    "perspective",
    "objective",
    "activity",
    "perspective",
    "objective",
    "activity",
  ];
  assert.deepEqual(
    report.performanceWeightAllocations.map((row) => row.kind),
    allocationKinds,
  );
  for (const row of report.performanceWeightAllocations) {
    assert.equal(row.structureStatus, "DRAFT");
    assert.equal(row.planStatus, "DRAFT");
    assert.ok(row.allocation?.asOf.allocatedWeight);
  }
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

  await review.submitStructureForReview(userC, card.id);
  await review.reviewStructure(system, card.id, "APPROVE", null);
  const awaitingPlans = await getConsolidatedReport(userC, reportQuery);
  assert.deepEqual(
    awaitingPlans.performanceWeightAllocations.map((row) => row.kind),
    allocationKinds,
  );
  for (const row of awaitingPlans.performanceWeightAllocations) {
    assert.equal(row.structureStatus, "APPROVED");
    assert.equal(row.planStatus, "DRAFT");
    assert.ok(row.allocation?.asOf.allocatedWeight);
  }
  await review.submitPlansForReview(userC, card.id);
  await review.reviewPlans(system, card.id, "APPROVE", null);
  const approvedReport = await getConsolidatedReport(userC, reportQuery);
  assert.equal(approvedReport.overallScore, report.overallScore);
  assert.deepEqual(
    approvedReport.performanceWeightAllocations.map((row) => row.kind),
    allocationKinds,
  );
  const scorecardAllocation =
    approvedReport.performanceWeightAllocations[0].allocation;
  assert.equal(scorecardAllocation?.asOf.allocatedWeight, "25");
  assert.equal(scorecardAllocation?.asOf.score, "20");
  assert.deepEqual(
    report.performanceWeightAllocations.map((row) => row.allocation),
    approvedReport.performanceWeightAllocations.map((row) => row.allocation),
  );
  for (const row of approvedReport.performanceWeightAllocations.slice(1)) {
    assert.equal(row.annualWeight, "50");
    assert.equal(row.annualTarget, row.kind === "activity" ? "1200" : null);
    const allocation = row.allocation;
    assert.ok(allocation);
    assert.deepEqual(allocation.monthly, [allocation.range]);
    assert.equal(
      allocation.range.target,
      row.kind === "activity" ? "100" : null,
    );
    assert.equal(
      allocation.range.actual,
      row.kind === "activity" ? "60" : null,
    );
    assert.equal(Number(allocation.range.score), 2.5);
    assert.equal(
      allocation.asOf.target,
      row.kind === "activity" ? "300" : null,
    );
    assert.equal(
      allocation.asOf.actual,
      row.kind === "activity" ? "240" : null,
    );
    assert.equal(allocation.asOf.allocatedWeight, "12.5");
    assert.equal(allocation.asOf.score, "10");
  }
  const filteredReport = await getConsolidatedReport(userC, {
    ...reportQuery,
    perspectives: p2.id,
  });
  assert.deepEqual(
    filteredReport.performanceWeightAllocations.map((row) => row.name),
    ["Scorecard total", p2.name, o2.name, delta.name],
  );
  assert.deepEqual(
    filteredReport.performanceWeightAllocations[0].allocation,
    scorecardAllocation,
  );
  const summaryReport = await getConsolidatedReport(userC, {
    ...reportQuery,
    level: "objective",
  });
  assert.deepEqual(
    summaryReport.performanceWeightAllocations.map((row) => row.kind),
    ["scorecard", "objective", "objective"],
  );
  const perspectiveReport = await getConsolidatedReport(userC, {
    ...reportQuery,
    level: "perspective",
  });
  assert.deepEqual(
    perspectiveReport.performanceWeightAllocations.map((row) => row.kind),
    ["scorecard", "perspective", "perspective"],
  );

  const traceQuery = {
    scorecardId: card.id,
    rowKey: approvedReport.performanceWeightAllocations[0].key,
    startMonthIndex: "2",
    endMonthIndex: "2",
    period: "as-of",
  };
  const scorecardTrace = await getPerformanceWeightTrace(userC, traceQuery);
  assert.deepEqual(scorecardTrace?.result, scorecardAllocation?.asOf);
  assert.deepEqual(
    scorecardTrace?.contributors.map(({ name }) => name),
    [p1.name, p2.name],
  );
  assert.equal(
    scorecardTrace?.steps.find((step) => step.label === "Total earned points")
      ?.expression,
    "10 + 10",
  );
  for (const row of approvedReport.performanceWeightAllocations.slice(1)) {
    for (const period of ["range", "month-2", "as-of"]) {
      const trace = await getPerformanceWeightTrace(userC, {
        ...traceQuery,
        rowKey: row.key,
        period,
      });
      assert.deepEqual(
        trace?.result,
        period === "as-of" ? row.allocation?.asOf : row.allocation?.range,
      );
      assert.equal(trace?.steps[0].result, row.annualWeight);
      if (row.kind === "activity") {
        assert.equal(
          trace?.inputs[2].target,
          row.targetMetricMode === "CUMULATIVE_YTD" ? "300" : "100",
        );
        assert.equal(
          trace?.inputs[2].actual,
          row.targetMetricMode === "CUMULATIVE_YTD" ? "240" : "60",
        );
        assert.equal(trace?.inputs.length, 12);
      }
    }
  }
  assert.equal(
    await getPerformanceWeightTrace(userC, {
      ...traceQuery,
      period: "month-1",
    }),
    null,
  );
  assert.equal(
    await getPerformanceWeightTrace(userC, {
      ...traceQuery,
      rowKey: "unknown",
    }),
    null,
  );
  assert.equal(
    (
      await getPerformanceWeightTrace(userC, {
        ...traceQuery,
        period: "annual",
      })
    )?.steps[0].result,
    "100",
  );

  // Mix independent schedules, units and directions in the same approved hierarchy.
  const mixedCard = await cards.createScorecard(userC, {
    departmentId: ids.C,
    year: 2025,
  });
  const servicePerspective = await structure.createPerspective(userC, {
    scorecardId: mixedCard.id,
    name: "Service",
    weight: 60,
  });
  const costPerspective = await structure.createPerspective(userC, {
    scorecardId: mixedCard.id,
    name: "Cost",
    weight: 40,
  });
  const serviceObjective = await structure.createObjective(userC, {
    perspectiveId: servicePerspective.id,
    name: "Service quality",
    weight: 50,
  });
  const completionObjective = await structure.createObjective(userC, {
    perspectiveId: servicePerspective.id,
    name: "Completion",
    weight: 50,
  });
  const costObjective = await structure.createObjective(userC, {
    perspectiveId: costPerspective.id,
    name: "Spend slower",
    weight: 100,
  });
  const rate = await structure.createActivity(userC, {
    objectiveId: serviceObjective.id,
    name: "Quality rate",
    weight: 90,
    unitOfMeasure: "PERCENT",
    annualTarget: 90,
    responsibleDepartmentIds: [ids.C],
  });
  const volume = await structure.createActivity(userC, {
    objectiveId: serviceObjective.id,
    name: "Delivery count",
    weight: 10,
    unitOfMeasure: "COUNT",
    annualTarget: 600,
    targetMetricMode: "CUMULATIVE_YTD",
    responsibleDepartmentIds: [ids.C],
  });
  const completion = await structure.createActivity(userC, {
    objectiveId: completionObjective.id,
    name: "Work completed",
    weight: 100,
    unitOfMeasure: "COUNT",
    annualTarget: 300,
    targetMetricMode: "CUMULATIVE_DELTA",
    responsibleDepartmentIds: [ids.C],
  });
  const cost = await structure.createActivity(userC, {
    objectiveId: costObjective.id,
    name: "Monthly cost",
    weight: 100,
    unitOfMeasure: "ETB",
    annualTarget: 1000,
    direction: "LOWER_IS_BETTER",
    responsibleDepartmentIds: [ids.C],
  });
  await cards.validateScorecardWeights(userC, mixedCard.id);
  await monthly.saveMonthlyPlans(userC, mixedCard.id, [
    ...[80, 100, 90].map((value, monthIndex) => ({
      activityId: rate.id,
      monthIndex,
      value,
    })),
    ...[100, 200, 300].map((value, monthIndex) => ({
      activityId: volume.id,
      monthIndex,
      value,
    })),
    ...[50, 50, 100].map((value, monthIndex) => ({
      activityId: completion.id,
      monthIndex,
      value,
    })),
    ...[100, 200].map((value, monthIndex) => ({
      activityId: cost.id,
      monthIndex,
      value,
    })),
  ]);
  await monthly.saveMonthlyActuals(userC, mixedCard.id, [
    ...[100, 80].map((value, monthIndex) => ({
      activityId: rate.id,
      monthIndex,
      value,
    })),
    ...[80, 200, 280].map((value, monthIndex) => ({
      activityId: volume.id,
      monthIndex,
      value,
    })),
    ...[40, 40, 90].map((value, monthIndex) => ({
      activityId: completion.id,
      monthIndex,
      value,
    })),
    ...[0, 250].map((value, monthIndex) => ({
      activityId: cost.id,
      monthIndex,
      value,
    })),
  ]);
  await review.submitStructureForReview(userC, mixedCard.id);
  await review.reviewStructure(system, mixedCard.id, "APPROVE", null);
  await review.submitPlansForReview(userC, mixedCard.id);
  await review.reviewPlans(system, mixedCard.id, "APPROVE", null);

  const mixedQuery = {
    scorecardId: mixedCard.id,
    fiscalYear: 2025,
    startMonthIndex: 1,
    endMonthIndex: 1,
  };
  const mixed = await getConsolidatedReport(userC, mixedQuery);
  assert.equal(mixed.overallScore, 80.6);
  assert.deepEqual(
    mixed.performanceWeightAllocations.map((row) => [
      row.name,
      row.assignedWeight,
      row.annualWeight,
      row.allocation?.range.allocatedWeight,
      row.allocation?.range.score,
      row.allocation?.asOf.allocatedWeight,
      row.allocation?.asOf.score,
    ]),
    [
      ["Scorecard total", null, "100", "23.5", "18.9", "41", "35.4"],
      [servicePerspective.name, 60, "60", "15.5", "12.5", "29", "25"],
      [serviceObjective.name, 50, "30", "10.5", "8.5", "19", "17"],
      [rate.name, 90, "27", "10", "8", "18", "16"],
      [volume.name, 10, "3", "0.5", "0.5", "1", "1"],
      [completionObjective.name, 50, "30", "5", "4", "10", "8"],
      [completion.name, 100, "30", "5", "4", "10", "8"],
      [costPerspective.name, 40, "40", "8", "6.4", "12", "10.4"],
      [costObjective.name, 100, "40", "8", "6.4", "12", "10.4"],
      [cost.name, 100, "40", "8", "6.4", "12", "10.4"],
    ],
  );
  const greenOnly = await getConsolidatedReport(userC, {
    ...mixedQuery,
    status: "GREEN",
  });
  assert.equal(greenOnly.overallScore, mixed.overallScore);
  assert.deepEqual(
    greenOnly.performanceWeightAllocations,
    mixed.performanceWeightAllocations
      .slice(0, 5)
      .filter((row) => row.name !== rate.name),
    "Visibility filters retain the full figures for the parents they show.",
  );
  const missingActual = await getConsolidatedReport(userC, {
    ...mixedQuery,
    startMonthIndex: 2,
    endMonthIndex: 2,
  });
  assert.equal(
    missingActual.performanceWeightAllocations[0].allocation?.range
      .allocatedWeight,
    "19.5",
  );
  assert.equal(
    missingActual.performanceWeightAllocations[0].allocation?.range.score,
    null,
  );
  assert.equal(
    missingActual.performanceWeightAllocations[0].allocation?.range.knownScore,
    "9.4",
  );
  const missingTarget = await getConsolidatedReport(userC, {
    ...mixedQuery,
    startMonthIndex: 3,
    endMonthIndex: 3,
  });
  assert.equal(
    missingTarget.performanceWeightAllocations[0].allocation?.range
      .allocatedWeight,
    null,
  );
  assert.equal(
    missingTarget.performanceWeightAllocations[0].allocation?.range
      .knownAllocatedWeight,
    "0",
  );
  assert.equal(
    missingTarget.performanceWeightAllocations[0].allocation?.range.score,
    null,
  );
  assert.equal(
    await getPerformanceWeightTrace(userC, {
      ...traceQuery,
      scorecardId: mixedCard.id,
    }),
    null,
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
  await prisma.notification.create({
    data: {
      userId: userA.userId,
      kind: "STRUCTURE_APPROVED",
      title: "Scoped scorecard update",
      body: "C department result",
      link: `/scorecards/${card.id}`,
    },
  });
  assert.equal((await review.getNotifications(userA)).length, 1);
  await admin.setUserDepartmentAccess(system, userA.userId, []);
  assert.equal(
    (await review.getNotifications(userA)).length,
    0,
    "Old notifications cannot reveal a department after access is revoked.",
  );
  assert.equal(await review.getUnreadNotificationCount(userA), 0);
  assert.equal(
    (await resolveDepartmentScope(userA)).viewableDepartmentIds.length,
    0,
  );
  await assert.rejects(() => cards.getScorecardById(userA, card.id), /access/);
  assert.equal((await getDepartmentDashboard(userA)).selected, null);
  assert.deepEqual(
    (await getConsolidatedReport(userA, mixedQuery))
      .performanceWeightAllocations,
    [],
  );
  assert.equal(
    await getPerformanceWeightTrace(userA, {
      ...traceQuery,
      scorecardId: mixedCard.id,
      rowKey: mixed.performanceWeightAllocations[0].key,
    }),
    null,
  );
  assert.equal(
    await prisma.auditLog.count({
      where: { action: "DEPARTMENT_ACCESS_UPDATED", entityId: userA.userId },
    }),
    2,
  );

  // Initialization conserves a target that cannot be evenly divided at storage precision.
  const fractionalCard = await cards.createScorecard(userC, {
    departmentId: ids.C,
    year: 2030,
  });
  const fractionalPerspective = await structure.createPerspective(userC, {
    scorecardId: fractionalCard.id,
    name: "Fractional increments",
    weight: 100,
  });
  const fractionalObjective = await structure.createObjective(userC, {
    perspectiveId: fractionalPerspective.id,
    name: "Annual progress",
    weight: 100,
  });
  await structure.createActivity(userC, {
    objectiveId: fractionalObjective.id,
    name: "Progress",
    weight: 100,
    unitOfMeasure: "PERCENT",
    annualTarget: 100,
    targetMetricMode: "CUMULATIVE_DELTA",
    responsibleDepartmentIds: [ids.C],
  });
  await monthly.initializeMonthlyPlans(userC, fractionalCard.id);
  const fractionalValues = (
    await monthly.getMonthlyWorkspace(userC, fractionalCard.id)
  ).perspectives[0].objectives[0].activities[0].plans;
  assert.equal(sumDecimals(fractionalValues).toNumber(), 100);
  assert.equal(
    (
      await getDepartmentDashboard(userC, {
        departmentId: ids.C,
        fiscalYear: 2030,
      })
    ).trend.points.every((point) => point.score === null),
    true,
    "Future unreported fiscal periods are not drawn as failed scores.",
  );
  assert.deepEqual(
    (
      await getConsolidatedReport(userC, reportQuery)
    ).performanceWeightAllocations.map((row) => row.key),
    approvedReport.performanceWeightAllocations.map((row) => row.key),
    "Allocation stays within the selected fiscal year.",
  );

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
