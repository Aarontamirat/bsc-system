"use client";

import Link from "next/link";
import { CheckCircle2, ArrowRight } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { DashboardDto } from "@/lib/dashboard-types";

export function PerformanceInsights({
  dashboard,
}: {
  dashboard: DashboardDto;
}) {
  const { analytics, period } = dashboard;
  const maximum = Math.max(
    1,
    ...analytics.dataCoverage.map((month) => month.planned),
  );
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Reporting coverage</CardTitle>
          <CardDescription>
            Activities with complete actuals for each month in {period.label}.
            Cumulative increments require earlier planned months too.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {analytics.dataCoverage.some((month) => month.planned > 0) ? (
            <>
              <div
                className="flex h-48 items-end gap-3"
                role="img"
                aria-label={analytics.dataCoverage
                  .map(
                    (month) =>
                      `${month.label}: ${month.recorded} of ${month.planned} planned activities complete`,
                  )
                  .join(". ")}
              >
                {analytics.dataCoverage.map((month) => (
                  <div
                    key={month.label}
                    className="flex min-w-0 flex-1 flex-col items-center gap-2"
                  >
                    <span className="text-[10px] font-medium tabular-nums text-muted-foreground">
                      {month.recorded}/{month.planned}
                    </span>
                    <div
                      className="relative w-full max-w-12 overflow-hidden rounded-t-md bg-sky-100 dark:bg-sky-950"
                      style={{ height: `${(month.planned / maximum) * 140}px` }}
                    >
                      <div
                        className="absolute inset-x-0 bottom-0 rounded-t-md bg-sky-500"
                        style={{
                          height: `${month.planned ? (month.recorded / month.planned) * 100 : 0}%`,
                        }}
                      />
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {month.label}
                    </span>
                  </div>
                ))}
              </div>
              <p className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
                <span className="size-2 rounded bg-sky-500" />
                Complete
                <span className="ml-3 size-2 rounded bg-sky-100 dark:bg-sky-950" />
                Awaiting actuals
              </p>
              <details className="mt-4 text-xs">
                <summary className="cursor-pointer text-muted-foreground">
                  View chart data
                </summary>
                <table className="mt-2 w-full text-left">
                  <thead>
                    <tr>
                      <th className="py-2">Month</th>
                      <th>Planned activities</th>
                      <th>Complete actuals</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics.dataCoverage.map((month) => (
                      <tr key={month.label} className="border-t">
                        <td className="py-2">{month.label}</td>
                        <td>{month.planned}</td>
                        <td>{month.recorded}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            </>
          ) : (
            <p className="rounded-xl border border-dashed p-8 text-sm text-muted-foreground">
              No activities have a target in this selection.
            </p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Where to focus next</CardTitle>
          <CardDescription>
            Up to eight activities with the lowest achievement in this
            selection.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {analytics.attention.length ? (
            <ul className="space-y-3">
              {analytics.attention.map((activity) => (
                <li
                  key={activity.id}
                  className="flex items-start justify-between gap-3 rounded-xl border p-3"
                >
                  <div className="min-w-0">
                    <Link
                      href={`/data-entry?scorecardId=${activity.scorecardId}`}
                      className="text-sm font-semibold hover:text-sky-600"
                    >
                      {activity.name}
                    </Link>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {activity.direction === "LOWER_IS_BETTER"
                        ? "↓ Lower is better"
                        : "↑ Higher is better"}
                    </p>
                    {activity.missingActuals > 0 && (
                      <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                        {activity.missingActuals} required month
                        {activity.missingActuals === 1 ? "" : "s"} awaiting
                        actuals
                      </p>
                    )}
                  </div>
                  <span
                    className={`shrink-0 rounded-lg px-2 py-1 text-sm font-semibold ${activity.achievement >= 80 ? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300" : "bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300"}`}
                  >
                    {activity.achievement.toFixed(1)}%
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
              <CheckCircle2 className="mx-auto mb-3 size-8 text-emerald-500" />
              {analytics.activityCount
                ? "No below-target activities in this selection."
                : "Add activities and targets to see priorities here."}
            </div>
          )}
        </CardContent>
      </Card>
      {analytics.pendingReviews.length > 0 && (
        <Card className="border-sky-200 lg:col-span-2 dark:border-sky-900">
          <CardHeader>
            <CardTitle>Your review queue</CardTitle>
            <CardDescription>
              Submissions you have review rights to decide for this department.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-3 md:grid-cols-2">
              {analytics.pendingReviews.map((item) => (
                <li
                  key={`${item.scorecardId}:${item.kind}`}
                  className="flex items-center justify-between gap-4 rounded-xl border bg-sky-50/40 p-4 dark:bg-sky-950/20"
                >
                  <div>
                    <p className="text-sm font-semibold">
                      {item.departmentName}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {item.kind === "STRUCTURE"
                        ? "Scorecard structure"
                        : "Monthly plans"}
                      {item.submittedAt
                        ? ` · ${new Date(item.submittedAt).toLocaleDateString("en-GB", { timeZone: "Africa/Nairobi", dateStyle: "medium" })}`
                        : ""}
                    </p>
                  </div>
                  <Link
                    href={`/scorecards/${item.scorecardId}#${item.kind === "STRUCTURE" ? "structure-review" : "plan-review"}`}
                    className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-sky-600 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-700"
                  >
                    Review
                    <ArrowRight className="h-3 w-3" />
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
