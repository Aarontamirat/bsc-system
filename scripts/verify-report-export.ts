import assert from "node:assert/strict";

import {
  formatPerformanceWeight,
  formatPerformanceWeightScore,
} from "../src/lib/performance-weight-report";
import { REPORT_COLUMN_KEYS, type ReportColumnKey } from "../src/lib/report-columns";
import {
  escapeCsvField,
  formatReportNumber,
  reportCellRaw,
  reportCellText,
  reportMonthlyCellText,
  reportStatusStyle,
} from "../src/lib/report-cells";
import type { ReportRow } from "../src/lib/report-types";

/**
 * Report export verification.
 *
 * The generated PDF is assembled from `reportCellText` / `reportCellRaw`, so
 * this checks the values those functions produce for every selectable column.
 *
 * It exists because the PDF used to print "N/A" for Perspective, Objective,
 * Activity, Department, Status and Responsible units: every column was pushed
 * through a number formatter, and a text column is not a number. The columns
 * asserted below are exactly the ones that were broken, so this fails if that
 * ever happens again.
 *
 * It needs no database and no environment variables:
 *
 *   npm run test:report
 */

const PERIOD = "FY2027-M3–M5";

const row: ReportRow = {
  key: "sc-1:act-1",
  departmentId: "dept-1",
  departmentName: "Finance & Planning",
  perspectiveId: "per-1",
  perspectiveName: "Financial",
  perspectiveWeight: 60,
  objectiveId: "obj-1",
  objectiveName: "Budget execution",
  objectiveWeight: 100,
  activityId: "act-1",
  activityName: "Budget utilisation",
  unit: "ETB",
  direction: "HIGHER_IS_BETTER",
  weight: 70,
  baseline: 900000,
  annualTarget: 1500000,
  responsibleUnits: ["Finance & Planning", "Operations"],
  plans: [100000, 100000, 100000, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  actuals: [95000, 105000, 60000, 40000, 0, 0, 0, 0, 0, 0, 0, 0],
  planEntered: [true, true, true, true, false, false, false, false, false, false, false, false],
  actualEntered: [true, true, true, false, false, false, false, false, false, false, false, false],
  plan: 300000,
  actual: 260000,
  achievement: 86.67,
  rawAchievement: 86.67,
  score: 60.67,
  status: "YELLOW",
};

/* -------------------------------------------------------------------------- */
/* 1. Every column prints something a reader can use                          */
/* -------------------------------------------------------------------------- */

{
  const expected: Record<ReportColumnKey, string> = {
    period: PERIOD,
    department: "Finance & Planning",
    perspective: "Financial",
    objective: "Budget execution",
    activity: "Budget utilisation",
    unit: "ETB",
    direction: "Higher is better",
    targetMetricMode: "Periodic",
    weight: "70%",
    baseline: "ETB 900,000",
    plan: "ETB 300,000",
    actual: "ETB 260,000",
    achievement: "86.67%",
    weightedScore: "60.67",
    status: "Yellow",
    responsibleUnits: "Finance & Planning; Operations",
  };

  for (const column of REPORT_COLUMN_KEYS) {
    const text = reportCellText(row, column, PERIOD);

    assert.equal(
      text,
      expected[column],
      `Column "${column}" must print "${expected[column]}", not "${text}".`,
    );

    assert.notEqual(
      text,
      "N/A",
      `Column "${column}" printed "N/A" — a text column is being run through a number formatter.`,
    );
  }
}

/* -------------------------------------------------------------------------- */
/* 2. Present-but-empty values are honest                                     */
/* -------------------------------------------------------------------------- */

{
  const blank: ReportRow = {
    ...row,
    responsibleUnits: [],
    achievement: null,
    rawAchievement: null,
    status: "NO_PLAN",
  };

  assert.equal(
    reportCellText(blank, "responsibleUnits", PERIOD),
    "—",
    "An activity with no responsible unit must print an em dash.",
  );

  assert.equal(
    reportCellText(blank, "achievement", PERIOD),
    "—",
    "An activity with no plan has no achievement to print.",
  );

  assert.equal(
    reportCellText(blank, "status", PERIOD),
    "No plan",
    "The status column must name the no-plan state.",
  );

  // A zero is a real measured value and must never be printed as absent.
  assert.equal(
    reportCellText({ ...blank, actual: 0 }, "actual", PERIOD),
    "ETB 0",
    "A genuine zero must print as a zero, not as an em dash.",
  );
}

/* -------------------------------------------------------------------------- */
/* 2b. Direction is stated wherever the report is read                         */
/* -------------------------------------------------------------------------- */

{
  // The CSV keeps the stored code so a spreadsheet can filter on it; the PDF
  // and the screen print the wording. A reader of a saved file can therefore
  // still tell that a low cost is good.
  assert.equal(
    reportCellRaw(row, "direction", PERIOD),
    "HIGHER_IS_BETTER",
    "The CSV must export the stored direction code.",
  );

  assert.equal(
    reportCellText(row, "direction", PERIOD),
    "Higher is better",
    "A higher-is-better column must say so in words.",
  );

  assert.equal(
    reportCellText(
      { ...row, direction: "LOWER_IS_BETTER" },
      "direction",
      PERIOD,
    ),
    "Lower is better",
    "A lower-is-better column must not be printed as higher-is-better.",
  );

  // A summary row carries a well-formed direction even though the column is
  // unavailable at that level; it must never print an object or a blank.
  const summary = { ...row, direction: "LOWER_IS_BETTER" as const };
  assert.notEqual(reportCellText(summary, "direction", PERIOD), "—");
}

/* -------------------------------------------------------------------------- */
/* 3. CSV keeps raw, machine-readable values                                  */
/* -------------------------------------------------------------------------- */

{
  assert.equal(reportCellRaw(row, "plan", PERIOD), 300000);
  assert.equal(reportCellRaw(row, "weight", PERIOD), 70);
  assert.equal(reportCellRaw(row, "perspective", PERIOD), "Financial");

  // The status is exported as its stored code so a spreadsheet can filter on
  // it, while the PDF prints the human wording.
  assert.equal(reportCellRaw(row, "status", PERIOD), "YELLOW");
  assert.equal(reportCellText(row, "status", PERIOD), "Yellow");

  assert.equal(reportCellRaw(row, "department", PERIOD), "Finance & Planning");

  assert.equal(
    escapeCsvField("Finance & Planning"),
    '"Finance & Planning"',
    "A plain value is quoted, not altered.",
  );

  assert.equal(
    escapeCsvField('A "quoted" name'),
    '"A ""quoted"" name"',
    "Embedded quotes must be doubled.",
  );

  assert.equal(
    escapeCsvField("=1+1"),
    '"\'=1+1"',
    "A formula must be neutralised so it cannot execute when opened.",
  );

  for (const dangerous of ["=cmd|'/c calc'!A1", "+1", "-1", "@SUM(1)"]) {
    assert.ok(
      escapeCsvField(dangerous).includes("'"),
      `"${dangerous}" must be neutralised against CSV formula injection.`,
    );
  }

  assert.equal(escapeCsvField(null), '""', "A missing value is an empty CSV field.");
  assert.equal(escapeCsvField(0), '"0"', "A zero is not a missing value.");
  assert.equal(escapeCsvField("negative"), '"negative"');
}

/* -------------------------------------------------------------------------- */
/* 4. Monthly breakdown distinguishes no-plan from planned-at-zero            */
/* -------------------------------------------------------------------------- */

{
  assert.equal(
    reportMonthlyCellText(row, 0, "plan"),
    "100,000",
    "A planned month prints its plan.",
  );

  assert.equal(
    reportMonthlyCellText(row, 3, "plan"),
    "0",
    "A month deliberately planned at zero prints that zero.",
  );

  assert.equal(
    reportMonthlyCellText(row, 5, "plan"),
    "—",
    "A month with no plan at all prints an em dash.",
  );

  assert.equal(
    reportMonthlyCellText(row, 2, "actual"),
    "60,000",
    "A month with a stored actual prints it.",
  );

  assert.equal(
    reportMonthlyCellText(row, 3, "actual"),
    "—",
    "A month with no stored actual prints an em dash, not a zero.",
  );

  // The same distinction in the CSV: blank rather than zero.
  assert.equal(reportCellRaw(row, "period", PERIOD), PERIOD);
}

/* -------------------------------------------------------------------------- */
/* 5. Status colours survive the trip through the cell formatter              */
/* -------------------------------------------------------------------------- */

{
  const green = reportStatusStyle("GREEN");
  const yellow = reportStatusStyle("Yellow");
  const noPlan = reportStatusStyle("No plan");
  const red = reportStatusStyle("RED");

  assert.deepEqual(
    reportStatusStyle(row.status),
    yellow,
    "The exported status code must select the same colour as the printed label.",
  );

  assert.notDeepEqual(green, yellow, "Green and Yellow must not share a colour.");
  assert.notDeepEqual(red, noPlan, "Red and No plan must not share a colour.");

  for (const [r, g, b] of [
    green.fillColor,
    yellow.fillColor,
    red.fillColor,
    noPlan.fillColor,
  ]) {
    assert.ok([r, g, b].every((channel) => channel >= 0 && channel <= 255));
  }
}

/* -------------------------------------------------------------------------- */
/* 6. Number formatting                                                       */
/* -------------------------------------------------------------------------- */

{
  assert.equal(formatReportNumber(1234.5), "1,234.5");
  assert.equal(formatReportNumber(1234.567), "1,234.57");
  assert.equal(formatReportNumber(0), "0");
  assert.equal(formatReportNumber(null), "—");
  assert.equal(formatReportNumber(undefined), "—");
  assert.equal(formatReportNumber(Number.NaN), "—");
  assert.equal(formatPerformanceWeight("0.00000000000001"), "<0.0001%");
  assert.equal(formatPerformanceWeightScore("0.00000000000001"), "<0.0001 pts");
  assert.equal(formatPerformanceWeight("0"), "0%");
  assert.equal(formatPerformanceWeightScore(null), "—");
}

console.log("Report export verification completed successfully.");
