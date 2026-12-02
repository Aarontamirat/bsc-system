import type { PerformanceStatus } from "@/lib/bsc-calculations";
import { measurementDirectionLabel } from "@/lib/measurement";
import { TARGET_METRIC_DEFINITIONS } from "@/lib/target-metric";
import type { ReportColumnKey } from "@/lib/report-columns";
import type { ReportRow } from "@/lib/report-types";
import { formatUnitValue, formatDecimalNumber } from "@/lib/units";

/**
 * How a report cell is written down.
 *
 * The CSV file and the PDF export both build their contents here instead of
 * each formatting values their own way. They previously disagreed: the export
 * pushed every column through a number formatter, so the Perspective,
 * Objective, Activity, Department, Status and Responsible units columns — all
 * of them text — printed as "N/A" in the generated PDF, and the status colours
 * never matched because the cell no longer held a status code.
 *
 * The rule is one formatter per column type:
 *
 *  - identity and label columns print their text untouched;
 *  - a percentage prints its own sign;
 *  - a measured value prints in its unit of measure;
 *  - a value that is genuinely absent prints an em dash, never a zero.
 */

/** Printed wording for each status, matching the badges on screen. */
export const STATUS_LABELS: Record<PerformanceStatus, string> = {
  GREEN: "Green",
  YELLOW: "Yellow",
  RED: "Red",
  NO_PLAN: "No plan",
};

export function formatReportNumber(
  value: number | string | null | undefined,
): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "—";
  }

  return formatDecimalNumber(value);
}

/**
 * The stored value behind a cell, before formatting.
 *
 * A spreadsheet wants `1234.5` in a cell, not `1,234.5`, so the CSV export
 * reads this rather than the printed form and the number stays summable.
 */
export function reportCellRaw(
  row: ReportRow,
  column: ReportColumnKey,
  periodIdentifier: string,
): string | number | null {
  switch (column) {
    case "period":
      return periodIdentifier;
    case "department":
      return row.departmentName;
    case "perspective":
      return row.perspectiveName;
    case "objective":
      return row.objectiveName;
    case "activity":
      return row.activityName;
    case "unit":
      return row.unit;
    case "direction":
      // The stored code, so a spreadsheet column filters and pivots on the
      // same value the database holds.
      return row.direction;
    case "targetMetricMode":
      return row.targetMetricMode ?? "PERIODIC";
    case "weight":
      return row.weight;
    case "baseline":
      return row.baselineExact ?? row.baseline;
    case "plan":
      return row.planExact ?? row.plan;
    case "actual":
      return row.actualExact ?? row.actual;
    case "achievement":
      return row.achievement;
    case "weightedScore":
      return row.score;
    case "status":
      // The stored code, not the printed wording: a spreadsheet column is
      // easier to filter and pivot on `NO_PLAN` than on `No plan`.
      return row.status;
    case "responsibleUnits":
      return row.responsibleUnits.length > 0
        ? row.responsibleUnits.join("; ")
        : null;
    default:
      return null;
  }
}

/** The printed form of a cell, matching the on-screen table. */
export function reportCellText(
  row: ReportRow,
  column: ReportColumnKey,
  periodIdentifier: string,
): string {
  const raw = reportCellRaw(row, column, periodIdentifier);

  if (raw === null || raw === undefined) {
    return "—";
  }

  switch (column) {
    case "weight":
      return `${formatReportNumber(row.weight)}%`;
    case "achievement":
      // Null was handled above, so this is a real percentage.
      return `${formatReportNumber(row.achievement)}%`;
    case "baseline":
    case "plan":
    case "actual":
      // Report the unit's own format: money carries the ETB prefix, a
      // percentage carries its sign, everything else stays a plain number.
      return formatUnitValue(raw as number | string, row.unit);
    case "weightedScore":
      return formatReportNumber(row.score);
    case "status":
      return STATUS_LABELS[row.status];
    case "direction":
      // The printed wording, matching the column on screen.
      return measurementDirectionLabel(row.direction);
    case "targetMetricMode":
      return TARGET_METRIC_DEFINITIONS[row.targetMetricMode ?? "PERIODIC"].label;
    default:
      return String(raw);
  }
}

/**
 * The printed form of one month of the monthly breakdown.
 *
 * A month the activity was never planned for prints blank rather than as a
 * zero plan: the two mean different things, and only a planned month takes
 * part in the score. A stored zero is a real entry and still prints as `0`.
 */
export function reportMonthlyCellText(
  row: ReportRow,
  monthIndex: number,
  kind: "plan" | "actual",
): string {
  if (kind === "plan") {
    return row.planEntered[monthIndex]
      ? formatReportNumber(row.plansExact?.[monthIndex] ?? row.plans[monthIndex] ?? 0)
      : "—";
  }

  return row.actualEntered[monthIndex]
    ? formatReportNumber(row.actualsExact?.[monthIndex] ?? row.actuals[monthIndex] ?? 0)
    : "—";
}

/** The stored value behind a monthly breakdown cell, or null when unrecorded. */
export function reportMonthlyCellRaw(
  row: ReportRow,
  monthIndex: number,
  kind: "plan" | "actual",
): number | string | null {
  if (kind === "plan") {
    return row.planEntered[monthIndex]
      ? (row.plansExact?.[monthIndex] ?? row.plans[monthIndex] ?? 0)
      : null;
  }

  return row.actualEntered[monthIndex]
    ? (row.actualsExact?.[monthIndex] ?? row.actuals[monthIndex] ?? 0)
    : null;
}

/** The printed wording for a status, as the report badges show it. */
export function reportStatusLabel(status: PerformanceStatus): string {
  return STATUS_LABELS[status];
}

export type ReportStatusStyle = {
  fillColor: [number, number, number];
  textColor: [number, number, number];
};

/**
 * The colours of a status cell in the PDF.
 *
 * Accepts either the stored code or the printed wording, so a cell keeps its
 * colour whichever form reaches it.
 */
export function reportStatusStyle(status: string): ReportStatusStyle {
  const normalized = status.trim().toUpperCase().replace(/\s+/g, "_");

  switch (normalized) {
    case "GREEN":
      return { fillColor: [220, 252, 231], textColor: [22, 101, 52] };
    case "YELLOW":
      return { fillColor: [254, 249, 195], textColor: [133, 77, 14] };
    case "RED":
      return { fillColor: [254, 226, 226], textColor: [153, 27, 27] };
    default:
      return { fillColor: [241, 245, 249], textColor: [71, 85, 105] };
  }
}

/**
 * RFC 4180-compatible CSV escaping, plus protection against CSV formula
 * injection when the exported file is opened in spreadsheet software.
 *
 * A value starting with `=`, `+`, `-` or `@` is a formula to Excel and Sheets;
 * prefixing it with an apostrophe keeps a department or activity name that
 * happens to start with one of those characters from executing.
 */
export function escapeCsvField(
  value: string | number | null | undefined,
): string {
  if (value === null || value === undefined) {
    return '""';
  }

  let stringValue = String(value);

  if (/^[=+\-@]/.test(stringValue)) {
    stringValue = `'${stringValue}`;
  }

  return `"${stringValue.replace(/"/g, '""')}"`;
}
