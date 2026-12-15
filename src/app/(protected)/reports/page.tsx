import { Fragment, type ReactElement } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  Award,
  Calendar,
  CheckCircle2,
  Filter,
  Layers,
  Scale,
  Target,
} from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ReportExportButtons } from "@/components/reports/report-export-buttons";
import { ReportOptionsPanel } from "@/components/reports/report-options-panel";
import { ReportPerformanceWeightAllocation } from "@/components/reports/report-performance-weight-allocation";
import {
  CONSOLIDATED_REPORT_FILTERS_ID,
  PERFORMANCE_WEIGHT_FOCUS_PARAM,
  PERFORMANCE_WEIGHT_SECTION_ID,
  PERFORMANCE_WEIGHT_VIEW_PARAM,
} from "@/lib/performance-weight-report";
import { getScorecardActorOrRedirect } from "@/lib/scorecard-actor";
import { getConsolidatedReport } from "@/lib/services/report.service";
import { reportCellText } from "@/lib/report-cells";
import {
  REPORT_COLUMNS,
  type ReportColumnKey,
} from "@/lib/report-columns";
import { FISCAL_MONTHS, type PerformanceStatus } from "@/lib/bsc-calculations";
import { measurementDirectionLabel } from "@/lib/measurement";
import { REVIEW_STATUS_DEFINITIONS, reviewStatusLabel } from "@/lib/review";
import type { ReviewStatus } from "@/generated/prisma/client";
import { formatUnitValue } from "@/lib/units";
import type { ReportRow } from "@/lib/report-types";

export const dynamic = "force-dynamic";

type ReportsPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function readParam(
  params: Record<string, string | string[] | undefined>,
  key: string,
): string | null {
  const value = params[key];

  if (Array.isArray(value)) {
    return value[0] ?? null;
  }

  return value ?? null;
}

function formatNumber(value: number | null): string {
  if (value === null) {
    return "—";
  }

  return new Intl.NumberFormat("en", {
    maximumFractionDigits: 2,
  }).format(value);
}

function statusBadge(status: PerformanceStatus) {
  const map: Record<PerformanceStatus, { label: string; className: string }> = {
    GREEN: {
      label: "Green",
      className:
        "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-400",
    },
    YELLOW: {
      label: "Yellow",
      className:
        "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-400",
    },
    RED: {
      label: "Red",
      className:
        "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-400",
    },
    NO_PLAN: {
      label: "No plan",
      className:
        "border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400",
    },
  };

  const entry = map[status];

  return (
    <Badge variant="outline" className={entry.className}>
      {entry.label}
    </Badge>
  );
}

/**
 * Review-state badges on the dark scorecard header strip. The light badge
 * classes in REVIEW_STATUS_DEFINITIONS are for white surfaces; these keep the
 * same meaning readable against the header.
 */
const WORKFLOW_BADGE_CLASSES: Record<ReviewStatus, string> = {
  DRAFT: "bg-slate-500/30 text-slate-100",
  SUBMITTED: "bg-amber-400/20 text-amber-200",
  APPROVED: "bg-emerald-400/20 text-emerald-200",
  REJECTED: "bg-rose-400/20 text-rose-200",
};

/** One cell of the report table, resolved from the selected column set. */
function renderCell(
  row: ReportRow,
  column: ReportColumnKey,
  periodIdentifier: string,
): ReactElement {
  switch (column) {
    case "period":
      return (
        <td key={column} className="p-3 text-center font-mono text-xs">
          {periodIdentifier}
        </td>
      );
    case "department":
      return (
        <td key={column} className="p-3 font-medium">
          {row.departmentName}
        </td>
      );
    case "perspective":
      return (
        <td key={column} className="p-3 text-slate-600 dark:text-slate-400">
          {row.perspectiveName}
        </td>
      );
    case "objective":
      return (
        <td key={column} className="p-3 text-slate-600 dark:text-slate-400">
          {row.objectiveName}
        </td>
      );
    case "activity":
      return (
        <td
          key={column}
          className="p-3 pl-4 font-medium text-slate-900 dark:text-slate-100">
          {row.activityName}
        </td>
      );
    case "unit":
      return (
        <td key={column} className="p-3 text-center">
          <Badge variant="outline" className="text-[10px] font-normal">
            {row.unit}
          </Badge>
        </td>
      );
    case "direction":
      return (
        <td
          key={column}
          className="p-3 text-center"
          title={REPORT_COLUMNS.direction.description}>
          <span className="inline-flex items-center gap-1 text-xs text-slate-600 dark:text-slate-400">
            {row.direction === "LOWER_IS_BETTER" ? (
              <ArrowDownRight aria-hidden="true" className="h-3.5 w-3.5" />
            ) : (
              <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
            )}
            {measurementDirectionLabel(row.direction)}
          </span>
        </td>
      );
    case "targetMetricMode":
      return (
        <td key={column} className="p-3 text-slate-600 dark:text-slate-400">
          {reportCellText(row, column, periodIdentifier)}
        </td>
      );
    case "weight":
      return (
        <td key={column} className="p-3 text-right font-mono">
          {formatNumber(row.weight)}%
        </td>
      );
    case "baseline":
      return (
        <td key={column} className="p-3 text-right font-mono">
          {formatUnitValue(row.baseline, row.unit)}
        </td>
      );
    case "plan":
      return (
        <td key={column} className="p-3 text-right font-mono font-semibold">
          {formatUnitValue(row.plan, row.unit)}
        </td>
      );
    case "actual":
      return (
        <td key={column} className="p-3 text-right font-mono font-semibold">
          {formatUnitValue(row.actual, row.unit)}
        </td>
      );
    case "achievement":
      return (
        <td key={column} className="p-3 text-right font-mono font-semibold">
          {row.achievement === null ? "—" : `${formatNumber(row.achievement)}%`}
        </td>
      );
    case "weightedScore":
      return (
        <td
          key={column}
          className="p-3 text-right font-mono font-bold text-slate-950 dark:text-white">
          {formatNumber(row.score)}
        </td>
      );
    case "status":
      return (
        <td key={column} className="p-3 text-center">
          {statusBadge(row.status)}
        </td>
      );
    case "responsibleUnits":
      return (
        <td key={column} className="p-3">
          <div className="flex flex-wrap gap-1">
            {row.responsibleUnits.length > 0 ? (
              row.responsibleUnits.map((unit) => (
                <span
                  key={unit}
                  className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {unit}
                </span>
              ))
            ) : (
              <span className="text-slate-400">—</span>
            )}
          </div>
        </td>
      );
  }
}

export default async function ReportsPage({ searchParams }: ReportsPageProps) {
  const actor = await getScorecardActorOrRedirect();
  const params = await searchParams;

  const reportQuery = {
    scorecardId: readParam(params, "scorecardId"),
    departmentId: readParam(params, "departmentId"),
    allDepartments: readParam(params, "allDepartments"),
    fiscalYear: readParam(params, "fiscalYear"),
    startMonthIndex: readParam(params, "startMonthIndex"),
    endMonthIndex: readParam(params, "endMonthIndex"),
    columns: readParam(params, "columns"),
    monthly: readParam(params, "monthly"),
    level: readParam(params, "level"),
    sections: readParam(params, "sections"),
    hideUnplanned: readParam(params, "hideUnplanned"),
    status: readParam(params, "status"),
    perspectives: readParam(params, "perspectives"),
    objectives: readParam(params, "objectives"),
  };
  const report = await getConsolidatedReport(actor, reportQuery);
  const allocationReportQuery = new URLSearchParams();
  for (const [key, value] of Object.entries(reportQuery)) {
    if (value !== null && key !== "fiscalYear" && key !== "startMonthIndex" && key !== "endMonthIndex") {
      allocationReportQuery.set(key, value);
    }
  }

  const { options } = report;
  const multiDepartment = report.groups.length > 1;
  const columnCount =
    report.columns.length + (report.showMonthlyBreakdown ? report.months.length * 2 : 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <PageHeader
          eyebrow="Consolidated Reports"
          title="Scorecard performance report"
          description="Period-based departmental performance from persisted plans, actuals, reported achievement and weighted scores."
        />
        <div className="flex shrink-0 flex-wrap items-center gap-2 print:hidden">
          {report.performanceWeightAllocations.length > 0 ? (
            <a
              href={`#${PERFORMANCE_WEIGHT_SECTION_ID}`}
              className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-lg px-3 text-sm font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-sky-600 dark:text-slate-200 dark:hover:bg-slate-800">
              <Scale aria-hidden="true" className="size-4" />
              Weight allocation
            </a>
          ) : null}
          <ReportExportButtons
            report={report}
            multiDepartment={multiDepartment}
          />
        </div>
      </div>

      <Card className="print:hidden">
        <CardContent className="p-4 sm:p-5">
          <form id={CONSOLIDATED_REPORT_FILTERS_ID} className="flex flex-col gap-4">
            <div className="grid flex-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="scorecardId"
                  className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Scorecard
                </label>
                <select
                  id="scorecardId"
                  name="scorecardId"
                  defaultValue={
                    report.includeAllDepartments
                      ? ""
                      : (report.selectedScorecardId ?? "")
                  }
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm shadow-xs outline-none focus:border-slate-950 focus:ring-1 focus:ring-slate-950 dark:border-slate-700 dark:bg-slate-900">
                  <option value="">All departments in my scope</option>
                  {report.scorecardOptions.map((scorecard) => (
                    <option key={scorecard.id} value={scorecard.id}>
                      {scorecard.label}
                      {scorecard.validated ? "" : " (draft)"}
                      {scorecard.ownership === "DESCENDANT"
                        ? " — subordinate"
                        : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="fiscalYear"
                  className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Fiscal year
                </label>
                <select
                  id="fiscalYear"
                  name="fiscalYear"
                  defaultValue={report.range.fiscalYear}
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm shadow-xs outline-none focus:border-slate-950 focus:ring-1 focus:ring-slate-950 dark:border-slate-700 dark:bg-slate-900">
                  {report.fiscalYearOptions.map((year) => (
                    <option key={year} value={year}>
                      FY{year}/{year + 1}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="startMonthIndex"
                  className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  From month
                </label>
                <select
                  id="startMonthIndex"
                  name="startMonthIndex"
                  defaultValue={report.range.startMonthIndex}
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm shadow-xs outline-none focus:border-slate-950 focus:ring-1 focus:ring-slate-950 dark:border-slate-700 dark:bg-slate-900">
                  {FISCAL_MONTHS.map((month) => (
                    <option key={month.index} value={month.index}>
                      M{month.index + 1} · {month.longName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="endMonthIndex"
                  className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  To month
                </label>
                <select
                  id="endMonthIndex"
                  name="endMonthIndex"
                  defaultValue={report.range.endMonthIndex}
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm shadow-xs outline-none focus:border-slate-950 focus:ring-1 focus:ring-slate-950 dark:border-slate-700 dark:bg-slate-900">
                  {FISCAL_MONTHS.map((month) => (
                    <option key={month.index} value={month.index}>
                      M{month.index + 1} · {month.longName}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <button
                type="submit"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-slate-950 px-5 text-sm font-medium text-white shadow-sm transition hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-slate-200">
                <Filter className="h-4 w-4" />
                Apply filters
              </button>

              <p className="text-xs text-slate-500">
                Period: <strong>{report.range.label}</strong> ·{" "}
                {report.columns.length} column
                {report.columns.length === 1 ? "" : "s"}
                {report.showMonthlyBreakdown
                  ? ` + ${report.months.length} monthly pairs`
                  : ""}
                {options.isFiltered ? (
                  <>
                    {" "}
                    · showing {report.visibleRowCount} of{" "}
                    {report.totalCounts.activities} activities
                  </>
                ) : null}
              </p>
            </div>

            {report.rangeError ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
                <strong>The period you selected is not valid.</strong>{" "}
                {report.rangeError} The report below shows the whole fiscal
                year instead.
              </div>
            ) : null}

            {report.rejectedColumns.length > 0 ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
                Ignored {report.rejectedColumns.length} unknown column
                {report.rejectedColumns.length === 1 ? "" : "s"}:{" "}
                <span className="font-mono">
                  {report.rejectedColumns.join(", ")}
                </span>
              </div>
            ) : null}

            {/*
              The options panel sits inside the form on purpose. Every control
              in it — the detail level, the section toggle, the row filters, the
              perspective selection and the column picker — has to be submitted
              with the same request as the scope and period, otherwise the
              server would build a report from a half-applied set of choices.
            */}
            <ReportOptionsPanel
              report={report}
              multiDepartment={multiDepartment}
            />

            {report.optionNotices.length > 0 ? (
              <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-200">
                <strong>Report options in force:</strong>
                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs">
                  {report.optionNotices.map((notice) => (
                    <li key={notice}>{notice}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </form>
        </CardContent>
      </Card>

      {report.groups.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="p-12 text-center text-sm text-slate-500">
            No scorecard is available for reporting in your access scope.
          </CardContent>
        </Card>
      ) : (
        <>
          {/* The summary cards restate what the table below already shows, so
              they are hidden when the page is printed to keep the paper report
              to the data itself. */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 print:hidden">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-slate-500">
                  {multiDepartment ? "Departments" : "Overall score"}
                </CardTitle>
                <Award className="h-4 w-4 text-slate-400" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-slate-950 dark:text-white">
                  {multiDepartment
                    ? report.groups.length
                    : formatNumber(report.overallScore)}
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {multiDepartment
                    ? "Consolidated in this report"
                    : "Weighted scorecard total for the selected period"}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-slate-500">
                  Activities with a plan
                </CardTitle>
                <Target className="h-4 w-4 text-slate-400" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-slate-950 dark:text-white">
                  {report.counts.activitiesWithPlan}{" "}
                  <span className="text-sm font-normal text-slate-400">
                    / {report.counts.rowCount}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {options.isFiltered
                    ? "Across the whole scorecard, not just the rows in view"
                    : "Plan greater than zero in this period"}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-slate-500">
                  Activities with an actual
                </CardTitle>
                <CheckCircle2 className="h-4 w-4 text-slate-400" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-slate-950 dark:text-white">
                  {report.counts.activitiesWithActual}{" "}
                  <span className="text-sm font-normal text-slate-400">
                    / {report.counts.rowCount}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {options.isFiltered
                    ? "Across the whole scorecard, not just the rows in view"
                    : "Actual reported in this period"}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-xs font-medium uppercase tracking-wider text-slate-500">
                  Report period
                </CardTitle>
                <Calendar className="h-4 w-4 text-slate-400" />
              </CardHeader>
              <CardContent>
                <div className="text-lg font-bold text-slate-950 dark:text-white">
                  {report.periodIdentifier}
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {report.months.length} month
                  {report.months.length === 1 ? "" : "s"} selected
                </p>
              </CardContent>
            </Card>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
            <span className="mr-1 text-slate-500">
              {options.isFiltered
                ? "Status summary (rows in view):"
                : "Status summary:"}
            </span>
            {(
              Object.entries(report.visibleStatusCounts) as [
                PerformanceStatus,
                number,
              ][]
            ).map(([status, count]) => (
              <div key={status} className="flex items-center gap-1.5">
                {statusBadge(status)}
                <span className="text-slate-600 dark:text-slate-400">
                  ({count})
                </span>
              </div>
            ))}
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <tr>
                  {report.columns.map((column) => (
                    <th
                      key={column}
                      title={REPORT_COLUMNS[column].description}
                      className={`p-3 font-semibold uppercase tracking-wider ${
                        REPORT_COLUMNS[column].align === "right"
                          ? "text-right"
                          : REPORT_COLUMNS[column].align === "center"
                            ? "text-center"
                            : ""
                      }`}>
                      {REPORT_COLUMNS[column].label}
                    </th>
                  ))}

                  {report.showMonthlyBreakdown
                    ? report.months.flatMap((month) => [
                        <th
                          key={`${month.index}:plan`}
                          className="border-l border-slate-200 p-3 text-right font-semibold uppercase tracking-wider dark:border-slate-700">
                          {month.shortName} Plan
                        </th>,
                        <th
                          key={`${month.index}:actual`}
                          className="p-3 text-right font-semibold uppercase tracking-wider">
                          {month.shortName} Actual
                        </th>,
                      ])
                    : null}
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {report.groups.map((group) => (
                  <Fragment key={group.key}>
                    <tr className="bg-slate-900 text-white">
                      <td
                        colSpan={columnCount}
                        className="px-3 py-2.5 text-sm font-bold">
                        <div className="flex flex-wrap items-center gap-2">
                          <Layers className="h-4 w-4" />
                          <span>{group.scorecardLabel}</span>
                          <span className="text-xs font-normal text-slate-300">
                            {group.score === null
                              ? "no consolidated score"
                              : `score ${formatNumber(group.score)}`}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                              WORKFLOW_BADGE_CLASSES[group.status]
                            }`}
                            title={
                              REVIEW_STATUS_DEFINITIONS[group.status].description
                            }>
                            Structure: {reviewStatusLabel(group.status)}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                              WORKFLOW_BADGE_CLASSES[group.planStatus]
                            }`}
                            title={
                              REVIEW_STATUS_DEFINITIONS[group.planStatus]
                                .description
                            }>
                            Plans: {reviewStatusLabel(group.planStatus)}
                          </span>
                          {!group.validated ? (
                            <span className="rounded bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-200">
                              Not validated
                            </span>
                          ) : null}
                        </div>
                        {group.scoreUnavailableReason ? (
                          <p className="mt-1 text-xs font-normal text-amber-200">
                            {group.scoreUnavailableReason}
                          </p>
                        ) : null}
                      </td>
                    </tr>

                    {group.perspectiveGroups.map((perspective) => (
                      <Fragment key={perspective.id}>
                        {options.showSections ? (
                          <tr className="bg-slate-100/80 font-bold dark:bg-slate-800/60">
                            <td
                              colSpan={columnCount}
                              className="px-3 py-2 text-sm text-slate-900 dark:text-slate-100">
                              <div className="flex items-center gap-2">
                                <Layers className="h-4 w-4 text-slate-500" />
                                <span>{perspective.name}</span>
                                <span className="text-xs font-normal text-slate-500">
                                  (Weight: {formatNumber(perspective.weight)}%)
                                </span>
                                {perspective.achievementPercent !== null ? (
                                  <span className="text-xs font-normal text-slate-500">
                                    · achievement{" "}
                                    {formatNumber(perspective.achievementPercent)}
                                    %
                                  </span>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        ) : null}

                        {perspective.objectives.map((objective) => (
                          <Fragment key={objective.id}>
                            {options.showSections ? (
                              <tr className="bg-slate-50/50 text-xs font-semibold text-slate-600 dark:bg-slate-900/50">
                                <td
                                  colSpan={columnCount}
                                  className="px-4 py-1.5 italic text-slate-500 dark:text-slate-400">
                                  Objective: {objective.name} (Weight:{" "}
                                  {formatNumber(objective.weight)}%)
                                </td>
                              </tr>
                            ) : null}

                            {objective.rows.map((row) => (
                              <tr
                                key={row.key}
                                className="transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                                {report.columns.map((column) =>
                                  renderCell(
                                    row,
                                    column,
                                    report.periodIdentifier,
                                  ),
                                )}

                                {report.showMonthlyBreakdown
                                  ? report.months.flatMap((month) => [
                                      <td
                                        key={`${month.index}:plan`}
                                        className={`border-l border-slate-100 px-2 py-3 text-right font-mono dark:border-slate-800 ${
                                          row.planEntered[month.index]
                                            ? "text-slate-500 dark:text-slate-400"
                                            : "text-slate-300 dark:text-slate-600"
                                        }`}
                                        title={
                                          row.planEntered[month.index]
                                            ? "Planned month"
                                            : "Not planned for this month — excluded from the score"
                                        }>
                                        {row.planEntered[month.index]
                                          ? formatNumber(
                                              row.plans[month.index] ?? 0,
                                            )
                                          : "—"}
                                      </td>,
                                      <td
                                        key={`${month.index}:actual`}
                                        className={`px-2 py-3 text-right font-mono ${
                                          row.actualEntered[month.index]
                                            ? "text-slate-900 dark:text-slate-100"
                                            : "text-slate-300 dark:text-slate-600"
                                        }`}
                                        title={
                                          row.actualEntered[month.index]
                                            ? "Actual recorded"
                                            : "No actual recorded for this month"
                                        }>
                                        {row.actualEntered[month.index]
                                          ? formatNumber(
                                              row.actuals[month.index] ?? 0,
                                            )
                                          : "—"}
                                      </td>,
                                    ])
                                  : null}
                              </tr>
                            ))}
                          </Fragment>
                        ))}
                      </Fragment>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>

          <ReportPerformanceWeightAllocation
            range={report.range}
            months={report.months}
            performanceWeightAllocations={report.performanceWeightAllocations}
            reportQuery={allocationReportQuery.toString()}
            initialView={readParam(params, PERFORMANCE_WEIGHT_VIEW_PARAM) === "monthly" ? "monthly" : "overview"}
            focusId={readParam(params, PERFORMANCE_WEIGHT_FOCUS_PARAM)}
          />

          {multiDepartment ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Department summaries
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {report.departmentSummaries.map((summary) => (
                  <div
                    key={summary.scorecardId ?? summary.departmentId}
                    className="flex items-center justify-between rounded-md border p-3 text-sm">
                    <span className="font-medium">
                      {summary.departmentName}
                    </span>
                    <span className="flex items-center gap-3">
                      {summary.reason ? (
                        <span className="text-xs text-slate-500">
                          {summary.reason}
                        </span>
                      ) : null}
                      <span className="font-mono font-semibold">
                        {formatNumber(summary.score)}
                      </span>
                    </span>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}
        </>
      )}
    </div>
  );
}
