"use client";

import { useState } from "react";
import type { DashboardPerspectiveScore } from "@/lib/dashboard-types";

const COLORS = [
  "#0284c7",
  "#8b5cf6",
  "#10b981",
  "#f59e0b",
  "#f43f5e",
  "#64748b",
  "#0891b2",
  "#c026d3",
];

export function PerspectivePieChart({
  perspectives,
  departmentName,
}: {
  perspectives: DashboardPerspectiveScore[];
  departmentName: string;
}) {
  const [measure, setMeasure] = useState<
    "contribution" | "activities" | "weight"
  >("contribution");
  const [active, setActive] = useState<string | null>(null);
  const valueFor = (perspective: DashboardPerspectiveScore) =>
    measure === "contribution"
      ? (perspective.weightedContribution ?? 0)
      : measure === "activities"
        ? perspective.plannedActivityCount
        : perspective.weight;
  const total = perspectives.reduce(
    (sum, perspective) => sum + valueFor(perspective),
    0,
  );
  const activePerspective = perspectives.find(
    (perspective) => perspective.id === active,
  );
  const slices = perspectives.map((perspective, index) => {
    const value = valueFor(perspective);
    const previousTotal = perspectives
      .slice(0, index)
      .reduce((sum, item) => sum + valueFor(item), 0);
    const start =
      -Math.PI / 2 + (total ? (previousTotal / total) * Math.PI * 2 : 0);
    const angle = start + (total ? (value / total) * Math.PI * 2 : 0);
    const x1 = 110 + 92 * Math.cos(start),
      y1 = 110 + 92 * Math.sin(start);
    const x2 = 110 + 92 * Math.cos(angle),
      y2 = 110 + 92 * Math.sin(angle);
    const path = `M110,110 L${x1},${y1} A92,92 0 ${angle - start > Math.PI ? 1 : 0},1 ${x2},${y2} Z`;
    return {
      perspective,
      value,
      path,
      color: COLORS[index % COLORS.length],
      full: total > 0 && value === total,
    };
  });

  return (
    <div className="space-y-5">
      <label className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
        Slice size
        <select
          value={measure}
          aria-label="Slice size"
          onChange={(event) => {
            setMeasure(event.target.value as typeof measure);
            setActive(null);
          }}
          className="h-8 rounded-md border bg-background px-2 text-xs"
        >
          <option value="contribution">Earned score contribution</option>
          <option value="activities">Planned activities</option>
          <option value="weight">Assigned weights</option>
        </select>
      </label>
      {total > 0 ? (
        <div className="grid items-center gap-5 sm:grid-cols-[minmax(150px,220px)_1fr]">
          <div className="relative mx-auto w-full max-w-56">
            <svg
              viewBox="0 0 220 220"
              role="img"
              aria-label={`Perspectives for ${departmentName}, sized by ${measure === "contribution" ? "earned score contribution" : measure === "activities" ? "planned activities" : "assigned weight"}. Exact values are listed alongside.`}
              className="h-auto w-full"
            >
              {slices
                .filter((slice) => slice.value > 0)
                .map((slice) => (
                  <g
                    key={slice.perspective.id}
                    opacity={
                      active && active !== slice.perspective.id ? 0.4 : 1
                    }
                  >
                    {slice.full ? (
                      <circle cx="110" cy="110" r="92" fill={slice.color}>
                        <title>
                          {`${slice.perspective.name}: ${slice.value.toFixed(2)}`}
                        </title>
                      </circle>
                    ) : (
                      <path
                        d={slice.path}
                        fill={slice.color}
                        stroke="var(--background)"
                        strokeWidth="2"
                      >
                        <title>
                          {`${slice.perspective.name}: ${slice.value.toFixed(2)} · ${((slice.value / total) * 100).toFixed(1)}% of shown total`}
                        </title>
                      </path>
                    )}
                  </g>
                ))}
              <circle cx="110" cy="110" r="59" fill="var(--card)" />
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-12 text-center">
              <span className="text-2xl font-semibold tabular-nums">
                {measure === "activities"
                  ? activePerspective
                    ? valueFor(activePerspective)
                    : total
                  : (activePerspective
                      ? valueFor(activePerspective)
                      : total
                    ).toFixed(1)}
              </span>
              <span className="mt-1 line-clamp-2 text-[10px] text-muted-foreground">
                {activePerspective?.name ??
                  (measure === "contribution"
                    ? "earned points"
                    : measure === "activities"
                      ? "planned activities"
                      : "assigned weight %")}
              </span>
            </div>
          </div>
          <ul className="space-y-2">
            {slices.map((slice) => (
              <li key={slice.perspective.id}>
                <button
                  type="button"
                  aria-pressed={active === slice.perspective.id}
                  onClick={() =>
                    setActive(
                      active === slice.perspective.id
                        ? null
                        : slice.perspective.id,
                    )
                  }
                  className="flex w-full items-start gap-2 rounded-lg p-2 text-left text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <span
                    className="mt-0.5 size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: slice.color }}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">
                      {slice.perspective.name}
                    </span>
                    <span className="mt-1 block text-muted-foreground">
                      {slice.perspective.objectiveCount} objectives ·{" "}
                      {slice.perspective.plannedActivityCount}/
                      {slice.perspective.activityCount} activities planned ·{" "}
                      {slice.perspective.score === null
                        ? "No score"
                        : `${slice.perspective.score.toFixed(1)}% achievement`}
                    </span>
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums">
                    {valueFor(slice.perspective).toFixed(
                      measure === "activities" ? 0 : 1,
                    )}
                    <span className="mt-1 block font-normal text-muted-foreground">
                      {((slice.value / total) * 100).toFixed(1)}%
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed px-5 py-8 text-center text-sm text-muted-foreground">
          {measure === "contribution"
            ? "No earned score contribution for this selection. View planned activities or assigned weights for the perspective breakdown."
            : "No data for this selection."}
        </div>
      )}
      <p className="text-xs leading-5 text-muted-foreground">
        {measure === "contribution"
          ? "Slices show each perspective's contribution to the displayed score. Only planned perspectives share the score's total weight. Slice percentages are shares of that score; achievement is listed separately."
          : measure === "activities"
            ? "Slices count activities with a positive target in the selected period."
            : "Slices show the configured perspective weights."}{" "}
        Click a legend row to highlight it.
      </p>
    </div>
  );
}
