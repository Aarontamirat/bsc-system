import {
  AlertTriangle,
  CheckCircle2,
  MinusCircle,
  XCircle,
} from "lucide-react";

import type { DashboardDepartmentRow } from "@/lib/dashboard-types";

/**
 * Distribution of department performance states.
 *
 * Status colour is always paired with an icon and a written label, never used
 * alone, and the counts are printed, so the meaning survives colour-blindness,
 * greyscale printing and forced-colours mode.
 */
const STATES = [
  {
    key: "green",
    label: "On track",
    hint: "Score of 100 or more",
    className: "text-[#0ca30c]",
    barClassName: "bg-[#0ca30c]",
    icon: CheckCircle2,
  },
  {
    key: "yellow",
    label: "Watch",
    hint: "Score between 80 and 100",
    className: "text-[#fab219]",
    barClassName: "bg-[#fab219]",
    icon: AlertTriangle,
  },
  {
    key: "red",
    label: "Behind",
    hint: "Score below 80",
    className: "text-[#d03b3b]",
    barClassName: "bg-[#d03b3b]",
    icon: XCircle,
  },
  {
    key: "none",
    label: "No score",
    hint: "No comparable plans and actuals",
    className: "text-slate-400",
    barClassName: "bg-slate-300 dark:bg-slate-600",
    icon: MinusCircle,
  },
] as const;

export function StatusDistribution({
  departments,
}: {
  departments: DashboardDepartmentRow[];
}) {
  const counts = {
    green: departments.filter((department) => department.status === "GREEN")
      .length,
    yellow: departments.filter((department) => department.status === "YELLOW")
      .length,
    red: departments.filter((department) => department.status === "RED").length,
    none: departments.filter((department) => department.score === null).length,
  };

  const total = departments.length;

  if (total === 0) {
    return (
      <p className="rounded-lg border border-dashed p-6 text-sm text-slate-500">
        No department is available in your access scope.
      </p>
    );
  }

  return (
    <div>
      <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-md">
        {STATES.filter((state) => counts[state.key] > 0).map((state) => (
          <div
            key={state.key}
            className={state.barClassName}
            style={{ width: `${(counts[state.key] / total) * 100}%` }}
          />
        ))}
      </div>

      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {STATES.map((state) => {
          const Icon = state.icon;

          return (
            <li key={state.key} className="flex items-start gap-2">
              <Icon
                aria-hidden="true"
                className={`mt-0.5 h-4 w-4 shrink-0 ${state.className}`}
              />
              <div className="min-w-0 text-sm">
                <p className="font-medium">
                  {counts[state.key]}{" "}
                  <span className="font-normal text-slate-600 dark:text-slate-400">
                    {state.label}
                  </span>
                </p>
                <p className="text-xs text-slate-500">{state.hint}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
