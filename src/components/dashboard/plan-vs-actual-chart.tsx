import type { DashboardPlanVsActualSummary } from "@/lib/dashboard-types";

/**
 * Direction-aware plan-versus-actual coverage.
 *
 * The denominator is the activities that actually carry a plan in the period;
 * unplanned activities are reported separately rather than counted as misses.
 * "Met or beat plan" already accounts for measurement direction: a
 * lower-is-better indicator that came in under plan lands here, not in
 * "below plan". Every count is printed beside its label, so the chart is not
 * the only way to read a value.
 */
export function PlanVsActualChart({
  summary,
  departmentName,
  periodLabel,
}: {
  summary: DashboardPlanVsActualSummary;
  departmentName: string;
  periodLabel: string;
}) {
  const segments = [
    {
      key: "met",
      label: "Met or beat plan",
      value: summary.metOrBeat,
      className: "bg-[#0ca30c]",
    },
    {
      key: "below",
      label: "Below plan",
      value: summary.belowPlan,
      className: "bg-[#d03b3b]",
    },
    {
      key: "not-entered",
      label: "No actual yet",
      value: summary.notEntered,
      className: "bg-slate-400 dark:bg-slate-500",
    },
  ];

  const total = summary.withPlan;

  if (total === 0) {
    return (
      <div className="rounded-lg border border-dashed p-6 text-sm text-slate-500">
        No activity in {departmentName} has a positive plan for {periodLabel},
        so plan versus actual cannot be compared yet.
      </div>
    );
  }

  const described = segments
    .map((segment) => `${segment.label}: ${segment.value}`)
    .join(", ");

  return (
    <div>
      <div
        role="img"
        aria-label={`Plan versus actual for ${departmentName}, ${periodLabel}. Of ${total} planned activities — ${described}.`}
        className="flex h-4 w-full gap-0.5 overflow-hidden rounded-md">
        {segments.map((segment, index) => {
          if (segment.value === 0) {
            return null;
          }

          const isFirst = segments
            .slice(0, index)
            .every((earlier) => earlier.value === 0);
          const isLast = segments
            .slice(index + 1)
            .every((later) => later.value === 0);

          return (
            <div
              key={segment.key}
              className={`${segment.className} ${
                isFirst ? "rounded-l-md" : ""
              } ${isLast ? "rounded-r-md" : ""}`}
              style={{ width: `${(segment.value / total) * 100}%` }}
            />
          );
        })}
      </div>

      <ul className="mt-3 grid gap-2 sm:grid-cols-3">
        {segments.map((segment) => (
          <li key={segment.key} className="flex items-start gap-2 text-sm">
            <span
              aria-hidden="true"
              className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-sm ${segment.className}`}
            />
            <span>
              <span className="font-semibold tabular-nums">
                {segment.value}
              </span>{" "}
              <span className="text-slate-600 dark:text-slate-400">
                {segment.label}
              </span>
            </span>
          </li>
        ))}
      </ul>

      <p className="mt-3 text-xs text-slate-500">
        {total} planned activit{total === 1 ? "y" : "ies"} in {periodLabel}.
        {summary.noPlan > 0
          ? ` ${summary.noPlan} activit${
              summary.noPlan === 1 ? "y has" : "ies have"
            } no plan this period and ${summary.noPlan === 1 ? "is" : "are"} not scored.`
          : ""}{" "}
        Achievement respects each indicator&apos;s direction: for a
        lower-is-better measure, an actual at or below plan counts as met.
      </p>
    </div>
  );
}
