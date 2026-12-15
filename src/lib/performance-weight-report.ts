import { formatDecimalNumber } from "@/lib/units";
import type {
  ConsolidatedReportDto,
  PerformanceWeightAllocationRow,
  PerformanceWeightTracePeriod,
  ReportMonth,
} from "@/lib/report-types";

export const PERFORMANCE_WEIGHT_REPORT_TITLE = "Performance weight allocation";
export const PERFORMANCE_WEIGHT_SECTION_ID = "performance-weight-allocation";
export const CONSOLIDATED_REPORT_FILTERS_ID = "consolidated-report-filters";
export const PERFORMANCE_WEIGHT_VIEW_PARAM = "allocationView";
export const PERFORMANCE_WEIGHT_FOCUS_PARAM = "allocationFocus";

export type PerformanceWeightView = "overview" | "monthly";

export const PERFORMANCE_WEIGHT_REPORT_DESCRIPTION =
  "Allocated weights and scores use shares of the scorecard. Periodic range and as-of scores add capped monthly scores. As-of figures cover July through the selected end month. Totals include contributing rows hidden by filters.";

function formatWeightValue(value: number | string | null, suffix: string): string {
  if (value === null) return "—";

  const displayed = formatDecimalNumber(value, 4);
  return displayed === "0" && Number(value) > 0
    ? `<0.0001${suffix}`
    : `${displayed}${suffix}`;
}

export function isPerformanceWeightPreview(
  row: Pick<PerformanceWeightAllocationRow, "structureStatus" | "planStatus">,
): boolean {
  return row.structureStatus !== "APPROVED" || row.planStatus !== "APPROVED";
}

export function performanceWeightCalculationId(
  rowKey: string,
  period: PerformanceWeightTracePeriod,
): string {
  return `allocation-${rowKey}-${period}`;
}

export function performanceWeightTraceOriginQuery(
  reportQuery: string,
  rowKey: string,
  period: PerformanceWeightTracePeriod,
): string {
  const query = new URLSearchParams(reportQuery);
  query.set(PERFORMANCE_WEIGHT_VIEW_PARAM, period.startsWith("month-") ? "monthly" : "overview");
  query.set(PERFORMANCE_WEIGHT_FOCUS_PARAM, performanceWeightCalculationId(rowKey, period));
  return query.toString();
}

export function performanceWeightTraceHref(
  row: Pick<PerformanceWeightAllocationRow, "scorecardId" | "key">,
  range: ConsolidatedReportDto["range"],
  period: PerformanceWeightTracePeriod,
  reportQuery?: string,
): string {
  const query = new URLSearchParams({
    scorecardId: row.scorecardId,
    rowKey: row.key,
    startMonthIndex: String(range.startMonthIndex),
    endMonthIndex: String(range.endMonthIndex),
    period,
  });
  if (reportQuery) query.set("reportQuery", reportQuery);
  return `/reports/performance-weight-allocation?${query}`;
}

export function formatPerformanceWeight(value: number | string | null): string {
  return formatWeightValue(value, "%");
}

export function formatPerformanceWeightScore(value: string | null): string {
  return formatWeightValue(value, " pts");
}

export function performanceWeightNotes(
  row: PerformanceWeightAllocationRow,
  months: readonly ReportMonth[],
): { issue: string; periods: string[] }[] {
  if (!row.allocation) {
    return row.issue ? [{ issue: row.issue, periods: [] }] : [];
  }

  const { monthly, range, asOf } = row.allocation;
  const periods = [
    { label: "Selected range", issue: range.issue },
    { label: `As of ${months.at(-1)?.longName ?? "the end month"}`, issue: asOf.issue },
    ...months.map((month, index) => ({
      label: month.shortName,
      issue: monthly[index]?.issue,
    })),
  ];
  const labelsByIssue = new Map<string, string[]>();

  for (const { label, issue } of periods) {
    if (!issue) continue;
    const labels = labelsByIssue.get(issue);
    if (labels) labels.push(label);
    else labelsByIssue.set(issue, [label]);
  }

  return Array.from(labelsByIssue, ([issue, periods]) => ({ issue, periods }));
}
