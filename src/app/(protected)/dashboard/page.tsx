import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  ShieldCheck,
  Target,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { PeriodSelector } from "@/components/dashboard/period-selector";
import { PerspectivePieChart } from "@/components/dashboard/perspective-pie-chart";
import { PerspectivePerformance } from "@/components/dashboard/perspective-performance";
import { ScoreTrendChart } from "@/components/dashboard/score-trend-chart";
import { PlanVsActualChart } from "@/components/dashboard/plan-vs-actual-chart";
import { PerformanceInsights } from "@/components/dashboard/performance-insights";
import { ScorecardCreateDialog } from "@/components/scorecards/scorecard-create-dialog";
import { getScorecardActorOrRedirect } from "@/lib/scorecard-actor";
import { resolveDepartmentScope } from "@/lib/department-scope";
import { getDepartmentDashboard } from "@/lib/services/dashboard.service";
import { ScorecardServiceError } from "@/lib/services/scorecard-errors";
import { formatFiscalYearLabel } from "@/lib/bsc-calculations";
import { REVIEW_STATUS_DEFINITIONS } from "@/lib/review";

export const dynamic = "force-dynamic";
type Props = {
  searchParams: Promise<{
    fiscalYear?: string;
    monthIndex?: string;
    departmentId?: string;
    perspectiveId?: string;
    periodKind?: string;
  }>;
};

export default async function DashboardPage({ searchParams }: Props) {
  const actor = await getScorecardActorOrRedirect();
  const params = await searchParams;
  const dashboard = await getDepartmentDashboard(actor, params).catch(
    (error: unknown) => {
      if (error instanceof ScorecardServiceError && error.code === "FORBIDDEN")
        return null;
      throw error;
    },
  );
  if (!dashboard)
    return (
      <div className="rounded-2xl border bg-card p-8">
        <ShieldCheck className="mb-4 size-8 text-muted-foreground" />
        <h1 className="text-xl font-semibold">Department unavailable</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          This department is outside your assigned access or is inactive.
        </p>
        <Link
          href="/dashboard"
          className="mt-5 inline-flex items-center gap-2 text-sm font-medium text-sky-600"
        >
          Return to your dashboard
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    );
  const { selected, analytics, period } = dashboard;
  const coverage = analytics.plannedCells
    ? (analytics.recordedCells / analytics.plannedCells) * 100
    : null;
  const perspectiveName = dashboard.perspectiveOptions.find(
    (perspective) => perspective.id === dashboard.selectedPerspectiveId,
  )?.name;
  const scope = await resolveDepartmentScope(actor);
  const reportParams = new URLSearchParams({
    fiscalYear: String(period.fiscalYear),
    startMonthIndex: String(period.monthIndexes[0]),
    endMonthIndex: String(period.monthIndexes.at(-1)),
    ...(selected ? { departmentId: selected.departmentId } : {}),
    ...(dashboard.selectedPerspectiveId
      ? { perspectives: dashboard.selectedPerspectiveId }
      : {}),
  });

  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-3xl bg-linear-to-br from-slate-950 via-slate-900 to-sky-950 px-6 py-7 text-white sm:px-8">
        <div className="pointer-events-none absolute -right-12 -top-20 size-72 rounded-full border-[36px]" style={{ borderColor: "rgba(255,255,255,0.05)" }} />
        <div className="relative flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-sky-300">
              {formatFiscalYearLabel(period.fiscalYear)} · Balanced scorecard
            </p>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight">
              {selected?.departmentName ?? "Your dashboard"}
            </h1>
            <p className="mt-2 text-sm text-slate-300">
              {period.label}
              {perspectiveName
                ? ` · ${perspectiveName}`
                : " · All perspectives"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {selected?.scorecardId && (
              <>
                <Link
                  href={`/data-entry?scorecardId=${selected.scorecardId}`}
                  className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2.5 text-sm font-medium text-white hover:bg-sky-400"
                >
                  {selected.isReadOnly
                    ? "View monthly results"
                    : "Enter results"}
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href={`/reports?${reportParams}`}
                  className="rounded-lg border border-white/20 px-4 py-2.5 text-sm font-medium hover:bg-white/10"
                >
                  Open report
                </Link>
              </>
            )}
            {selected?.isReadOnly && (
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 text-xs">
                <Eye className="h-3.5 w-3.5" />
                View access
              </span>
            )}
          </div>
        </div>
      </section>
      <PeriodSelector dashboard={dashboard} />
      {dashboard.filterNotice && (
        <p
          role="status"
          className="rounded-lg border bg-muted/30 p-3 text-sm text-muted-foreground"
        >
          {dashboard.filterNotice}
        </p>
      )}
      {!selected ? (
        <Card>
          <CardContent className="p-8">
            <ShieldCheck className="mb-3 size-8 text-muted-foreground" />
            <h2 className="text-lg font-semibold">
              No department access assigned
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              An Administration administrator can assign departments and rights
              in Users → Department access.
            </p>
            <Link
              href="/admin/users"
              className="mt-4 inline-block text-sm font-medium text-sky-600"
            >
              View your account settings
            </Link>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[
              {
                label: perspectiveName
                  ? "Perspective achievement"
                  : "Department score",
                value:
                  selected.score === null
                    ? "—"
                    : `${selected.score.toFixed(1)}%`,
                note:
                  selected.score === null
                    ? selected.unavailableReason!
                    : "Weighted achievement · capped at 100%",
                icon: BarChart3,
              },
              {
                label: "Targets met",
                value: `${selected.planVsActual.metOrBeat} / ${selected.planVsActual.withPlan}`,
                note: `${selected.planVsActual.notEntered} awaiting complete actuals`,
                icon: CheckCircle2,
              },
              {
                label: "Actuals recorded",
                value: coverage === null ? "—" : `${coverage.toFixed(0)}%`,
                note: `${analytics.recordedCells} of ${analytics.plannedCells} required entries`,
                icon: ClipboardCheck,
              },
              {
                label: "Planned activities",
                value: `${selected.plannedActivityCount} / ${selected.activityCount}`,
                note: `${analytics.cumulativeCount} cumulative metrics in this selection`,
                icon: Target,
              },
            ].map(({ label, value, note, icon: Icon }) => (
              <Card key={label}>
                <CardContent className="p-5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-muted-foreground">
                      {label}
                    </p>
                    <Icon className="h-4 w-4 text-sky-600" />
                  </div>
                  <p className="mt-3 text-3xl font-semibold tabular-nums tracking-tight">
                    {value}
                  </p>
                  <p className="mt-2 text-xs leading-5 text-muted-foreground">
                    {note}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
          {!selected.scorecardId && (
            <Card>
              <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
                <div>
                  <p className="font-semibold">
                    Start this fiscal year’s scorecard
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {scope.creatableDepartmentIds.includes(
                      selected.departmentId,
                    )
                      ? "Create a scorecard, add your objectives and activities, then enter monthly targets."
                      : "A user with create access can set up the scorecard for this department."}
                  </p>
                </div>
                {scope.creatableDepartmentIds.includes(
                  selected.departmentId,
                ) && (
                  <ScorecardCreateDialog
                    key={`${selected.departmentId}:${period.fiscalYear}`}
                    initialYear={period.fiscalYear}
                    departments={[
                      {
                        id: selected.departmentId,
                        name: selected.departmentName,
                      },
                    ]}
                  />
                )}
              </CardContent>
            </Card>
          )}
          {selected.scorecardId && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">Scorecard workflow</span>
                {selected.structureStatus && (
                  <Badge
                    variant="outline"
                    className={
                      REVIEW_STATUS_DEFINITIONS[selected.structureStatus]
                        .badgeClassName
                    }
                  >
                    Structure:{" "}
                    {REVIEW_STATUS_DEFINITIONS[selected.structureStatus].label}
                  </Badge>
                )}
                {selected.planStatus && (
                  <Badge
                    variant="outline"
                    className={
                      REVIEW_STATUS_DEFINITIONS[selected.planStatus]
                        .badgeClassName
                    }
                  >
                    Plans:{" "}
                    {REVIEW_STATUS_DEFINITIONS[selected.planStatus].label}
                  </Badge>
                )}
                {selected.structureStatus !== "APPROVED" ||
                selected.planStatus !== "APPROVED" ? (
                  <span className="text-muted-foreground">
                    Figures are previews until approval.
                  </span>
                ) : null}
              </div>
              <Link
                className="font-medium text-sky-600"
                href={`/scorecards/${selected.scorecardId}`}
              >
                Open scorecard →
              </Link>
            </div>
          )}
          <div className="grid gap-5 xl:grid-cols-[1.3fr_1fr]">
            <Card>
              <CardHeader>
                <CardTitle>Perspectives in detail</CardTitle>
                <CardDescription>
                  {selected.departmentName} · {period.label}
                  {perspectiveName ? ` · ${perspectiveName}` : ""}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <PerspectivePieChart
                  key={`${selected.departmentId}:${period.label}:${dashboard.selectedPerspectiveId}`}
                  perspectives={selected.perspectives}
                  departmentName={selected.departmentName}
                />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Perspective achievement</CardTitle>
                <CardDescription>
                  Achievement for planned work after activity and objective
                  weights are applied.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <PerspectivePerformance
                  perspectives={selected.perspectives}
                  departmentName={selected.departmentName}
                />
                <div className="mt-6 border-t pt-5">
                  <p className="mb-3 text-sm font-semibold">
                    Target attainment
                  </p>
                  <PlanVsActualChart
                    summary={selected.planVsActual}
                    departmentName={selected.departmentName}
                    periodLabel={period.label}
                  />
                </div>
              </CardContent>
            </Card>
          </div>
          <Card>
            <CardHeader>
              <CardTitle>Performance through the fiscal year</CardTitle>
              <CardDescription>
                {dashboard.trend.scopeLabel}. Each point is a monthly score for
                periodic metrics and a YTD score for cumulative metrics. Gaps
                mean no comparable score or a future month without reported results.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ScoreTrendChart
                trend={dashboard.trend}
                selectedMonthIndex={period.selectedMonthIndex}
              />
            </CardContent>
          </Card>
          <PerformanceInsights dashboard={dashboard} />
        </>
      )}
    </div>
  );
}
