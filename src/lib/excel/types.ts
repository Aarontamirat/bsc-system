/**
 * Shared shapes for the administrator Excel workflows.
 *
 * This module deliberately holds types, labels and sheet names only — no
 * ExcelJS, no Prisma, no `server-only` imports — so the administration page (a
 * client component) and the import service can describe a workbook with the
 * same vocabulary without pulling a workbook library into the browser bundle.
 */

export const IMPORT_KINDS = ["structure", "plans", "actuals"] as const;

export type ImportKind = (typeof IMPORT_KINDS)[number];

export function isImportKind(value: unknown): value is ImportKind {
  return (
    typeof value === "string" &&
    (IMPORT_KINDS as readonly string[]).includes(value)
  );
}

export const IMPORT_KIND_LABELS: Record<ImportKind, string> = {
  structure: "Scorecard structure",
  plans: "Monthly plans",
  actuals: "Monthly actuals",
};

export const IMPORT_KIND_SUMMARIES: Record<ImportKind, string> = {
  structure:
    "Create a department's scorecard for one fiscal year, or replace the structure of an existing unvalidated draft.",
  plans:
    "Load monthly planned values for the activities of one scorecard. Imports save drafts for preview; submit them separately for parent-department approval.",
  actuals:
    "Load monthly actual values for the activities of one scorecard. Values are only written into months that have no recorded actual yet; recorded actuals are left untouched.",
};

/**
 * Sheet names used by every template. `examples` is a teaching sheet: it is
 * written for the administrator and is never read by the importer.
 */
export const TEMPLATE_SHEETS = {
  instructions: "Instructions",
  context: "Context",
  lists: "Lists",
  examples: "Examples",
  perspectives: "Perspectives",
  objectives: "Objectives",
  activities: "Activities",
  plans: "Plans",
  actuals: "Actuals",
} as const;

export const CONTEXT_KEYS = {
  department: "Department",
  fiscalYear: "Fiscal year",
  scorecardId: "Scorecard ID",
} as const;

/** Columns of the structure workbook's three sheets. */
export const STRUCTURE_COLUMNS = {
  perspectiveKey: "Key",
  perspectiveName: "Name",
  perspectiveWeight: "Weight %",
  objectiveKey: "Key",
  objectiveParentKey: "Perspective Key",
  objectiveName: "Name",
  objectiveWeight: "Weight %",
  activityKey: "Key",
  activityParentKey: "Objective Key",
  activityName: "Name",
  activityWeight: "Weight %",
  activityUnit: "Unit of Measure",
  activityDirection: "Direction",
  activityTarget: "Annual Target",
  activityBaseline: "Baseline",
  activityResponsibleUnits: "Responsible Units",
  activityRemark: "Remark",
  activityTargetMetricMode: "Target Metric Method",
} as const;

export const MONTHLY_COLUMNS = {
  activityId: "Activity ID",
  activityName: "Activity",
  perspective: "Perspective",
  objective: "Objective",
  unit: "Unit",
  direction: "Direction",
  weight: "Weight %",
  recorded: "Already recorded",
  targetMetricMode: "Target Metric Method",
} as const;

export type ImportIssue = {
  /** Worksheet the problem was found on. */
  sheet: string;
  /** 1-based row, or `null` when the problem concerns the workbook itself. */
  row: number | null;
  field: string | null;
  value: string | null;
  reason: string;
};

export type ImportConflict = {
  sheet: string;
  row: number;
  description: string;
};

export type ImportTargetMode = "create" | "replace" | "update";

export type ImportTarget = {
  scorecardId: string | null;
  departmentId: string;
  departmentName: string;
  fiscalYear: number;
  mode: ImportTargetMode;
};

export type ImportPreview = {
  kind: ImportKind;
  target: ImportTarget;
  /** Rows the workbook offered, before empty rows were skipped. */
  sheetRows: number;
  created: number;
  updated: number;
  unchanged: number;
  /**
   * Actuals left untouched because the month already had a recorded value.
   * An import never overwrites an actual, regardless of who runs it.
   */
  skipped: number;
  conflicts: ImportConflict[];
  issues: ImportIssue[];
  canCommit: boolean;
  /** True when committing would overwrite something that already exists. */
  requiresOverwrite: boolean;
  notes: string[];
};

export type ImportOutcome = {
  kind: ImportKind;
  target: ImportTarget;
  created: number;
  updated: number;
  unchanged: number;
  /** Actuals skipped because a value was already recorded for that month. */
  skipped: number;
  /** Set when the import also ran scorecard validation. */
  validated: boolean;
  message: string;
};

export type ImportDepartmentOption = {
  id: string;
  name: string;
};

export type ImportScorecardOption = {
  id: string;
  departmentId: string;
  departmentName: string;
  year: number;
  validated: boolean;
  hasMonthlyData: boolean;
  label: string;
};

/** Everything the administration page needs to render its pickers. */
export type ImportOptionsDto = {
  canImport: boolean;
  /** Why importing is unavailable, when it is. */
  restriction: string | null;
  /** Departments this actor may write a scorecard structure into. */
  departments: ImportDepartmentOption[];
  /** Scorecards this actor may load monthly plans or actuals into. */
  scorecards: ImportScorecardOption[];
  fiscalYears: number[];
  currentFiscalYear: number;
};
