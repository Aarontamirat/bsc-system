import type { UnitOfMeasure } from "@/generated/prisma/client";
import type { ReviewStatus } from "@/generated/prisma/client";
import type { MeasurementDirection } from "@/lib/measurement";
import type { TargetMetricMode } from "@/lib/target-metric";
import type {
  FiscalMonthIndex,
  PerformanceStatus,
} from "@/lib/bsc-calculations";

export type MonthlyValueInput = {
  activityId: string;
  monthIndex: number;
  value: number | string;
};

export type MonthlyActivityDto = {
  id: string;
  name: string;
  weight: number;
  unitOfMeasure: UnitOfMeasure;
  direction: MeasurementDirection;
  targetMetricMode: TargetMetricMode;
  actualComplete: boolean;
  planEntered: boolean[];
  annualTarget: number;
  baseline: number;
  remark: string | null;
  responsibleUnits: string[];
  plans: number[];
  actuals: number[];
  /** Exact decimal strings cross the server/client boundary without rounding. */
  plansExact: string[];
  actualsExact: string[];
  annualTargetExact: string;
  baselineExact: string;
  annualPlanExact: string;
  annualActualExact: string;
  /**
   * Whether a monthly actual has actually been *saved* for that month.
   *
   * A saved zero locks the field exactly like any other saved value, so the
   * UI cannot rely on the value alone to tell "never entered" apart from
   * "entered as zero".
   */
  actualEntered: boolean[];
  annualPlan: number;
  annualActual: number;
  achievementPercent: number | null;
  weightedScore: number;
  status: PerformanceStatus;
};

export type MonthlyObjectiveDto = {
  id: string;
  name: string;
  weight: number;
  activities: MonthlyActivityDto[];
};

export type MonthlyPerspectiveDto = {
  id: string;
  name: string;
  weight: number;
  objectives: MonthlyObjectiveDto[];
};

export type ScorecardOptionDto = {
  id: string;
  departmentId: string;
  departmentName: string;
  year: number;
  label: string;
  /** Whether the scorecard structure has passed validation. */
  validated: boolean;
  /** Which department this scorecard belongs to, relative to the actor. */
  ownership: "OWN" | "DESCENDANT" | "GLOBAL";
};

export type MonthlyWorkspaceDto = {
  months: {
    index: FiscalMonthIndex;
    calendarMonth: number;
    shortName: string;
    longName: string;
  }[];
  scorecards: ScorecardOptionDto[];
  selectedScorecard: ScorecardOptionDto | null;
  /**
   * Whether the selected scorecard's department accepts writes from this
   * actor. False for a descendant the actor may only inspect — the workspace
   * then renders read-only.
   */
  canEditPlans: boolean;
  canEditActuals: boolean;
  /** True when this actor may overwrite already-saved actuals. */
  canOverrideActuals: boolean;
  /** Review state of the scorecard structure. */
  structureStatus: ReviewStatus;
  /** Review state of the monthly plans. */
  planStatus: ReviewStatus;
  planReviewComment: string | null;
  /** True when the actor may submit these plans for review right now. */
  canSubmitPlans: boolean;
  /** Why plans cannot be edited or submitted, when they cannot. */
  planLockReason: string | null;
  /** Reason the selected context is read-only, when it is. */
  readOnlyReason: string | null;
  perspectives: MonthlyPerspectiveDto[];
};
