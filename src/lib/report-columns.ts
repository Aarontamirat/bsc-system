/**
 * Selectable report columns.
 *
 * A consolidated report is assembled from these keys, in this order, and the
 * exact same selection drives the on-screen table, the CSV export and the PDF
 * export so a printed report and an exported file always show identical
 * columns.
 */

export const REPORT_COLUMN_KEYS = [
  "period",
  "department",
  "perspective",
  "objective",
  "activity",
  "unit",
  "direction",
  "targetMetricMode",
  "weight",
  "baseline",
  "plan",
  "actual",
  "achievement",
  "weightedScore",
  "status",
  "responsibleUnits",
] as const;

export type ReportColumnKey = (typeof REPORT_COLUMN_KEYS)[number];

export type ReportColumnDefinition = {
  key: ReportColumnKey;
  label: string;
  /** Short label used in dense export headers. */
  shortLabel: string;
  description: string;
  /** Identity columns cannot be deselected — a row must say what it measures. */
  required: boolean;
  align: "left" | "right" | "center";
  /** Only meaningful when the report spans more than one department. */
  multiDepartmentOnly: boolean;
};

export const REPORT_COLUMNS: Record<ReportColumnKey, ReportColumnDefinition> = {
  targetMetricMode: {
    key: "targetMetricMode", label: "Target metric method", shortLabel: "Target method",
    description: "Periodic values, running YTD totals, or monthly increments accumulated since July.",
    required: false, align: "left", multiDepartmentOnly: false,
  },
  period: {
    key: "period",
    label: "Period",
    shortLabel: "Period",
    description:
      "Fiscal period identifier such as FY2027-M3, so an exported row can always be traced back to one month.",
    required: false,
    align: "center",
    multiDepartmentOnly: false,
  },
  department: {
    key: "department",
    label: "Department",
    shortLabel: "Dept",
    description: "Owning department of the scorecard.",
    required: false,
    align: "left",
    multiDepartmentOnly: true,
  },
  perspective: {
    key: "perspective",
    label: "Perspective",
    shortLabel: "Perspective",
    description: "Balanced scorecard perspective.",
    required: true,
    align: "left",
    multiDepartmentOnly: false,
  },
  objective: {
    key: "objective",
    label: "Objective",
    shortLabel: "Objective",
    description: "Strategic objective inside the perspective.",
    required: true,
    align: "left",
    multiDepartmentOnly: false,
  },
  activity: {
    key: "activity",
    label: "Activity / KPI",
    shortLabel: "Activity",
    description: "The measured activity.",
    required: true,
    align: "left",
    multiDepartmentOnly: false,
  },
  unit: {
    key: "unit",
    label: "Unit of measure",
    shortLabel: "Unit",
    description:
      "PERCENT, COUNT, NUMBER, MINUTE, HOUR or ETB (Ethiopian Birr).",
    required: false,
    align: "center",
    multiDepartmentOnly: false,
  },
  direction: {
    key: "direction",
    label: "Direction",
    shortLabel: "Direction",
    description:
      "Whether a higher or a lower actual is better. Achievement is calculated in this direction before it is capped at 100%.",
    required: false,
    align: "center",
    multiDepartmentOnly: false,
  },
  weight: {
    key: "weight",
    label: "Weight %",
    shortLabel: "Weight %",
    description: "Activity weight inside its objective.",
    required: false,
    align: "right",
    multiDepartmentOnly: false,
  },
  baseline: {
    key: "baseline",
    label: "Baseline",
    shortLabel: "Baseline",
    description: "Baseline value recorded on the activity.",
    required: false,
    align: "right",
    multiDepartmentOnly: false,
  },
  plan: {
    key: "plan",
    label: "Plan",
    shortLabel: "Plan",
    description: "Consolidated plan for the selected period.",
    required: false,
    align: "right",
    multiDepartmentOnly: false,
  },
  actual: {
    key: "actual",
    label: "Actual",
    shortLabel: "Actual",
    description: "Consolidated actual for the selected period.",
    required: false,
    align: "right",
    multiDepartmentOnly: false,
  },
  achievement: {
    key: "achievement",
    label: "Reported achievement %",
    shortLabel: "Achievement %",
    description:
      "Actual / Plan x 100 for a higher-is-better indicator, or Plan / Actual x 100 for a lower-is-better one, capped at 100%. Over-achievement never inflates this figure.",
    required: false,
    align: "right",
    multiDepartmentOnly: false,
  },
  weightedScore: {
    key: "weightedScore",
    label: "Weighted score",
    shortLabel: "Score",
    description:
      "Reported achievement / 100 x weight. Never exceeds the activity's own weight.",
    required: false,
    align: "right",
    multiDepartmentOnly: false,
  },
  status: {
    key: "status",
    label: "Status",
    shortLabel: "Status",
    description: "Green (>= 100%), Yellow (>= 80%), Red, or No plan.",
    required: false,
    align: "center",
    multiDepartmentOnly: false,
  },
  responsibleUnits: {
    key: "responsibleUnits",
    label: "Responsible units",
    shortLabel: "Responsible",
    description: "Departments accountable for the activity.",
    required: false,
    align: "left",
    multiDepartmentOnly: false,
  },
};

export const DEFAULT_REPORT_COLUMNS: ReportColumnKey[] = [
  "period",
  "department",
  "perspective",
  "objective",
  "activity",
  "unit",
  "direction",
  "targetMetricMode",
  "weight",
  "plan",
  "actual",
  "achievement",
  "weightedScore",
  "status",
];

export function isReportColumnKey(value: string): value is ReportColumnKey {
  return (REPORT_COLUMN_KEYS as readonly string[]).includes(value);
}

/**
 * Parses the `columns` query parameter. Unknown keys are ignored rather than
 * rejected, and required identity columns are always restored, so a hand-edited
 * URL can at worst ask for fewer columns — never for a report with no rows
 * identifiable.
 */
export function parseReportColumns(value: string | null | undefined): {
  columns: ReportColumnKey[];
  rejected: string[];
} {
  if (value === null || value === undefined || value.trim() === "") {
    return { columns: [...DEFAULT_REPORT_COLUMNS], rejected: [] };
  }

  const requested = value
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  const rejected = requested.filter((entry) => !isReportColumnKey(entry));
  const accepted = new Set(
    requested.filter((entry): entry is ReportColumnKey =>
      isReportColumnKey(entry),
    ),
  );

  for (const key of REPORT_COLUMN_KEYS) {
    if (REPORT_COLUMNS[key].required) {
      accepted.add(key);
    }
  }

  // Always return canonical order so screen, CSV and PDF agree.
  return {
    columns: REPORT_COLUMN_KEYS.filter((key) => accepted.has(key)),
    rejected,
  };
}

export function serializeReportColumns(columns: ReportColumnKey[]): string {
  return columns.join(",");
}

/**
 * Narrows a requested column set to one the report can honestly render.
 *
 * Two rules, both applied on the server so the table, the CSV and the PDF
 * cannot disagree about them:
 *
 *  - A column the chosen detail level cannot state is dropped. Plan, actual,
 *    baseline, unit and responsible units are all expressed in an activity's
 *    own unit of measure, so a summary row cannot carry them.
 *  - A column declared multi-department-only is dropped from a
 *    single-department report and restored to a consolidated one, because a
 *    consolidated report must say which department each row belongs to.
 *
 * Canonical order is preserved, so the column set is also the display order.
 */
export function reconcileReportColumns(options: {
  requested: ReportColumnKey[];
  multiDepartment: boolean;
  unavailable: readonly string[];
}): ReportColumnKey[] {
  const kept = options.requested.filter(
    (key) =>
      !options.unavailable.includes(key) &&
      !(REPORT_COLUMNS[key].multiDepartmentOnly && !options.multiDepartment),
  );

  if (
    options.multiDepartment &&
    REPORT_COLUMN_KEYS.some(
      (key) => REPORT_COLUMNS[key].multiDepartmentOnly && !kept.includes(key),
    )
  ) {
    // Re-inserted in canonical position rather than at the front, so a
    // consolidated report still reads left to right.
    return REPORT_COLUMN_KEYS.filter(
      (key) => kept.includes(key) || REPORT_COLUMNS[key].multiDepartmentOnly,
    );
  }

  return kept;
}

export function reportColumnLabel(
  key: ReportColumnKey,
  options: { short?: boolean } = {},
): string {
  const definition = REPORT_COLUMNS[key];

  return options.short ? definition.shortLabel : definition.label;
}
