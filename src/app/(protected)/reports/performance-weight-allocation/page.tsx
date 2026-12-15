import { ArrowLeft, ArrowUp, ChevronDown, Info } from "lucide-react";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  PERFORMANCE_WEIGHT_REPORT_TITLE,
  PERFORMANCE_WEIGHT_SECTION_ID,
  formatPerformanceWeight,
  formatPerformanceWeightScore,
  isPerformanceWeightPreview,
  performanceWeightTraceHref,
} from "@/lib/performance-weight-report";
import type { PerformanceWeightTraceDto, PerformanceWeightTracePeriod } from "@/lib/report-types";
import { reviewStatusLabel } from "@/lib/review";
import { getScorecardActorOrRedirect } from "@/lib/scorecard-actor";
import { getPerformanceWeightTrace } from "@/lib/services/report.service";
import { TARGET_METRIC_DEFINITIONS } from "@/lib/target-metric";
import { formatUnitValue, UNIT_LABELS } from "@/lib/units";

export const dynamic = "force-dynamic";

type Query = Record<string, string | string[] | undefined>;

const REPORT_FILTERS = [
  "scorecardId", "departmentId", "allDepartments", "columns", "monthly",
  "level", "sections", "hideUnplanned", "status", "perspectives", "objectives",
  "allocationView", "allocationFocus",
];

const KIND_LABELS = {
  scorecard: "Scorecard",
  perspective: "Perspective",
  objective: "Objective",
  activity: "Activity",
};

const TABLE_CLASS = "w-full border-collapse text-left text-sm";
const TABLE_WRAP_CLASS = "overflow-x-auto focus-visible:outline-2 focus-visible:outline-sky-600 print:overflow-visible";
const HEAD_CLASS = "border-b text-slate-600 dark:text-slate-300";
const CELL_CLASS = "px-3 py-2 align-top";
const VALUE_CELL_CLASS = `${CELL_CLASS} text-right tabular-nums`;
const SECTION_CLASS = "scroll-mt-24 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 print:overflow-visible";
const TEXT_LINK_CLASS = "rounded-sm font-medium text-sky-800 underline underline-offset-2 hover:text-sky-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 dark:text-sky-300 dark:hover:text-sky-100";
const INPUTS_SECTION = "calculation-inputs";
const CONTRIBUTIONS_SECTION = "calculation-contributions";
const STEPS_SECTION = "calculation-steps";

function first(query: Query, key: string): string | null {
  const value = query[key];
  return (Array.isArray(value) ? value[0] : value) ?? null;
}

function reportHref(trace: PerformanceWeightTraceDto, reportQuery: string | null) {
  const previous = new URLSearchParams(reportQuery ?? "");
  const query = new URLSearchParams({
    fiscalYear: String(trace.range.fiscalYear),
    startMonthIndex: String(trace.range.startMonthIndex),
    endMonthIndex: String(trace.range.endMonthIndex),
  });

  for (const field of REPORT_FILTERS) {
    const value = previous.get(field);
    if (value) query.set(field, value);
  }
  if (!query.has("departmentId") && !query.has("scorecardId") && query.get("allDepartments") !== "1") {
    query.set("scorecardId", trace.row.scorecardId);
  }

  return `/reports?${query}#${PERFORMANCE_WEIGHT_SECTION_ID}`;
}

function PeriodNavigation({
  trace,
  reportQuery,
}: {
  trace: PerformanceWeightTraceDto;
  reportQuery: string | null;
}) {
  const periods: { period: PerformanceWeightTracePeriod; label: string; fullLabel?: string }[] = [
    { period: "annual", label: "Annual" },
    { period: "range", label: "Selected range" },
    { period: "as-of", label: `As of ${trace.months.at(-1)?.longName ?? "end month"}` },
    ...trace.months.map((month) => ({
      period: `month-${month.index}` as const,
      label: month.shortName,
      fullLabel: month.longName,
    })),
  ];

  return (
    <nav aria-label="Calculation period" className="print:hidden">
      <ul className="flex flex-wrap gap-2">
        {periods.map(({ period, label, fullLabel }) => (
          <li key={period}>
            <a
              href={performanceWeightTraceHref(trace.row, trace.range, period, reportQuery ?? undefined)}
              aria-label={fullLabel}
              aria-current={trace.period === period ? "page" : undefined}
              className="inline-flex min-h-9 items-center rounded-md border px-3 text-sm font-medium hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 aria-[current=page]:border-sky-600 aria-[current=page]:bg-sky-50 aria-[current=page]:text-sky-900 dark:hover:bg-slate-800 dark:aria-[current=page]:bg-sky-950 dark:aria-[current=page]:text-sky-100">
              {label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function AllocationValue({
  value,
  known,
  format,
  showUnavailableLabel = false,
}: {
  value: string | null;
  known?: string | null;
  format: (value: string | null) => string;
  showUnavailableLabel?: boolean;
}) {
  if (value === null && known == null) {
    return (
      <span className="text-muted-foreground">
        {showUnavailableLabel ? "Unavailable" : format(null)}
      </span>
    );
  }

  return (
    <>
      <span className="block">{format(value ?? known ?? null)}</span>
      {value === null && known != null ? (
        <span className="block text-xs font-medium text-amber-800 dark:text-amber-300">
          Known subtotal
        </span>
      ) : null}
    </>
  );
}

type SavedInputs = PerformanceWeightTraceDto["inputs"];
type ActivityUnit = NonNullable<PerformanceWeightTraceDto["row"]["unit"]>;

function SavedInputsTable({
  inputs,
  unit,
  label,
}: {
  inputs: SavedInputs;
  unit: ActivityUnit;
  label: string;
}) {
  const showResults = inputs.some((entry) => entry.result !== null);

  return (
    <div role="region" aria-label={label} tabIndex={0} className={TABLE_WRAP_CLASS}>
      <table className={TABLE_CLASS}>
        <thead className={HEAD_CLASS}>
          <tr>
            <th scope="col" className={CELL_CLASS}>Month</th>
            <th scope="col" className={VALUE_CELL_CLASS}>Target</th>
            <th scope="col" className={VALUE_CELL_CLASS}>Actual</th>
            {showResults ? (
              <>
                <th scope="col" className={VALUE_CELL_CLASS}>Allocated weight</th>
                <th scope="col" className={VALUE_CELL_CLASS}>Earned score</th>
              </>
            ) : null}
          </tr>
        </thead>
        <tbody className="divide-y">
          {inputs.map(({ month, target, actual, result }) => (
            <tr key={month.identifier} className="print:break-inside-avoid">
              <th scope="row" className={`${CELL_CLASS} font-medium`}>
                {month.longName}
                <span className="block text-xs text-muted-foreground">{month.identifier}</span>
              </th>
              <td className={VALUE_CELL_CLASS}>{formatUnitValue(target, unit, 4)}</td>
              <td className={VALUE_CELL_CLASS}>{formatUnitValue(actual, unit, 4)}</td>
              {showResults ? (
                <>
                  <td className={VALUE_CELL_CLASS}>
                    <AllocationValue
                      value={result?.allocatedWeight ?? null}
                      known={result?.knownAllocatedWeight}
                      format={formatPerformanceWeight}
                    />
                  </td>
                  <td className={VALUE_CELL_CLASS}>
                    <AllocationValue
                      value={result?.score ?? null}
                      known={result?.knownScore}
                      format={formatPerformanceWeightScore}
                    />
                  </td>
                </>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ActivityInputs({ trace }: { trace: PerformanceWeightTraceDto }) {
  const { row, inputs } = trace;
  if (inputs.length === 0 || row.unit === null) return null;

  const periodInputs = inputs.filter(({ inPeriod }) => inPeriod);
  const referenceInputs = inputs.filter(({ inPeriod }) => !inPeriod);

  return (
    <Card id={INPUTS_SECTION} tabIndex={-1} className={SECTION_CLASS}>
      <CardHeader>
        <CardTitle><h3>Saved monthly inputs</h3></CardTitle>
        <CardDescription>{UNIT_LABELS[row.unit]}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <SavedInputsTable inputs={periodInputs} unit={row.unit} label="Saved monthly inputs in this period" />
        {referenceInputs.length ? (
          <>
            <details className="group rounded-lg border bg-muted/30 print:hidden">
              <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 py-2 font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 [&::-webkit-details-marker]:hidden">
                Other fiscal months ({referenceInputs.length})
                <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground group-open:rotate-180" />
              </summary>
              <div className="p-2">
                <SavedInputsTable inputs={referenceInputs} unit={row.unit} label="Other fiscal months" />
              </div>
            </details>
            <div className="hidden space-y-2 print:block">
              <h4 className="font-medium">Other fiscal months</h4>
              <SavedInputsTable inputs={referenceInputs} unit={row.unit} label="Other fiscal months" />
            </div>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}

function Contributions({
  trace,
  reportQuery,
}: {
  trace: PerformanceWeightTraceDto;
  reportQuery: string | null;
}) {
  if (trace.contributors.length === 0) return null;

  const annual = trace.period === "annual";
  return (
    <Card id={CONTRIBUTIONS_SECTION} tabIndex={-1} className={SECTION_CLASS}>
      <CardHeader>
        <CardTitle><h3>Contributing items</h3></CardTitle>
      </CardHeader>
      <CardContent>
        <div role="region" aria-label="Contributing items" tabIndex={0} className={TABLE_WRAP_CLASS}>
          <table className={TABLE_CLASS}>
            <thead className={HEAD_CLASS}>
              <tr>
                <th scope="col" className={CELL_CLASS}>Item</th>
                <th scope="col" className={VALUE_CELL_CLASS}>Annual scorecard share</th>
                <th scope="col" className={VALUE_CELL_CLASS}>{annual ? "Full-year allocated weight" : "Allocated weight"}</th>
                <th scope="col" className={VALUE_CELL_CLASS}>{annual ? "Full-year earned score" : "Earned score"}</th>
                <th scope="col" className={CELL_CLASS}>Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {trace.contributors.map((child) => (
                <tr key={child.key} className="print:break-inside-avoid">
                  <th scope="row" className={`${CELL_CLASS} font-medium`}>
                    <a
                      href={performanceWeightTraceHref(
                        { scorecardId: trace.row.scorecardId, key: child.key },
                        trace.range,
                        trace.period,
                        reportQuery ?? undefined,
                      )}
                      className={TEXT_LINK_CLASS}>
                      {child.name}
                    </a>
                    <span className="block text-xs text-slate-600 dark:text-slate-400">{KIND_LABELS[child.kind]}</span>
                  </th>
                  <td className={VALUE_CELL_CLASS}>{formatPerformanceWeight(child.annualWeight)}</td>
                  <td className={VALUE_CELL_CLASS}>
                    <AllocationValue
                      value={child.result?.allocatedWeight ?? null}
                      known={child.result?.knownAllocatedWeight}
                      format={formatPerformanceWeight}
                    />
                  </td>
                  <td className={VALUE_CELL_CLASS}>
                    <AllocationValue
                      value={child.result?.score ?? null}
                      known={child.result?.knownScore}
                      format={formatPerformanceWeightScore}
                    />
                  </td>
                  <td className={CELL_CLASS}>{child.issue ?? child.result?.issue}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}

export default async function PerformanceWeightCalculationPage({
  searchParams,
}: {
  searchParams: Promise<Query>;
}) {
  const actor = await getScorecardActorOrRedirect();
  const query = await searchParams;
  const trace = await getPerformanceWeightTrace(actor, {
    scorecardId: first(query, "scorecardId"),
    rowKey: first(query, "rowKey"),
    startMonthIndex: first(query, "startMonthIndex"),
    endMonthIndex: first(query, "endMonthIndex"),
    period: first(query, "period"),
  });
  if (!trace) notFound();

  const { row, result, steps } = trace;
  const reportQuery = first(query, "reportQuery");
  const annual = trace.period === "annual";
  const context = [row.departmentName];
  if (row.kind === "activity" || row.kind === "objective") {
    if (row.perspectiveName) context.push(row.perspectiveName);
  }
  if (row.kind === "activity" && row.objectiveName) context.push(row.objectiveName);
  if (annual || trace.period === "as-of") context.push(`FY${trace.range.fiscalYear}/${trace.range.fiscalYear + 1}`);
  context.push(trace.periodLabel);
  const notes = Array.from(new Set(
    [row.issue, result?.issue].filter((issue): issue is string => !!issue),
  ));
  const parentName = row.kind === "activity"
    ? row.objectiveName
    : row.kind === "objective"
      ? row.perspectiveName
      : row.departmentName;
  const sectionLinks = [
    ...(trace.inputs.length > 0 && row.unit ? [{ id: INPUTS_SECTION, label: "Saved inputs" }] : []),
    ...(trace.contributors.length > 0 ? [{ id: CONTRIBUTIONS_SECTION, label: "Contributing items" }] : []),
    ...(steps.length > 0 ? [{ id: STEPS_SECTION, label: "Calculation steps" }] : []),
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={PERFORMANCE_WEIGHT_REPORT_TITLE}
        title={row.name}
        description={context.join(" · ")}
        actions={
          <a
            href={reportHref(trace, reportQuery)}
            className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800">
            <ArrowLeft className="size-4" aria-hidden="true" />
            Back to report
          </a>
        }
      />

      <PeriodNavigation trace={trace} reportQuery={reportQuery} />

      <Card>
        <CardHeader>
          <CardTitle><h3>Calculation result</h3></CardTitle>
          <CardDescription className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {isPerformanceWeightPreview(row) ? (
              <span className="rounded-md bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                Plan preview
              </span>
            ) : null}
            <span>
              Structure {reviewStatusLabel(row.structureStatus)} · Plans {reviewStatusLabel(row.planStatus)}
              {row.targetMetricMode ? ` · ${TARGET_METRIC_DEFINITIONS[row.targetMetricMode].label}` : ""}
            </span>
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <dl className="grid grid-cols-2 gap-2 lg:grid-cols-4 [&>div]:min-w-0 [&>div]:rounded-lg [&>div]:bg-muted/50 [&>div]:p-3 [&_dt]:text-muted-foreground [&_dd]:mt-1 [&_dd]:text-xl [&_dd]:font-semibold [&_dd]:tabular-nums [&_dd]:wrap-anywhere">
            <div>
              <dt>Annual scorecard share</dt>
              <dd>{formatPerformanceWeight(row.annualWeight)}</dd>
            </div>
            <div>
              <dt>{annual ? "Full-year allocated weight" : "Allocated weight"}</dt>
              <dd>
                <AllocationValue
                  value={result?.allocatedWeight ?? null}
                  known={result?.knownAllocatedWeight}
                  format={formatPerformanceWeight}
                  showUnavailableLabel
                />
              </dd>
            </div>
            <div>
              <dt>{annual ? "Full-year earned score" : "Earned score"}</dt>
              <dd>
                <AllocationValue
                  value={result?.score ?? null}
                  known={result?.knownScore}
                  format={formatPerformanceWeightScore}
                  showUnavailableLabel
                />
              </dd>
            </div>
            <div>
              <dt>Share of weight earned</dt>
              <dd>
                <AllocationValue
                  value={result?.achievement ?? null}
                  format={formatPerformanceWeight}
                  showUnavailableLabel
                />
              </dd>
            </div>
          </dl>
          {notes.length ? (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
              <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <ul aria-label="Calculation notes" className="space-y-1">
                {notes.map((note) => <li key={note}>{note}</li>)}
              </ul>
            </div>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t pt-3 print:hidden">
            <nav aria-label="Calculation sections">
              <ul className="flex flex-wrap items-center gap-x-4 gap-y-2">
                {sectionLinks.map(({ id, label }) => (
                  <li key={id}><a href={`#${id}`} className={TEXT_LINK_CLASS}>{label}</a></li>
                ))}
              </ul>
            </nav>
            {row.parentKey ? (
              <a
                href={performanceWeightTraceHref(
                  { scorecardId: row.scorecardId, key: row.parentKey },
                  trace.range,
                  trace.period,
                  reportQuery ?? undefined,
                )}
                className={`inline-flex items-start gap-1 ${TEXT_LINK_CLASS}`}>
                <ArrowUp aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                <span>{parentName ? `Parent calculation · ${parentName}` : "Parent calculation"}</span>
              </a>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <ActivityInputs trace={trace} />
      <Contributions trace={trace} reportQuery={reportQuery} />

      {steps.length > 0 ? (
        <Card id={STEPS_SECTION} tabIndex={-1} className={SECTION_CLASS}>
          <CardHeader><CardTitle><h3>Calculation steps</h3></CardTitle></CardHeader>
          <CardContent>
            <ol className="list-decimal divide-y pl-5 [&>li:first-child]:pt-0 [&>li:last-child]:pb-0">
              {steps.map((step, index) => (
                <li key={`${step.label}-${index}`} className="pl-1 py-3 marker:text-muted-foreground print:break-inside-avoid">
                  <h4 className="font-semibold">{step.label}</h4>
                  <div className={step.result === null ? "mt-1.5" : "mt-1.5 grid gap-2 md:grid-cols-[minmax(0,1fr)_minmax(9rem,0.4fr)]"}>
                    <code className="block rounded-md bg-muted px-2.5 py-1.5 whitespace-pre-wrap wrap-anywhere">
                      {step.expression}
                    </code>
                    {step.result !== null ? (
                      <div className="rounded-md border px-2.5 py-1.5 wrap-anywhere">
                        <span className="block text-xs text-muted-foreground">Exact result</span>
                        <span className="font-mono tabular-nums">{step.result}</span>
                      </div>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
