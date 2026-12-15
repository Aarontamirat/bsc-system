"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import {
  CONSOLIDATED_REPORT_FILTERS_ID,
  PERFORMANCE_WEIGHT_FOCUS_PARAM,
  PERFORMANCE_WEIGHT_VIEW_PARAM,
  type PerformanceWeightView,
} from "@/lib/performance-weight-report";

const VIEWS = [
  { value: "overview", label: "Overview" },
  { value: "monthly", label: "Month by month" },
] as const;

export function ReportAllocationDisplay({
  initialView,
  focusId,
  children,
}: {
  initialView: PerformanceWeightView;
  focusId: string | null;
  children: ReactNode;
}) {
  const [view, setView] = useState(initialView);
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!focusId) return;

    const frame = requestAnimationFrame(() => {
      const link = document.getElementById(focusId);
      if (
        !(link instanceof HTMLAnchorElement) ||
        !container.current?.contains(link) ||
        !link.getClientRects().length
      ) return;

      link.scrollIntoView({ block: "center", inline: "center" });
      link.focus({ preventScroll: true });
    });

    return () => cancelAnimationFrame(frame);
  }, [focusId]);

  function selectView(next: PerformanceWeightView) {
    if (view === next) return;

    setView(next);
    const url = new URL(window.location.href);
    url.searchParams.set(PERFORMANCE_WEIGHT_VIEW_PARAM, next);
    url.searchParams.delete(PERFORMANCE_WEIGHT_FOCUS_PARAM);
    window.history.replaceState(null, "", url);
  }

  return (
    <div ref={container} data-view={view} className="group/allocation min-w-0">
      <div className="flex flex-wrap items-center px-4 pb-3 sm:px-6 print:hidden">
        <div
          role="group"
          aria-label="Allocation view"
          className="inline-flex max-w-full flex-wrap gap-1 rounded-lg bg-muted p-1">
          {VIEWS.map(({ label, value }) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              onClick={() => selectView(value)}
              className="min-h-10 rounded-md px-3 text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-xs sm:min-h-8">
              {label}
            </button>
          ))}
        </div>
      </div>
      <input type="hidden" form={CONSOLIDATED_REPORT_FILTERS_ID} name={PERFORMANCE_WEIGHT_VIEW_PARAM} value={view} />
      {children}
    </div>
  );
}
