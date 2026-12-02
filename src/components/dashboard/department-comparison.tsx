import Link from "next/link";

import type { DashboardDepartmentRow } from "@/lib/dashboard-types";

/**
 * Department comparison for the selected period.
 *
 * Only departments that produced a comparable score are charted; the excluded
 * ones are listed underneath with their reason, so the chart never implies a
 * zero for a department that simply had nothing to score. Bars use one hue
 * because department identity is carried by the row label, not by colour.
 */
export function DepartmentComparison({
  departments,
  selectedDepartmentId,
  period,
}: {
  departments: DashboardDepartmentRow[];
  selectedDepartmentId: string | null;
  period: {
    fiscalYear: number;
    selectedMonthIndex: number | null;
  };
}) {
  const scored = departments
    .filter(
      (department): department is DashboardDepartmentRow & { score: number } =>
        department.score !== null,
    )
    .sort((a, b) => b.score - a.score);

  const excluded = departments.filter(
    (department) => department.score === null,
  );

  if (scored.length === 0) {
    return (
      <div className="rounded-lg border border-dashed p-6 text-sm text-slate-500">
        No department has a comparable score for this period, so there is
        nothing to compare.
      </div>
    );
  }

  const linkFor = (departmentId: string) =>
    `/dashboard?fiscalYear=${period.fiscalYear}${
      period.selectedMonthIndex === null
        ? ""
        : `&monthIndex=${period.selectedMonthIndex}`
    }&departmentId=${departmentId}`;

  return (
    <div>
      <ul className="space-y-3">
        {scored.map((department) => (
          <li key={department.departmentId}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <Link
                href={linkFor(department.departmentId)}
                className={`truncate hover:text-sky-700 ${
                  department.departmentId === selectedDepartmentId
                    ? "font-semibold"
                    : "font-medium"
                }`}
                style={{ paddingLeft: department.depth * 12 }}>
                {department.departmentName}
              </Link>
              <span className="shrink-0 font-semibold tabular-nums">
                {department.score.toFixed(1)}
              </span>
            </div>
            <div
              className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
              role="img"
              aria-label={`${department.departmentName}: ${department.score.toFixed(
                1,
              )} out of 100`}>
              <div
                className="h-full rounded-full bg-[#2a78d6] dark:bg-[#3987e5]"
                style={{
                  width: `${Math.min(Math.max(department.score, 0), 100)}%`,
                }}
              />
            </div>
          </li>
        ))}
      </ul>

      {excluded.length > 0 ? (
        <p className="mt-4 text-xs text-slate-500">
          {excluded.length} department{excluded.length === 1 ? "" : "s"} not
          charted because {excluded.length === 1 ? "it has" : "they have"} no
          comparable score this period. They are never treated as zero.
        </p>
      ) : null}
    </div>
  );
}
