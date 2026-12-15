// These are type-only imports, so nothing from Prisma or the calculation
// module reaches the browser bundle when the export buttons consume this file.
import type { UnitOfMeasure } from "@/generated/prisma/client";
import type { MeasurementDirection } from "@/lib/measurement";
import type { TargetMetricMode } from "@/lib/target-metric";
import type { PerformanceStatus } from "@/lib/bsc-calculations";
import type { ReportColumnKey } from "@/lib/report-columns";
import type { ReportOptions } from "@/lib/report-options";
import type { ReviewStatus } from "@/lib/review";
import type { ReportFilterTree } from "@/lib/report-views";
import type {
  PerformanceWeightAllocation,
  PerformanceWeightPeriod,
  WeightCalculationStep,
} from "@/lib/performance-weight-allocation";

export type ReportMonth = {
  index: number;
  calendarMonth: number;
  shortName: string;
  longName: string;
  /** Stable identifier, e.g. FY2027-M3. */
  identifier: string;
};

export type ReportRow = {
  /** Stable key for React and for export row identity. */
  key: string;
  departmentId: string;
  departmentName: string;
  perspectiveId: string;
  perspectiveName: string;
  perspectiveWeight: number;
  objectiveId: string;
  objectiveName: string;
  objectiveWeight: number;
  activityId: string;
  activityName: string;
  unit: UnitOfMeasure;
  /** Whether a higher or a lower actual is better for this activity. */
  direction: MeasurementDirection;
  /** Older external rows default to PERIODIC. */
  targetMetricMode?: TargetMetricMode;
  weight: number;
  baseline: number;
  annualTarget: number;
  annualTargetExact?: string;
  responsibleUnits: string[];
  /** Twelve monthly plan values in fiscal order; zero where none is stored. */
  plans: number[];
  /** Twelve monthly actual values in fiscal order; zero where none is stored. */
  actuals: number[];
  /** Exact values for exports; optional for legacy/external row fixtures. */
  plansExact?: string[];
  actualsExact?: string[];
  baselineExact?: string;
  planExact?: string;
  actualExact?: string;
  /**
   * Twelve flags: whether a plan is stored for that month. A month with no plan
   * takes no part in scoring, so it must not be printed as a zero plan.
   */
  planEntered: boolean[];
  /** Twelve flags: whether an actual is stored for that month. */
  actualEntered: boolean[];
  plan: number;
  actual: number;
  achievement: number | null;
  rawAchievement: number | null;
  score: number;
  status: PerformanceStatus;
};

export type ReportObjectiveGroup = {
  id: string;
  name: string;
  weight: number;
  /**
   * Reported achievement of the objective, 0–100, or null when none of its
   * activities carries a plan. Carried up by the calculation engine rather than
   * recomputed, so a summary row states the same figure the consolidated score
   * is built from.
   */
  achievementPercent: number | null;
  /** Weighted contribution of the objective, or null when unplanned. */
  score: number | null;
  rows: ReportRow[];
};

export type ReportPerspectiveGroup = {
  id: string;
  name: string;
  weight: number;
  /** As `ReportObjectiveGroup.achievementPercent`, one level up. */
  achievementPercent: number | null;
  /** Weighted contribution of the perspective, or null when unplanned. */
  score: number | null;
  objectives: ReportObjectiveGroup[];
};

export type ReportDepartmentGroup = {
  key: string;
  departmentId: string;
  departmentName: string;
  scorecardId: string;
  scorecardLabel: string;
  validated: boolean;
  /** Review state of the structure at the time the report was built. */
  status: ReviewStatus;
  /** Review state of the monthly plans at the time the report was built. */
  planStatus: ReviewStatus;
  /** Consolidated score, or null when the structure cannot produce one. */
  score: number | null;
  scoreUnavailableReason: string | null;
  activityCount: number;
  perspectiveGroups: ReportPerspectiveGroup[];
};

export type ReportDepartmentSummary = {
  departmentId: string;
  departmentName: string;
  scorecardId: string | null;
  score: number | null;
  reason: string | null;
};

export type PerformanceWeightAllocationRow = {
  key: string;
  scorecardId: string;
  parentKey: string | null;
  kind: "scorecard" | "perspective" | "objective" | "activity";
  name: string;
  departmentName: string;
  perspectiveName: string | null;
  objectiveName: string | null;
  /** Configured weight within the parent. */
  assignedWeight: number | null;
  /** Effective weight as a percentage of the whole scorecard. */
  annualWeight: string;
  annualTarget: string | null;
  unit: UnitOfMeasure | null;
  targetMetricMode: TargetMetricMode | null;
  structureStatus: ReviewStatus;
  planStatus: ReviewStatus;
  allocation: PerformanceWeightAllocation | null;
  issue: string | null;
};

export type PerformanceWeightTracePeriod =
  | "annual"
  | "range"
  | "as-of"
  | `month-${number}`;

export type PerformanceWeightTraceDto = {
  row: PerformanceWeightAllocationRow;
  range: ConsolidatedReportDto["range"];
  months: ReportMonth[];
  period: PerformanceWeightTracePeriod;
  periodLabel: string;
  result: PerformanceWeightPeriod | null;
  steps: WeightCalculationStep[];
  inputs: {
    month: ReportMonth;
    target: string | null;
    actual: string | null;
    inPeriod: boolean;
    result: PerformanceWeightPeriod | null;
  }[];
  contributors: {
    key: string;
    name: string;
    kind: PerformanceWeightAllocationRow["kind"];
    annualWeight: string;
    result: PerformanceWeightPeriod | null;
    issue: string | null;
  }[];
};

export type ConsolidatedReportDto = {
  range: {
    fiscalYear: number;
    startMonthIndex: number;
    endMonthIndex: number;
    label: string;
    monthIndexes: number[];
  };
  months: ReportMonth[];
  /** Null when a single month was selected. */
  periodIdentifier: string;
  fiscalYearOptions: number[];
  scorecardOptions: {
    id: string;
    label: string;
    departmentId: string;
    departmentName: string;
    year: number;
    validated: boolean;
    ownership: "OWN" | "DESCENDANT" | "GLOBAL";
  }[];
  departmentOptions: {
    id: string;
    name: string;
    depth: number;
    /** False when the actor may only read this department. */
    writable: boolean;
  }[];
  selectedScorecardId: string | null;
  selectedDepartmentId: string | null;
  includeAllDepartments: boolean;
  columns: ReportColumnKey[];
  /** Unknown column keys found in the query string, reported honestly. */
  rejectedColumns: string[];
  showMonthlyBreakdown: boolean;
  rangeError: string | null;
  /**
   * The reporting options this report was built with. Every view — screen,
   * print, CSV and PDF — reads the structure produced under these options, so
   * the panel can show exactly what is in force.
   */
  options: ReportOptions;
  /**
   * What the options withheld, so a short report is never mistaken for a
   * complete one.
   */
  hiddenCounts: {
    perspectives: number;
    objectives: number;
    activities: number;
    byReason: {
      level: number;
      selection: number;
      unplanned: number;
      status: number;
    };
  };
  /** Structure available before the options were applied. */
  totalCounts: {
    perspectives: number;
    objectives: number;
    activities: number;
  };
  /** Rows actually printed across every group. */
  visibleRowCount: number;
  /** Status distribution of the rows in view, so the chips match the table. */
  visibleStatusCounts: Record<PerformanceStatus, number>;
  /** Perspectives and objectives offered to the options panel. */
  filterTree: ReportFilterTree;
  /** Column keys the chosen detail level cannot show. */
  unavailableColumns: ReportColumnKey[];
  /**
   * Plain-language account of what was narrowed and why. Covers both the
   * structural filters and the columns a detail level rules out.
   */
  optionNotices: string[];
  groups: ReportDepartmentGroup[];
  performanceWeightAllocations: PerformanceWeightAllocationRow[];
  departmentSummaries: ReportDepartmentSummary[];
  /**
   * Overall score. Only meaningful for a single-department report; null when
   * several departments are consolidated, because a single figure would have
   * to invent an aggregation that the organization model does not define.
   */
  overallScore: number | null;
  counts: {
    rowCount: number;
    activitiesWithPlan: number;
    activitiesWithActual: number;
    statusCounts: Record<PerformanceStatus, number>;
  };
};
