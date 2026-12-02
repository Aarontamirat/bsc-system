import type { DashboardPerspectiveScore } from "@/lib/dashboard-types";

/**
 * Perspective performance for the selected department.
 *
 * Magnitude comparison, so one hue for every bar — the bar length is the
 * measure and colour carries no extra meaning. A perspective with no score is
 * shown as "No score" rather than an empty zero bar, because the two are
 * different facts.
 */
export function PerspectivePerformance({
  perspectives,
  departmentName,
}: {
  perspectives: DashboardPerspectiveScore[];
  departmentName: string;
}) {
  if (perspectives.length === 0) {
    return (
      <div className="rounded-lg border border-dashed p-6 text-sm text-slate-500">
        {departmentName} has no perspectives for the selected fiscal year.
      </div>
    );
  }

  return (
    <ul className="space-y-3">
      {perspectives.map((perspective) => (
        <li key={perspective.id}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate font-medium">
              {perspective.name}
              <span className="ml-1.5 text-xs font-normal text-slate-500">
                weight {perspective.weight.toFixed(1)}%
              </span>
            </span>
            <span className="shrink-0 font-semibold tabular-nums">
              {perspective.score === null
                ? "No score"
                : perspective.score.toFixed(1)}
            </span>
          </div>
          <div
            className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
            role="img"
            aria-label={`${perspective.name}: ${
              perspective.score === null
                ? "no comparable score"
                : `${perspective.score.toFixed(1)} out of 100`
            }`}>
            {perspective.score === null ? null : (
              <div
                className="h-full rounded-full bg-[#2a78d6] dark:bg-[#3987e5]"
                style={{
                  width: `${Math.min(Math.max(perspective.score, 0), 100)}%`,
                }}
              />
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
