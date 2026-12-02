"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Filter, Loader2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FISCAL_MONTHS } from "@/lib/bsc-calculations";
import type { DashboardDto } from "@/lib/dashboard-types";

export function PeriodSelector({ dashboard }: { dashboard: DashboardDto }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const {
    period,
    departments,
    selectedDepartmentId,
    selectedPerspectiveId,
    perspectiveOptions,
  } = dashboard;
  function navigate(next: Record<string, string>) {
    const params = new URLSearchParams({
      fiscalYear: String(period.fiscalYear),
      periodKind: period.kind,
      monthIndex: String(period.selectedMonthIndex ?? 11),
    });
    if (selectedDepartmentId) params.set("departmentId", selectedDepartmentId);
    if (selectedPerspectiveId)
      params.set("perspectiveId", selectedPerspectiveId);
    for (const [key, value] of Object.entries(next)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    if (next.departmentId || next.fiscalYear) params.delete("perspectiveId");
    startTransition(() => router.push(`/dashboard?${params.toString()}`));
  }
  const control =
    "mt-1.5 h-10 w-full rounded-lg border bg-background px-3 text-sm text-foreground disabled:opacity-60";
  return (
    <div
      className="rounded-2xl border bg-card p-4 shadow-sm"
      aria-busy={pending}
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <Filter className="h-4 w-4 text-sky-600" /> Focus your dashboard
        </p>
        <Button
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={() => startTransition(() => router.push("/dashboard"))}
        >
          <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
          Reset
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[1.5fr_1fr_1fr_1fr_1.5fr]">
        <label className="text-xs font-medium text-muted-foreground">
          Department
          <select
            className={control}
            value={selectedDepartmentId ?? ""}
            aria-label="Department"
            disabled={pending || !departments.length}
            onChange={(event) => navigate({ departmentId: event.target.value })}
          >
            {!departments.length && (
              <option value="">No access assigned</option>
            )}
            {departments.map((department) => (
              <option
                key={department.departmentId}
                value={department.departmentId}
              >
                {department.departmentName}
                {department.isOwnDepartment ? " · Home" : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-medium text-muted-foreground">
          Fiscal year
          <select
            className={control}
            value={period.fiscalYear}
            aria-label="Fiscal year"
            disabled={pending}
            onChange={(event) => navigate({ fiscalYear: event.target.value })}
          >
            {period.fiscalYearOptions.map((year) => (
              <option key={year} value={year}>
                FY{year}/{year + 1}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-medium text-muted-foreground">
          Period
          <select
            className={control}
            value={period.kind}
            aria-label="Period"
            disabled={pending}
            onChange={(event) => navigate({ periodKind: event.target.value })}
          >
            <option value="MONTH">Month</option>
            <option value="QUARTER">Quarter</option>
            <option value="YTD">Year to date</option>
            <option value="YEAR">Whole fiscal year</option>
          </select>
        </label>
        <label className="text-xs font-medium text-muted-foreground">
          {period.kind === "QUARTER" ? "Quarter" : "Through month"}
          <select
            className={control}
            value={
              period.kind === "QUARTER"
                ? Math.floor((period.selectedMonthIndex ?? 11) / 3)
                : (period.selectedMonthIndex ?? 11)
            }
            disabled={pending || period.kind === "YEAR"}
            aria-label={period.kind === "QUARTER" ? "Quarter" : "Through month"}
            onChange={(event) =>
              navigate({
                monthIndex: String(
                  period.kind === "QUARTER"
                    ? Number(event.target.value) * 3 + 2
                    : Number(event.target.value),
                ),
              })
            }
          >
            {period.kind === "QUARTER"
              ? [0, 1, 2, 3].map((quarter) => (
                  <option key={quarter} value={quarter}>
                    Q{quarter + 1} · {FISCAL_MONTHS[quarter * 3].shortName}–
                    {FISCAL_MONTHS[quarter * 3 + 2].shortName}
                  </option>
                ))
              : FISCAL_MONTHS.map((month) => (
                  <option key={month.index} value={month.index}>
                    {month.longName}
                  </option>
                ))}
          </select>
        </label>
        <label className="text-xs font-medium text-muted-foreground">
          Perspective
          <select
            className={control}
            value={selectedPerspectiveId ?? ""}
            aria-label="Perspective"
            disabled={pending || !perspectiveOptions.length}
            onChange={(event) =>
              navigate({ perspectiveId: event.target.value })
            }
          >
            <option value="">All perspectives</option>
            {perspectiveOptions.map((perspective) => (
              <option key={perspective.id} value={perspective.id}>
                {perspective.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p
        className="mt-3 flex items-center gap-2 text-xs text-muted-foreground"
        role="status"
      >
        {pending ? (
          <>
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Updating dashboard…
          </>
        ) : (
          <>
            All metrics use the selected department, period and perspective.
            Cumulative metrics include July through the period end.
          </>
        )}
      </p>
    </div>
  );
}
