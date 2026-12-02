import type { PerformanceStatus } from "@/lib/bsc-calculations";

/**
 * Reporting options.
 *
 * A consolidated report is not a single artefact: the same data is read on
 * screen, printed, and exported to CSV and PDF. These options are therefore
 * resolved once on the server and applied once — to the report structure itself
 * — so every one of those views is a rendering of the *same* filtered report
 * rather than a re-implementation of the filters. There is deliberately no way
 * for the printed report to disagree with what was reviewed on screen.
 *
 * This module stays free of the calculation engine and of Prisma so that the
 * options panel in the browser can import its vocabulary without dragging a
 * decimal library into the client bundle. Applying the options is
 * `@/lib/report-views`.
 */

/** How much of the hierarchy the report shows. */
export const REPORT_DETAIL_LEVELS = ["full", "objective", "perspective"] as const;

export type ReportDetailLevel = (typeof REPORT_DETAIL_LEVELS)[number];

export type ReportDetailLevelDefinition = {
  value: ReportDetailLevel;
  label: string;
  description: string;
  /**
   * Value columns that cannot be shown at this level. Plan, actual, baseline
   * and unit are all expressed in the activity's own unit of measure, so a
   * figure rolled up from activities measured in ETB and in COUNT would be an
   * invented number. They are switched off rather than added together.
   */
  unavailableColumns: readonly string[];
};

export const REPORT_DETAIL_LEVEL_DEFINITIONS: Record<
  ReportDetailLevel,
  ReportDetailLevelDefinition
> = {
  full: {
    value: "full",
    label: "Every activity",
    description:
      "One row per activity, with plans, actuals and responsible units. The full working report.",
    unavailableColumns: [],
  },
  objective: {
    value: "objective",
    label: "Objectives only",
    description:
      "One summary row per objective: its weight, reported achievement, weighted score and status.",
    unavailableColumns: [
      "unit",
      "direction",
      "targetMetricMode",
      "baseline",
      "plan",
      "actual",
      "responsibleUnits",
    ],
  },
  perspective: {
    value: "perspective",
    label: "Perspectives only",
    description:
      "One headline row per perspective. The shortest report that still carries a score.",
    unavailableColumns: [
      "unit",
      "direction",
      "targetMetricMode",
      "baseline",
      "plan",
      "actual",
      "responsibleUnits",
    ],
  },
};

export function isReportDetailLevel(value: string): value is ReportDetailLevel {
  return (REPORT_DETAIL_LEVELS as readonly string[]).includes(value);
}

/** Every status a row can carry, in the order the report presents them. */
export const REPORT_STATUSES = [
  "GREEN",
  "YELLOW",
  "RED",
  "NO_PLAN",
] as const satisfies readonly PerformanceStatus[];

export function isReportStatus(value: string): value is PerformanceStatus {
  return (REPORT_STATUSES as readonly string[]).includes(value);
}

/**
 * Options as they arrive from the query string, before the server resolves the
 * parts that depend on the data (such as whether months are shown by default).
 */
export type ParsedReportOptions = {
  level: ReportDetailLevel;
  /** Null means "decide from the selected period" — the historical default. */
  monthlyOverride: boolean | null;
  showSections: boolean;
  hideUnplanned: boolean;
  /** Always non-empty: an empty selection means "no status filter". */
  statuses: PerformanceStatus[];
  /** Empty means "every perspective". */
  perspectiveIds: string[];
  /** Empty means "every objective". */
  objectiveIds: string[];
  /** Values that were not understood, reported rather than silently dropped. */
  rejected: string[];
};

/**
 * Options once the server has resolved them against the data. This is what the
 * report actually contains, and what the options panel reads back to show the
 * user where things stand.
 */
export type ReportOptions = {
  level: ReportDetailLevel;
  showMonthly: boolean;
  showSections: boolean;
  hideUnplanned: boolean;
  statuses: PerformanceStatus[];
  perspectiveIds: string[];
  objectiveIds: string[];
  /**
   * Whether anything is actually being withheld, so the page can say so instead
   * of leaving the reader to wonder why a scorecard looks short.
   */
  isFiltered: boolean;
};

export type ReportQueryOptions = {
  level?: string | null;
  monthly?: string | null;
  sections?: string | null;
  hideUnplanned?: string | null;
  status?: string | null;
  perspectives?: string | null;
  objectives?: string | null;
};

/**
 * A checkbox that is absent from a submitted form is genuinely absent from the
 * query string, so "on" is expressed as `1` and "off" as `0` or nothing —
 * exactly the convention the existing `monthly` flag already uses.
 */
function parseFlag(value: string | null | undefined): boolean {
  return value === "1" || value === "true" || value === "on";
}

function parseIdList(value: string | null | undefined): string[] {
  if (typeof value !== "string" || value.trim() === "") {
    return [];
  }

  // Deduplicated so a repeated identifier cannot make a row render twice.
  return Array.from(
    new Set(
      value
        .split(",")
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0),
    ),
  );
}

/**
 * Reads the report options out of the query string.
 *
 * Nothing here throws and nothing here is silently corrected: an unrecognised
 * value is ignored and reported in `rejected`, so a hand-edited URL can at
 * worst ask for a plainer report, and the user is always told which part of
 * their request was not understood.
 */
export function parseReportOptions(
  query: ReportQueryOptions = {},
): ParsedReportOptions {
  const rejected: string[] = [];

  let level: ReportDetailLevel = "full";

  if (typeof query.level === "string" && query.level.trim() !== "") {
    const requestedLevel = query.level.trim();

    if (isReportDetailLevel(requestedLevel)) {
      level = requestedLevel;
    } else {
      rejected.push(`level=${query.level}`);
    }
  }

  let monthlyOverride: boolean | null = null;

  if (typeof query.monthly === "string" && query.monthly.trim() !== "") {
    const value = query.monthly.trim();

    if (value === "1" || value === "true" || value === "on") {
      monthlyOverride = true;
    } else if (value === "0" || value === "false" || value === "off") {
      monthlyOverride = false;
    } else {
      rejected.push(`monthly=${query.monthly}`);
    }
  }

  // `sections` defaults to on, so only an explicit "off" turns it off. A form
  // checkbox that is unchecked submits nothing at all, which is why the panel
  // sends an explicit "0" through a hidden field.
  const showSections =
    typeof query.sections === "string" && query.sections.trim() !== ""
      ? parseFlag(query.sections)
      : true;

  const hideUnplanned = parseFlag(query.hideUnplanned);

  let statuses: PerformanceStatus[] = [...REPORT_STATUSES];

  if (typeof query.status === "string" && query.status.trim() !== "") {
    const requested = parseIdList(query.status);
    const accepted = requested.filter(isReportStatus);

    for (const entry of requested) {
      if (!isReportStatus(entry)) {
        rejected.push(`status=${entry}`);
      }
    }

    // Choosing nothing is treated as "no filter" rather than as "show
    // nothing", because an accidentally cleared multi-select should not empty
    // the report. The panel never submits an empty list.
    statuses = accepted.length > 0 ? accepted : [...REPORT_STATUSES];
  }

  return {
    level,
    monthlyOverride,
    showSections,
    hideUnplanned,
    statuses,
    perspectiveIds: parseIdList(query.perspectives),
    objectiveIds: parseIdList(query.objectives),
    rejected,
  };
}

/**
 * Resolves the parsed options against the period, producing the options the
 * report actually applies.
 *
 * Two rules live here rather than in the UI, so a crafted query string cannot
 * produce a report the server would not have rendered itself:
 *
 *  - Month-by-month columns require full activity detail. A month column at
 *    summary level would have to add an ETB plan to a COUNT plan.
 *  - The resolved options are what the exporters read, so screen, CSV and PDF
 *    cannot diverge.
 */
export function resolveReportOptions(
  parsed: ParsedReportOptions,
  context: { monthCount: number },
): ReportOptions {
  const level = parsed.level;

  const showMonthly =
    level === "full"
      ? (parsed.monthlyOverride ?? context.monthCount <= 6)
      : false;

  const statuses = [...parsed.statuses];

  return {
    level,
    showMonthly,
    // Section headers stay under the user's control at every level: at summary
    // level the row itself already names the objective, so hiding the headers
    // is a legitimate way to make the report denser.
    showSections: parsed.showSections,
    hideUnplanned: parsed.hideUnplanned,
    statuses,
    perspectiveIds: [...parsed.perspectiveIds],
    objectiveIds: [...parsed.objectiveIds],
    isFiltered:
      level !== "full" ||
      parsed.hideUnplanned ||
      statuses.length !== REPORT_STATUSES.length ||
      parsed.perspectiveIds.length > 0 ||
      parsed.objectiveIds.length > 0,
  };
}

/** Columns that a detail level forbids, so the service can drop them. */
export function unavailableColumnsForLevel(
  level: ReportDetailLevel,
): readonly string[] {
  return REPORT_DETAIL_LEVEL_DEFINITIONS[level].unavailableColumns;
}

/** The canonical query string for a set of options, for links and prefills. */
export function serializeReportOptions(options: {
  level: ReportDetailLevel;
  showMonthly: boolean;
  showSections: boolean;
  hideUnplanned: boolean;
  statuses: readonly PerformanceStatus[];
  perspectiveIds: readonly string[];
  objectiveIds: readonly string[];
}): string {
  const parts: string[] = [
    `level=${options.level}`,
    `monthly=${options.showMonthly ? "1" : "0"}`,
    `sections=${options.showSections ? "1" : "0"}`,
    `hideUnplanned=${options.hideUnplanned ? "1" : "0"}`,
  ];

  if (options.statuses.length !== REPORT_STATUSES.length) {
    parts.push(`status=${options.statuses.join(",")}`);
  }

  if (options.perspectiveIds.length > 0) {
    parts.push(`perspectives=${options.perspectiveIds.join(",")}`);
  }

  if (options.objectiveIds.length > 0) {
    parts.push(`objectives=${options.objectiveIds.join(",")}`);
  }

  return parts.join("&");
}

/**
 * Plain-language account of what the options are holding back, shown above the
 * report so a short report is never mistaken for a complete one.
 */
export function describeReportOptions(options: ReportOptions): string[] {
  const notes: string[] = [];

  if (options.level === "objective") {
    notes.push("Summarised to one row per objective.");
  }

  if (options.level === "perspective") {
    notes.push("Summarised to one row per perspective.");
  }

  if (options.hideUnplanned) {
    notes.push("Activities with no plan for this period are hidden.");
  }

  if (options.statuses.length !== REPORT_STATUSES.length) {
    notes.push(
      `Only ${options.statuses
        .map((status) => status.replace("_", " ").toLowerCase())
        .join(", ")} rows are shown.`,
    );
  }

  if (options.perspectiveIds.length > 0) {
    notes.push(
      `${options.perspectiveIds.length} perspective${
        options.perspectiveIds.length === 1 ? "" : "s"
      } selected.`,
    );
  }

  if (options.objectiveIds.length > 0) {
    notes.push(
      `${options.objectiveIds.length} objective${
        options.objectiveIds.length === 1 ? "" : "s"
      } selected.`,
    );
  }

  return notes;
}
