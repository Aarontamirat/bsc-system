import { Fragment, type ReactNode } from "react";

import { ReportAllocationDisplay } from "@/components/reports/report-allocation-display";
import { Card, CardDescription, CardHeader } from "@/components/ui/card";
import type { PerformanceWeightPeriod } from "@/lib/performance-weight-allocation";
import {
  PERFORMANCE_WEIGHT_REPORT_TITLE,
  PERFORMANCE_WEIGHT_SECTION_ID,
  formatPerformanceWeight,
  formatPerformanceWeightScore,
  isPerformanceWeightPreview,
  performanceWeightCalculationId,
  performanceWeightNotes,
  performanceWeightTraceHref,
  performanceWeightTraceOriginQuery,
  type PerformanceWeightView,
} from "@/lib/performance-weight-report";
import type {
  ConsolidatedReportDto,
  PerformanceWeightAllocationRow,
  PerformanceWeightTracePeriod,
} from "@/lib/report-types";
import { reviewStatusLabel } from "@/lib/review";
import { TARGET_METRIC_DEFINITIONS } from "@/lib/target-metric";
import { formatUnitValue, UNIT_LABELS } from "@/lib/units";

type Props = Pick<
  ConsolidatedReportDto,
  "range" | "months" | "performanceWeightAllocations"
> & {
  reportQuery: string;
  initialView: PerformanceWeightView;
  focusId: string | null;
};

const OVERVIEW_COLUMN = "not-print:group-data-[view=monthly]/allocation:hidden";
const MONTHLY_COLUMN = "not-print:group-data-[view=overview]/allocation:hidden";

const ROW_STYLES = {
  scorecard: { label: "Scorecard", fill: "bg-sky-100 dark:bg-sky-950", indent: "pl-3" },
  perspective: { label: "Perspective", fill: "bg-slate-100 dark:bg-slate-800", indent: "pl-4 sm:pl-6" },
  objective: { label: "Objective", fill: "bg-slate-50 dark:bg-slate-900", indent: "pl-5 sm:pl-9" },
  activity: { label: "Activity", fill: "bg-card", indent: "pl-7 sm:pl-12" },
} satisfies Record<
  PerformanceWeightAllocationRow["kind"],
  { label: string; fill: string; indent: string }
>;

const ASSIGNED_WEIGHT_CONTEXT = {
  perspective: "of scorecard",
  objective: "of perspective",
  activity: "of objective",
} as const;

function CalculationLink({
  id,
  href,
  label,
  children,
}: {
  id: string;
  href: string;
  label: string;
  children: ReactNode;
}) {
  return (
    <a
      id={id}
      href={href}
      title={label}
      className="block scroll-mt-24 rounded-sm decoration-sky-600/60 decoration-dotted underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 target:bg-sky-50 target:ring-2 target:ring-sky-600 sm:scroll-ml-48 dark:decoration-sky-400/60 dark:target:bg-sky-950 print:no-underline">
      {children}
      <span className="sr-only">{" "}{label}</span>
    </a>
  );
}

function PeriodValues({
  period,
  showAchievement = false,
}: {
  period?: PerformanceWeightPeriod;
  showAchievement?: boolean;
}) {
  const weight = period?.allocatedWeight ?? null;
  const score = period?.score ?? null;
  const knownWeight = weight === null ? period?.knownAllocatedWeight : null;
  const knownScore = score === null ? period?.knownScore : null;

  return (
    <>
      <span className="block font-semibold text-slate-900 underline dark:text-slate-100 print:no-underline">
        <span className="sr-only">{knownWeight == null ? "Allocated weight " : "Known weight subtotal "}</span>
        {formatPerformanceWeight(weight ?? knownWeight ?? null)}
      </span>
      {knownWeight != null ? (
        <span aria-hidden="true" className="block text-[11px] font-medium leading-tight text-amber-800 dark:text-amber-300 print:text-[8px]">
          Known weight
        </span>
      ) : null}
      <span className="block text-slate-700 dark:text-slate-300">
        <span className="sr-only">{knownScore == null ? "Weighted score " : "Known score subtotal "}</span>
        {formatPerformanceWeightScore(score ?? knownScore ?? null)}
      </span>
      {knownScore != null ? (
        <span aria-hidden="true" className="block text-[11px] font-medium leading-tight text-amber-800 dark:text-amber-300 print:text-[8px]">
          Known score
        </span>
      ) : null}
      {showAchievement && period?.achievement != null ? (
        <span
          className="block text-slate-500 dark:text-slate-400"
          title="Share of allocated weight earned">
          {formatPerformanceWeight(period.achievement)} earned
        </span>
      ) : null}
    </>
  );
}

function AllocationNotes({ notes }: { notes: ReturnType<typeof performanceWeightNotes> }) {
  return notes.map(({ issue, periods }) => (
    <p key={issue}>
      {periods.length ? <span className="font-medium">{periods.join(", ")} · </span> : null}
      {issue}
    </p>
  ));
}

export function ReportPerformanceWeightAllocation({
  range,
  months,
  performanceWeightAllocations: rows,
  reportQuery,
  initialView,
  focusId,
}: Props) {
  const firstMonth = months[0];
  const lastMonth = months.at(-1);

  if (rows.length === 0 || !firstMonth || !lastMonth) return null;

  const headingId = `${PERFORMANCE_WEIGHT_SECTION_ID}-heading`;
  const rangeLabel =
    firstMonth.index === lastMonth.index
      ? firstMonth.shortName
      : `${firstMonth.shortName}–${lastMonth.shortName}`;
  const asOfLabel = `As of ${lastMonth.longName}`;

  return (
    <section
      id={PERFORMANCE_WEIGHT_SECTION_ID}
      aria-labelledby={headingId}
      className="scroll-mt-24">
      <Card className="min-w-0 print:overflow-visible print:ring-0">
        <CardHeader>
          <h3 id={headingId} className="text-base font-semibold">
            {PERFORMANCE_WEIGHT_REPORT_TITLE}
          </h3>
          <CardDescription>
            As-of values cover July through {lastMonth.longName}. Totals include rows hidden by filters.
            A dash marks an unavailable result, and known values show subtotals.
            <span className="print:hidden"> Select a weight or score to see its calculation.</span>
          </CardDescription>
        </CardHeader>

        <ReportAllocationDisplay initialView={initialView} focusId={focusId}>
          <div
            role="region"
            aria-label="Weight allocation table"
            tabIndex={0}
            className="relative overflow-x-auto border-y border-slate-200 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sky-600 lg:max-h-[70vh] lg:overflow-auto dark:border-slate-800 print:max-h-none print:overflow-visible">
            <table className="w-full border-collapse text-left text-xs print:table-fixed print:text-[8px]">
              <colgroup>
                <col className="print:w-[17%]" />
                <col span={3} className={OVERVIEW_COLUMN} />
              </colgroup>
              <colgroup span={months.length} className={MONTHLY_COLUMN} />
              <thead className="bg-slate-100 text-slate-600 lg:sticky lg:top-0 lg:z-20 dark:bg-slate-800 dark:text-slate-300 print:static">
                <tr>
                  <th
                    scope="col"
                    rowSpan={2}
                    className="min-w-28 bg-slate-100 px-2 py-2 align-bottom font-semibold sm:sticky sm:left-0 sm:z-10 sm:min-w-48 sm:px-3 dark:bg-slate-800 print:static print:min-w-0 print:px-1">
                    Scorecard item
                  </th>
                  <th
                    scope="col"
                    rowSpan={2}
                    className={`min-w-18 px-2 py-2 text-right align-bottom font-semibold sm:min-w-24 sm:px-3 print:min-w-0 print:px-1 ${OVERVIEW_COLUMN}`}>
                    Annual weight
                    <span className="block font-normal">Share of scorecard</span>
                  </th>
                  <th
                    scope="col"
                    rowSpan={2}
                    className={`min-w-18 px-2 py-2 text-right align-bottom font-semibold sm:min-w-24 sm:px-3 print:min-w-0 print:px-1 ${OVERVIEW_COLUMN}`}>
                    Selected range
                    <span className="block font-normal">{rangeLabel}</span>
                  </th>
                  <th
                    scope="col"
                    rowSpan={2}
                    className={`min-w-18 bg-sky-50 px-2 py-2 text-right align-bottom font-semibold text-sky-900 sm:min-w-28 sm:px-3 dark:bg-sky-950 dark:text-sky-200 print:min-w-0 print:px-1 ${OVERVIEW_COLUMN}`}>
                    {asOfLabel}
                  </th>
                  <th
                    scope="colgroup"
                    colSpan={months.length}
                    className={`border-l border-slate-200 px-3 pt-2 text-center font-semibold dark:border-slate-700 print:px-1 ${MONTHLY_COLUMN}`}>
                    Monthly distribution
                  </th>
                </tr>
                <tr className={MONTHLY_COLUMN}>
                  {months.map((month) => (
                    <th
                      key={month.index}
                      scope="col"
                      className="min-w-16 px-2 py-2 text-right font-semibold first:border-l first:border-slate-200 dark:first:border-slate-700 print:min-w-0 print:px-0.5">
                      <abbr title={month.longName} className="no-underline">
                        {month.shortName}
                      </abbr>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {rows.map((row) => {
                  const { allocation } = row;
                  const style = ROW_STYLES[row.kind];
                  const itemName = row.kind === "scorecard" ? row.departmentName : row.name;
                  const calculationLink = (period: PerformanceWeightTracePeriod) => ({
                    id: performanceWeightCalculationId(row.key, period),
                    href: performanceWeightTraceHref(
                      row,
                      range,
                      period,
                      performanceWeightTraceOriginQuery(reportQuery, row.key, period),
                    ),
                  });
                  const details = [
                    style.label,
                    row.kind === "scorecard" ? row.departmentName : null,
                    row.kind === "objective" ? row.perspectiveName : null,
                    row.targetMetricMode
                      ? TARGET_METRIC_DEFINITIONS[row.targetMetricMode].label
                      : null,
                    row.unit ? UNIT_LABELS[row.unit] : null,
                  ].filter(Boolean).join(" · ");
                  const notes = performanceWeightNotes(row, months);
                  return (
                    <Fragment key={row.key}>
                      <tr className={`${style.fill} print:break-inside-avoid`}>
                        <th
                          scope="row"
                          className={`max-w-44 py-2 pr-2 text-left align-top font-semibold wrap-anywhere text-slate-900 sm:sticky sm:left-0 sm:z-10 sm:max-w-64 sm:pr-3 dark:text-slate-100 print:static print:px-1 ${style.fill} ${style.indent}`}>
                          {row.name}
                          <span className="block font-normal text-slate-500 dark:text-slate-400">
                            {details}
                          </span>
                          {row.kind === "scorecard" ? (
                            <span className="mt-1 block font-normal text-slate-600 dark:text-slate-400">
                              {isPerformanceWeightPreview(row) ? "Plan preview · " : ""}
                              Structure {reviewStatusLabel(row.structureStatus)} · Plans{" "}
                              {reviewStatusLabel(row.planStatus)}
                            </span>
                          ) : null}
                          {notes.length ? (
                            <details className="mt-2 font-normal text-slate-600 dark:text-slate-300 print:hidden">
                              <summary className="w-fit cursor-pointer rounded-sm font-medium hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600">
                                Notes<span className="sr-only"> for {itemName}</span>
                              </summary>
                              <div className="mt-1 space-y-1">
                                <AllocationNotes notes={notes} />
                              </div>
                            </details>
                          ) : null}
                        </th>
                        <td className={`px-2 py-2 text-right align-top tabular-nums sm:px-3 print:px-1 print:wrap-anywhere ${OVERVIEW_COLUMN}`}>
                          <CalculationLink {...calculationLink("annual")} label={`Annual weight calculation for ${itemName}`}>
                            <span className="block font-semibold underline print:no-underline">
                              {formatPerformanceWeight(row.annualWeight)}
                            </span>
                            {row.kind !== "scorecard" && row.assignedWeight !== null ? (
                              <span className="block text-slate-500 dark:text-slate-400">
                                {formatPerformanceWeight(row.assignedWeight)}{" "}
                                {ASSIGNED_WEIGHT_CONTEXT[row.kind]}
                              </span>
                            ) : null}
                            {row.unit && row.annualTarget !== null ? (
                              <span className="block text-slate-500 dark:text-slate-400">
                                Target {formatUnitValue(row.annualTarget, row.unit, 4)}
                              </span>
                            ) : null}
                          </CalculationLink>
                        </td>
                        <td className={`px-2 py-2 text-right align-top tabular-nums sm:px-3 print:px-1 print:wrap-anywhere ${OVERVIEW_COLUMN}`}>
                          <CalculationLink {...calculationLink("range")} label={`Selected range calculation for ${itemName}`}>
                            <PeriodValues period={allocation?.range} showAchievement />
                          </CalculationLink>
                        </td>
                        <td className={`bg-sky-50/70 px-2 py-2 text-right align-top tabular-nums sm:px-3 dark:bg-sky-950/25 print:px-1 print:wrap-anywhere ${OVERVIEW_COLUMN}`}>
                          <CalculationLink {...calculationLink("as-of")} label={`${asOfLabel} calculation for ${itemName}`}>
                            <PeriodValues period={allocation?.asOf} showAchievement />
                          </CalculationLink>
                        </td>
                        {months.map((month, index) => (
                          <td
                            key={month.index}
                            className={`border-l border-slate-100 px-2 py-2 text-right align-top tabular-nums dark:border-slate-800 print:px-0.5 print:wrap-anywhere ${MONTHLY_COLUMN}`}>
                            <CalculationLink {...calculationLink(`month-${month.index}`)} label={`${month.longName} calculation for ${itemName}`}>
                              <PeriodValues period={allocation?.monthly[index]} />
                            </CalculationLink>
                          </td>
                        ))}
                      </tr>
                      {notes.length ? (
                        <tr className="hidden text-slate-700 print:table-row print:break-inside-avoid">
                          <td colSpan={4 + months.length} className="px-1 py-2">
                            <AllocationNotes notes={notes} />
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </ReportAllocationDisplay>
      </Card>
    </section>
  );
}
