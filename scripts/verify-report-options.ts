import assert from "node:assert/strict";

import {
  calculateObjectiveScore,
  calculatePerspectiveScore,
  calculateScorecard,
  getPerformanceStatus,
  type PerformanceStatus,
} from "../src/lib/bsc-calculations";
import {
  REPORT_STATUSES,
  parseReportOptions,
  resolveReportOptions,
  unavailableColumnsForLevel,
  type ReportOptions,
} from "../src/lib/report-options";
import {
  REPORT_COLUMN_KEYS,
  reconcileReportColumns,
  type ReportColumnKey,
} from "../src/lib/report-columns";
import {
  applyReportViews,
  buildReportFilterTree,
  countStructure,
} from "../src/lib/report-views";
import type {
  ReportDepartmentGroup,
  ReportObjectiveGroup,
  ReportPerspectiveGroup,
  ReportRow,
} from "../src/lib/report-types";

/**
 * Report options verification.
 *
 * The options are the part of reporting a reader is most entitled to trust: a
 * filtered report must never look like a complete one, and a summarised report
 * must never state a figure the calculation engine did not produce. This script
 * pins down both.
 *
 * The fixtures below are built by running the real engine, exactly as
 * `evaluateScorecard` does, so the "summarised figures came from the engine"
 * assertions compare `applyReportViews` output against arithmetic performed by
 * `calculateScorecard` rather than against numbers copied into this file.
 *
 * It needs no database and no environment variables:
 *
 *   npm run test:options
 */

type ActivityFixture = {
  id: string;
  name: string;
  unit: "ETB" | "COUNT" | "PERCENT";
  weight: number;
  plan: number;
  actual: number;
};

type ObjectiveFixture = {
  id: string;
  name: string;
  weight: number;
  activities: ActivityFixture[];
};

type PerspectiveFixture = {
  id: string;
  name: string;
  weight: number;
  objectives: ObjectiveFixture[];
};

/**
 * Financial (60%)
 *   Budget execution (100%)
 *     ETB  70%  plan 100  actual 100  -> achievement 100
 *     ETB  30%  plan 100  actual  50  -> achievement  50
 *
 * Customer (40%)
 *   Service quality (50%)
 *     COUNT   100%  plan  10  actual   5  -> achievement 50
 *   Turnaround (30%)
 *     PERCENT 100%  plan 100  actual  80  -> achievement 80
 *   Not yet planned (20%)
 *     ETB     100%  plan   0  actual   0  -> NO PLAN, excluded from its parent
 *
 * Every figure this file asserts is derived from the engine below, not typed in
 * by hand, so a change in the scoring rules fails this test rather than passing
 * it silently.
 */
const FIXTURE: PerspectiveFixture[] = [
  {
    id: "per-financial",
    name: "Financial",
    weight: 60,
    objectives: [
      {
        id: "obj-budget",
        name: "Budget execution",
        weight: 100,
        activities: [
          {
            id: "act-spend",
            name: "Spend against plan",
            unit: "ETB",
            weight: 70,
            plan: 100,
            actual: 100,
          },
          {
            id: "act-forecast",
            name: "Forecast accuracy",
            unit: "ETB",
            weight: 30,
            plan: 100,
            actual: 50,
          },
        ],
      },
    ],
  },
  {
    id: "per-customer",
    name: "Customer",
    weight: 40,
    objectives: [
      {
        id: "obj-quality",
        name: "Service quality",
        weight: 50,
        activities: [
          {
            id: "act-complaints",
            name: "Complaints resolved",
            unit: "COUNT",
            weight: 100,
            plan: 10,
            actual: 5,
          },
        ],
      },
      {
        id: "obj-turnaround",
        name: "Turnaround",
        weight: 30,
        activities: [
          {
            id: "act-sla",
            name: "SLA met",
            unit: "PERCENT",
            weight: 100,
            plan: 100,
            actual: 80,
          },
        ],
      },
      {
        id: "obj-unplanned",
        name: "Not yet planned",
        weight: 20,
        activities: [
          {
            id: "act-nothing",
            name: "Nothing planned",
            unit: "ETB",
            weight: 100,
            plan: 0,
            actual: 0,
          },
        ],
      },
    ],
  },
];

function zeros(): number[] {
  return Array.from({ length: 12 }, () => 0);
}

function flags(): boolean[] {
  return Array.from({ length: 12 }, () => false);
}

function activityRow(
  perspective: PerspectiveFixture,
  objective: ObjectiveFixture,
  activity: ActivityFixture,
  result: {
    achievementPercent: number | null;
    weightedScore: number;
    status: PerformanceStatus;
  },
): ReportRow {
  return {
    key: `sc-1:${activity.id}`,
    departmentId: "dept-1",
    departmentName: "Finance & Planning",
    perspectiveId: perspective.id,
    perspectiveName: perspective.name,
    perspectiveWeight: perspective.weight,
    objectiveId: objective.id,
    objectiveName: objective.name,
    objectiveWeight: objective.weight,
    activityId: activity.id,
    activityName: activity.name,
    unit: activity.unit,
    direction: "HIGHER_IS_BETTER",
    weight: activity.weight,
    baseline: 0,
    annualTarget: 0,
    responsibleUnits: ["Finance & Planning"],
    plans: zeros(),
    actuals: zeros(),
    planEntered: flags(),
    actualEntered: flags(),
    plan: activity.plan,
    actual: activity.actual,
    achievement: result.achievementPercent,
    rawAchievement: result.achievementPercent,
    score: result.weightedScore,
    status: result.status,
  };
}

/**
 * Builds the report groups by running the engine over the fixture — the same
 * arithmetic `evaluateScorecard` performs, so the figures carried on the
 * objective and perspective rows are the engine's own.
 */
function buildFixtureGroups(): {
  groups: ReportDepartmentGroup[];
  scorecardScore: number;
} {
  const scorecardInput = {
    perspectives: FIXTURE.map((perspective) => ({
      name: perspective.name,
      weight: perspective.weight,
      objectives: perspective.objectives.map((objective) => ({
        name: objective.name,
        weight: objective.weight,
        activities: objective.activities.map((activity) => ({
          unitOfMeasure: activity.unit,
          weight: activity.weight,
          plan: activity.plan,
          actual: activity.actual,
        })),
      })),
    })),
  };

  const scorecardResult = calculateScorecard(scorecardInput);

  const perspectiveGroups: ReportPerspectiveGroup[] = FIXTURE.map(
    (perspective, perspectiveIndex) => {
      const perspectiveResult = calculatePerspectiveScore({
        name: perspective.name,
        weight: perspective.weight,
        objectives: perspective.objectives.map((objective) => ({
          name: objective.name,
          weight: objective.weight,
          activities: objective.activities.map((activity) => ({
            unitOfMeasure: activity.unit,
            weight: activity.weight,
            plan: activity.plan,
            actual: activity.actual,
          })),
        })),
      });

      const scorecardPerspective = scorecardResult.perspectives[perspectiveIndex];

      assert.ok(
        scorecardPerspective,
        "calculateScorecard must preserve perspective order.",
      );
      assert.equal(
        perspectiveResult.score.toString(),
        scorecardPerspective.score.toString(),
        "calculatePerspectiveScore must agree with calculateScorecard.",
      );

      const objectives: ReportObjectiveGroup[] = perspective.objectives.map(
        (objective) => {
          const objectiveResult = calculateObjectiveScore({
            name: objective.name,
            weight: objective.weight,
            activities: objective.activities.map((activity) => ({
              unitOfMeasure: activity.unit,
              weight: activity.weight,
              plan: activity.plan,
              actual: activity.actual,
            })),
          });

          const rows = objective.activities.map((activity, activityIndex) => {
            const activityResult = objectiveResult.activities[activityIndex];

            assert.ok(activityResult, "Order must be preserved.");

            return activityRow(perspective, objective, activity, {
              achievementPercent: activityResult.achievementPercent
                ? Number(activityResult.achievementPercent)
                : null,
              weightedScore: Number(activityResult.weightedScore),
              status: activityResult.status,
            });
          });

          return {
            id: objective.id,
            name: objective.name,
            weight: objective.weight,
            achievementPercent: objectiveResult.hasPlan
              ? Number(objectiveResult.score)
              : null,
            score: objectiveResult.hasPlan
              ? Number(objectiveResult.weightedScore)
              : null,
            rows,
          };
        },
      );

      return {
        id: perspective.id,
        name: perspective.name,
        weight: perspective.weight,
        achievementPercent: perspectiveResult.hasPlan
          ? Number(perspectiveResult.score)
          : null,
        score: perspectiveResult.hasPlan
          ? Number(perspectiveResult.weightedScore)
          : null,
        objectives,
      };
    },
  );

  return {
    groups: [
      {
        key: "sc-1",
        departmentId: "dept-1",
        departmentName: "Finance & Planning",
        scorecardId: "sc-1",
        scorecardLabel: "Finance & Planning — FY2027/2028",
        validated: true,
        status: "APPROVED",
        planStatus: "APPROVED",
        score: Number(scorecardResult.score),
        scoreUnavailableReason: null,
        activityCount: 5,
        perspectiveGroups,
      },
    ],
    scorecardScore: Number(scorecardResult.score),
  };
}

function options(overrides: Partial<ReportOptions> = {}): ReportOptions {
  return {
    level: "full",
    showMonthly: false,
    showSections: true,
    hideUnplanned: false,
    statuses: [...REPORT_STATUSES],
    perspectiveIds: [],
    objectiveIds: [],
    isFiltered: false,
    ...overrides,
  };
}

function allRows(groups: ReportDepartmentGroup[]): ReportRow[] {
  return groups.flatMap((group) =>
    group.perspectiveGroups.flatMap((perspective) =>
      perspective.objectives.flatMap((objective) => objective.rows),
    ),
  );
}

const { groups: baseGroups, scorecardScore } = buildFixtureGroups();

/* -------------------------------------------------------------------------- */
/* 1. The fixture itself, so later assertions rest on verified ground          */
/* -------------------------------------------------------------------------- */

{
  assert.equal(
    scorecardScore,
    75.5,
    "The fixture's consolidated score must be the engine's own: Financial 51 + Customer 24.5.",
  );

  // Customer is renormalised over its two planned objectives (50 + 30 = 80),
  // which is what makes 49 / 0.8 = 61.25 rather than 49.
  const customer = baseGroups[0].perspectiveGroups[1];

  assert.equal(
    customer.achievementPercent,
    61.25,
    "An objective with no plan must be excluded and the rest renormalised.",
  );
  assert.equal(customer.score, 24.5, "Customer contributes 24.5 of the 75.5.");

  const unplanned = customer.objectives[2];

  assert.equal(
    unplanned.achievementPercent,
    null,
    "An objective with no plan has no achievement, not a zero.",
  );
  assert.equal(unplanned.score, null, "…and no weighted contribution.");

  assert.equal(allRows(baseGroups).length, 5, "Five activities exist.");
}

/* -------------------------------------------------------------------------- */
/* 2. Default options are a no-op                                              */
/* -------------------------------------------------------------------------- */

{
  const view = applyReportViews(baseGroups, options());

  assert.equal(view.visibleRows, 5, "Every activity is still reported.");
  assert.equal(view.hidden.activities, 0, "Nothing is hidden by default.");
  assert.equal(view.hidden.objectives, 0);
  assert.equal(view.hidden.perspectives, 0);
  assert.equal(view.notices.length, 0, "A default report needs no explanation.");
  assert.equal(
    allRows(view.groups).length,
    5,
    "The structure is returned unchanged.",
  );

  const context = countStructure(view.groups);

  assert.deepEqual(
    context,
    { perspectives: 2, objectives: 4, activities: 5 },
    "The structure totals describe the untouched report.",
  );
}

/* -------------------------------------------------------------------------- */
/* 3. Row filters                                                              */
/* -------------------------------------------------------------------------- */

{
  const view = applyReportViews(baseGroups, options({ hideUnplanned: true }));
  const rows = allRows(view.groups);

  assert.equal(rows.length, 4, "The unplanned activity is hidden.");
  assert.ok(
    rows.every((row) => row.status !== "NO_PLAN"),
    "Hiding unplanned rows must remove exactly the NO_PLAN rows.",
  );
  assert.equal(view.hidden.byReason.unplanned, 1);
  assert.equal(
    view.hidden.activities,
    1,
    "One activity was withheld, and it is reported as withheld.",
  );

  // The objective left with no visible activity disappears with it, rather than
  // being printed as an empty heading.
  assert.equal(view.hidden.objectives, 1);
  assert.equal(view.groups[0].perspectiveGroups[1].objectives.length, 2);
  assert.equal(
    view.groups[0].score,
    scorecardScore,
    "Hiding rows must never change the scorecard's score.",
  );
}

{
  const view = applyReportViews(
    baseGroups,
    options({ statuses: ["GREEN"], isFiltered: true }),
  );
  const rows = allRows(view.groups);

  assert.ok(rows.length > 0, "The fixture contains a green activity.");
  assert.ok(
    rows.every((row) => row.status === "GREEN"),
    "Only the selected status survives.",
  );
  assert.equal(
    view.visibleStatusCounts.GREEN,
    rows.length,
    "The status summary counts the rows in view.",
  );
  assert.equal(
    view.visibleStatusCounts.YELLOW + view.visibleStatusCounts.RED,
    0,
    "A filtered-out status has no rows in view.",
  );

  const red = applyReportViews(
    baseGroups,
    options({ statuses: ["RED"], isFiltered: true }),
  );
  const redRows = allRows(red.groups);

  assert.equal(
    redRows.length,
    2,
    "Two activities are below the yellow threshold: 50 of 100 and 5 of 10.",
  );
  assert.ok(
    redRows.every((row) => row.status === "RED"),
    "Both are red.",
  );
  assert.equal(
    red.groups[0].score,
    scorecardScore,
    "Filtering to red rows leaves the consolidated score alone.",
  );
}

/* -------------------------------------------------------------------------- */
/* 4. Perspective and objective selection                                      */
/* -------------------------------------------------------------------------- */

{
  const view = applyReportViews(
    baseGroups,
    options({ perspectiveIds: ["per-customer"], isFiltered: true }),
  );

  assert.equal(
    view.groups[0].perspectiveGroups.length,
    1,
    "Only the selected perspective is reported.",
  );
  assert.equal(view.groups[0].perspectiveGroups[0].id, "per-customer");
  assert.equal(view.hidden.perspectives, 1);
  assert.equal(
    view.hidden.activities,
    2,
    "The unselected perspective's two activities are withheld with it.",
  );
  assert.equal(
    view.hidden.byReason.selection,
    1,
    "One perspective was withheld for not being selected.",
  );
  assert.equal(view.groups[0].score, scorecardScore, "The score is untouched.");
}

{
  const view = applyReportViews(
    baseGroups,
    options({ objectiveIds: ["obj-turnaround"], isFiltered: true }),
  );
  const rows = allRows(view.groups);

  assert.equal(rows.length, 1, "Only the selected objective has rows.");
  assert.equal(rows[0].objectiveId, "obj-turnaround");
  assert.equal(
    view.groups[0].perspectiveGroups.length,
    1,
    "The perspective that lost every objective is dropped.",
  );
  assert.equal(
    view.groups[0].perspectiveGroups[0].objectives.length,
    1,
    "…and so are its sibling objectives.",
  );
  assert.equal(
    view.hidden.activities,
    4,
    "The four activities belonging to unselected objectives are withheld.",
  );
  assert.equal(view.hidden.perspectives, 1);
}

{
  // A perspective id that does not exist can only ever narrow the report to
  // nothing, which is reported as such rather than being ignored.
  const view = applyReportViews(
    baseGroups,
    options({ perspectiveIds: ["per-nonexistent"], isFiltered: true }),
  );

  assert.equal(view.groups[0].perspectiveGroups.length, 0);
  assert.equal(view.visibleRows, 0);
  assert.equal(view.hidden.perspectives, 2);
}

/* -------------------------------------------------------------------------- */
/* 5. Summary levels state the engine's figures, not derived ones              */
/* -------------------------------------------------------------------------- */

{
  const source = baseGroups[0];
  const view = applyReportViews(baseGroups, options({ level: "objective" }));
  const rows = allRows(view.groups);

  assert.equal(rows.length, 4, "One row per objective.");
  assert.equal(
    view.hidden.byReason.level,
    5,
    "The five activities are reported as withheld by the level, not silently dropped.",
  );

  // Every summarised figure must equal the value the engine carried up.
  const sourceObjectives = source.perspectiveGroups.flatMap(
    (perspective) => perspective.objectives,
  );

  rows.forEach((row, index) => {
    const objective = sourceObjectives[index];

    assert.ok(objective, "Order must be preserved.");
    assert.equal(row.objectiveId, objective.id);
    assert.equal(row.weight, objective.weight, "The objective's own weight.");
    assert.equal(
      row.achievement,
      objective.achievementPercent,
      `Achievement for ${objective.name} must be the engine's figure.`,
    );
    assert.equal(
      row.score,
      objective.score ?? 0,
      `Weighted score for ${objective.name} must be the engine's figure.`,
    );
    assert.equal(
      row.status,
      objective.achievementPercent === null
        ? "NO_PLAN"
        : getPerformanceStatus(objective.achievementPercent),
      `Status for ${objective.name} must follow the engine's achievement.`,
    );
  });

  // The unplanned objective keeps its own verdict at summary level too.
  const unplannedRow = rows.find((row) => row.objectiveId === "obj-unplanned");

  assert.ok(unplannedRow, "The unplanned objective is still listed.");
  assert.equal(unplannedRow.achievement, null);
  assert.equal(unplannedRow.status, "NO_PLAN");
}

{
  const view = applyReportViews(baseGroups, options({ level: "perspective" }));
  const rows = allRows(view.groups);

  assert.equal(rows.length, 2, "One row per perspective.");
  assert.equal(
    rows[0].achievement,
    85,
    "Financial's achievement is the engine's: Weight 60, achievement 85.",
  );
  assert.equal(rows[0].score, 51, "…contributing 51 to the 75.5 total.");
  assert.equal(rows[1].achievement, 61.25, "Customer is renormalised to 61.25.");
  assert.equal(rows[1].score, 24.5);
  assert.equal(
    rows[0].score + rows[1].score,
    scorecardScore,
    "The headline rows must add up to the consolidated score exactly.",
  );
}

/* -------------------------------------------------------------------------- */
/* 6. A summary row never invents a plan or actual total                       */
/* -------------------------------------------------------------------------- */

{
  const view = applyReportViews(baseGroups, options({ level: "objective" }));
  const rows = allRows(view.groups);

  // The fixture measures its activities in ETB, COUNT and PERCENT. Adding them
  // would be meaningless, so a summary row must carry no total at all — and the
  // service removes those columns rather than printing a sum.
  assert.ok(
    rows.every((row) => row.plan === 0 && row.actual === 0),
    "A summary row carries no plan or actual total.",
  );
  assert.ok(
    rows.every((row) => row.planEntered.every((flag) => flag === false)),
    "…and no monthly figures either.",
  );

  const unavailable = unavailableColumnsForLevel("objective");

  for (const key of ["unit", "baseline", "plan", "actual", "responsibleUnits"]) {
    assert.ok(
      unavailable.includes(key),
      `${key} must be unavailable at objective level.`,
    );
  }

  assert.deepEqual(
    unavailableColumnsForLevel("full"),
    [],
    "Full detail can state every column.",
  );

  // The columns that remain are all unit-free, which is what makes a summary
  // row honest.
  const remaining = REPORT_COLUMN_KEYS.filter(
    (key): key is ReportColumnKey =>
      !(unavailable as readonly string[]).includes(key),
  );

  assert.deepEqual(
    remaining,
    [
      "period",
      "department",
      "perspective",
      "objective",
      "activity",
      "weight",
      "achievement",
      "weightedScore",
      "status",
    ],
    "Only unit-free columns survive a summary level.",
  );
}

/* -------------------------------------------------------------------------- */
/* 7. Filtering composes, and reports each reason separately                   */
/* -------------------------------------------------------------------------- */

{
  const view = applyReportViews(
    baseGroups,
    options({
      level: "objective",
      hideUnplanned: true,
      statuses: ["YELLOW"],
      isFiltered: true,
    }),
  );
  const rows = allRows(view.groups);

  assert.deepEqual(
    rows.map((row) => row.objectiveId),
    ["obj-budget", "obj-turnaround"],
    "Budget execution (85%) and Turnaround (80%) are yellow; Service quality (50%) is not.",
  );
  assert.equal(
    view.hidden.byReason.level,
    5,
    "Every activity was summarised away.",
  );
  assert.equal(
    view.hidden.byReason.unplanned,
    1,
    "The unplanned objective is counted as unplanned, not as filtered-by-status.",
  );
  assert.equal(
    view.hidden.byReason.status,
    1,
    "Only Service quality was removed by the status filter.",
  );
  assert.equal(
    view.hidden.activities,
    5,
    "No activity survives a summary level.",
  );
}

/* -------------------------------------------------------------------------- */
/* 8. Filter tree                                                             */
/* -------------------------------------------------------------------------- */

{
  const tree = buildReportFilterTree(baseGroups);

  assert.equal(tree.perspectives.length, 2);
  assert.equal(tree.perspectives[1].objectiveCount, 3);
  assert.equal(
    tree.perspectives[1].activityCount,
    3,
    "The tree counts activities so the panel can describe the selection.",
  );
  assert.equal(tree.perspectives[1].objectives[2].name, "Not yet planned");
}

/* -------------------------------------------------------------------------- */
/* 9. Parsing options from a query string                                     */
/* -------------------------------------------------------------------------- */

{
  const defaults = parseReportOptions({});

  assert.equal(defaults.level, "full");
  assert.equal(defaults.monthlyOverride, null, "Months stay automatic.");
  assert.equal(defaults.showSections, true, "Headers default to shown.");
  assert.equal(defaults.hideUnplanned, false);
  assert.deepEqual(defaults.statuses, [...REPORT_STATUSES]);
  assert.deepEqual(defaults.perspectiveIds, []);
  assert.deepEqual(defaults.objectiveIds, []);
  assert.deepEqual(defaults.rejected, [], "Nothing to report on a clean query.");

  const explicit = parseReportOptions({
    level: "perspective",
    monthly: "0",
    sections: "0",
    hideUnplanned: "1",
    status: "RED,GREEN",
    perspectives: "p1,p2",
    objectives: "o1",
  });

  assert.equal(explicit.level, "perspective");
  assert.equal(explicit.monthlyOverride, false);
  assert.equal(explicit.showSections, false);
  assert.equal(explicit.hideUnplanned, true);
  assert.deepEqual(explicit.statuses, ["RED", "GREEN"]);
  assert.deepEqual(explicit.perspectiveIds, ["p1", "p2"]);
  assert.deepEqual(explicit.objectiveIds, ["o1"]);

  const junk = parseReportOptions({
    level: "everything",
    monthly: "maybe",
    status: "PURPLE",
    perspectives: "p1,p1",
  });

  assert.equal(junk.level, "full", "An unknown level falls back to full detail.");
  assert.equal(junk.monthlyOverride, null, "An unknown month flag is ignored.");
  assert.deepEqual(
    junk.statuses,
    [...REPORT_STATUSES],
    "An unrecognised status must not empty the report.",
  );
  assert.deepEqual(
    junk.perspectiveIds,
    ["p1"],
    "Identifiers are de-duplicated so a row cannot render twice.",
  );
  assert.deepEqual(
    junk.rejected,
    ["level=everything", "monthly=maybe", "status=PURPLE"],
    "Everything ignored is reported, so the user is told.",
  );
}

/* -------------------------------------------------------------------------- */
/* 10. Resolving options against the period                                   */
/* -------------------------------------------------------------------------- */

{
  // The historical default: a short period shows its months, a long one does
  // not, and nothing the user asked for is overridden.
  assert.equal(
    resolveReportOptions(parseReportOptions({}), { monthCount: 3 }).showMonthly,
    true,
    "A short period shows month columns by default.",
  );
  assert.equal(
    resolveReportOptions(parseReportOptions({}), { monthCount: 12 }).showMonthly,
    false,
    "A full year does not.",
  );

  // A summary level cannot state a month column, whatever the query asked for.
  const forced = resolveReportOptions(
    parseReportOptions({ level: "objective", monthly: "1" }),
    { monthCount: 3 },
  );

  assert.equal(
    forced.showMonthly,
    false,
    "A summary level refuses month columns even when they are requested.",
  );
  assert.equal(forced.isFiltered, true, "A summary level is a filter.");

  assert.equal(
    resolveReportOptions(parseReportOptions({}), { monthCount: 3 }).isFiltered,
    false,
    "The default report is not filtered.",
  );

  assert.equal(
    resolveReportOptions(
      parseReportOptions({ status: "RED" }),
      { monthCount: 3 },
    ).isFiltered,
    true,
    "A status filter marks the report as filtered.",
  );
}

/* -------------------------------------------------------------------------- */
/* 11. Column reconciliation                                                  */
/* -------------------------------------------------------------------------- */

{
  const full = [...REPORT_COLUMN_KEYS];

  // A single-department report drops the department column: it would repeat the
  // same value on every row.
  const single = reconcileReportColumns({
    requested: full,
    multiDepartment: false,
    unavailable: [],
  });

  assert.ok(!single.includes("department"), "Single-department drops it.");
  assert.ok(single.includes("period"), "…and keeps everything else.");

  // A consolidated report restores it in canonical position, even when it was
  // deliberately switched off, because a row would otherwise be unattributable.
  const consolidated = reconcileReportColumns({
    requested: full.filter((key) => key !== "department"),
    multiDepartment: true,
    unavailable: [],
  });

  assert.ok(consolidated.includes("department"), "Multi-department restores it.");
  assert.deepEqual(
    consolidated,
    full,
    "…in canonical order, matching the order the report is built in.",
  );

  // Summary levels drop the columns stated in an activity's own unit, and the
  // canonical order of what remains is preserved.
  const summary = reconcileReportColumns({
    requested: full,
    multiDepartment: false,
    unavailable: unavailableColumnsForLevel("objective"),
  });

  assert.ok(!summary.includes("plan"), "A summary row carries no plan column.");
  assert.ok(!summary.includes("actual"), "…nor an actual column.");
  assert.ok(summary.includes("status"), "…but it does carry a status.");
  assert.deepEqual(
    summary,
    full.filter(
      (key) =>
        !unavailableColumnsForLevel("objective").includes(key) &&
        key !== "department",
    ),
    "Order is the canonical one, so screen, CSV and PDF agree.",
  );

  // Every level's forbidden columns must actually be selectable columns, or a
  // typo would silently do nothing.
  for (const level of ["full", "objective", "perspective"] as const) {
    for (const key of unavailableColumnsForLevel(level)) {
      assert.ok(
        (REPORT_COLUMN_KEYS as readonly string[]).includes(key),
        `${key} is not a report column.`,
      );
    }
  }
}

console.log("Report options verification completed successfully.");
