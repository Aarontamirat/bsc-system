"use client";

import { useState } from "react";
import { Eye, LayoutList, SlidersHorizontal } from "lucide-react";

import { ReportColumnPicker } from "@/components/reports/report-column-picker";
import {
  REPORT_DETAIL_LEVELS,
  REPORT_DETAIL_LEVEL_DEFINITIONS,
  REPORT_STATUSES,
  type ReportDetailLevel,
} from "@/lib/report-options";
import type { PerformanceStatus } from "@/lib/bsc-calculations";
import type { ConsolidatedReportDto } from "@/lib/report-types";

type Props = {
  report: ConsolidatedReportDto;
  multiDepartment: boolean;
};

const STATUS_LABELS: Record<PerformanceStatus, string> = {
  GREEN: "Green",
  YELLOW: "Yellow",
  RED: "Red",
  NO_PLAN: "No plan",
};

const STATUS_SWATCHES: Record<PerformanceStatus, string> = {
  GREEN:
    "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300",
  YELLOW:
    "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
  RED: "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300",
  NO_PLAN:
    "border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300",
};

function setsEqual(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((entry) => b.includes(entry));
}

/**
 * The report's options, in one place.
 *
 * Everything here is a plain form control inside the report form, so the whole
 * set is submitted together and the server rebuilds the report from it. That is
 * deliberate: the on-screen table, the printed view, the CSV and the PDF are
 * four renderings of one server-built structure, so a filter cannot apply to
 * the table and miss the export.
 *
 * "Unapplied changes" is shown for the same reason the column picker shows it —
 * these controls change what will be reported, and it should be obvious that
 * the change takes effect with **Apply filters** rather than immediately.
 */
export function ReportOptionsPanel({ report, multiDepartment }: Props) {
  const { options, filterTree } = report;

  const [open, setOpen] = useState(options.isFiltered);
  const [level, setLevel] = useState<ReportDetailLevel>(options.level);
  const [showSections, setShowSections] = useState(options.showSections);
  const [hideUnplanned, setHideUnplanned] = useState(options.hideUnplanned);

  // Held separately from the effective value so that switching to a summary
  // level and back does not silently discard the user's choice about months.
  const [monthlyChoice, setMonthlyChoice] = useState(options.showMonthly);

  const [statuses, setStatuses] = useState<PerformanceStatus[]>(
    () => [...options.statuses],
  );
  const [objectiveIds, setObjectiveIds] = useState<string[]>(
    () => [...options.objectiveIds],
  );

  const allObjectiveIds = filterTree.perspectives.flatMap((perspective) =>
    perspective.objectives.map((objective) => objective.id),
  );

  const objectiveIdSet = new Set(objectiveIds);

  /** A perspective is reported exactly when every one of its objectives is. */
  const perspectiveIsSelected = (perspectiveId: string) => {
    const perspective = filterTree.perspectives.find(
      (entry) => entry.id === perspectiveId,
    );

    return (
      perspective !== undefined &&
      perspective.objectives.length > 0 &&
      perspective.objectives.every((objective) => objectiveIdSet.has(objective.id))
    );
  };

  const selectedPerspectiveIds = filterTree.perspectives
    .filter((perspective) => perspectiveIsSelected(perspective.id))
    .map((perspective) => perspective.id);

  // The expression of "no filter" is an empty list, so a fully-selected tree
  // submits nothing and the URL stays readable.
  const submittedPerspectives =
    selectedPerspectiveIds.length === filterTree.perspectives.length
      ? []
      : selectedPerspectiveIds;

  const submittedObjectives =
    objectiveIds.length === allObjectiveIds.length ? [] : objectiveIds;

  const allStatusesSelected = statuses.length === REPORT_STATUSES.length;

  const summaryLevel = level !== "full";
  const effectiveMonthly = summaryLevel ? false : monthlyChoice;

  function toggleStatus(status: PerformanceStatus) {
    setStatuses((current) =>
      current.includes(status)
        ? current.filter((entry) => entry !== status)
        : [...current, status],
    );
  }

  /** Selecting a perspective selects its objectives; clearing it clears them. */
  function togglePerspective(perspectiveId: string) {
    const perspective = filterTree.perspectives.find(
      (entry) => entry.id === perspectiveId,
    );

    if (!perspective) {
      return;
    }

    const childIds = perspective.objectives.map((objective) => objective.id);
    const isSelected = perspectiveIsSelected(perspectiveId);

    setObjectiveIds((current) =>
      isSelected
        ? current.filter((entry) => !childIds.includes(entry))
        : Array.from(new Set([...current, ...childIds])),
    );
  }

  function toggleObjective(objectiveId: string) {
    setObjectiveIds((current) =>
      current.includes(objectiveId)
        ? current.filter((entry) => entry !== objectiveId)
        : [...current, objectiveId],
    );
  }

  // Compared through the values that would actually be submitted, so that
  // selecting every perspective reports "no change" rather than pretending the
  // user asked for something.
  const changed =
    level !== options.level ||
    effectiveMonthly !== options.showMonthly ||
    showSections !== options.showSections ||
    hideUnplanned !== options.hideUnplanned ||
    !setsEqual(statuses, options.statuses) ||
    !setsEqual(submittedObjectives, options.objectiveIds);

  const resetHref = (() => {
    const params = new URLSearchParams();

    if (report.includeAllDepartments) {
      params.set("allDepartments", "1");
    } else if (report.selectedScorecardId) {
      params.set("scorecardId", report.selectedScorecardId);
    }

    params.set("fiscalYear", String(report.range.fiscalYear));
    params.set("startMonthIndex", String(report.range.startMonthIndex));
    params.set("endMonthIndex", String(report.range.endMonthIndex));

    return `/reports?${params.toString()}`;
  })();

  const selectedRowLabel = summaryLevel
    ? REPORT_DETAIL_LEVEL_DEFINITIONS[level].label.toLowerCase()
    : `${report.visibleRowCount} activit${report.visibleRowCount === 1 ? "y" : "ies"}`;

  return (
    <details
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="rounded-xl border border-slate-200 bg-white print:hidden dark:border-slate-800 dark:bg-slate-900">
      <summary className="flex cursor-pointer flex-wrap items-center gap-2 p-4 text-sm font-semibold">
        <SlidersHorizontal className="h-4 w-4 text-slate-500" />
        Report options
        <span className="text-xs font-normal text-slate-500">
          {REPORT_DETAIL_LEVEL_DEFINITIONS[level].label}
          {effectiveMonthly ? " · month by month" : " · period totals only"}
          {options.isFiltered ? ` · filtered (${selectedRowLabel})` : ""}
        </span>
        {changed ? (
          <span className="ml-auto rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
            Unapplied changes
          </span>
        ) : null}
      </summary>

      <div className="space-y-6 border-t border-slate-200 p-4 dark:border-slate-800">
        {/* ------------------------------------------------------------------
            Detail level
            ------------------------------------------------------------------ */}
        <section className="space-y-2">
          <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
            <LayoutList className="h-3.5 w-3.5" />
            Detail level
          </h3>

          <div className="grid gap-2 sm:grid-cols-3">
            {REPORT_DETAIL_LEVELS.map((value) => {
              const definition = REPORT_DETAIL_LEVEL_DEFINITIONS[value];
              const isSelected = level === value;

              return (
                <label
                  key={value}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-sm transition-colors ${
                    isSelected
                      ? "border-sky-300 bg-sky-50/60 dark:border-sky-900 dark:bg-sky-950/20"
                      : "border-slate-200 dark:border-slate-800"
                  }`}>
                  <input
                    type="radio"
                    name="level"
                    value={value}
                    checked={isSelected}
                    onChange={() => setLevel(value)}
                    className="mt-0.5 h-4 w-4 border-slate-300 text-sky-600 focus:ring-sky-500"
                  />
                  <span className="min-w-0">
                    <span className="block font-medium">{definition.label}</span>
                    <span className="mt-0.5 block text-xs text-slate-500">
                      {definition.description}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </section>

        {/* ------------------------------------------------------------------
            Table contents
            ------------------------------------------------------------------ */}
        <section className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Table contents
          </h3>

          {/*
            An unchecked checkbox submits nothing at all, which cannot be told
            apart from "the user never saw this control". Each toggle therefore
            carries a hidden value immediately before it, so that unchecked
            submits an explicit off.
          */}
          <label
            className={`flex items-start gap-2.5 text-sm ${
              summaryLevel ? "cursor-not-allowed opacity-60" : "cursor-pointer"
            }`}>
            <input
              type="hidden"
              name="monthly"
              value={effectiveMonthly ? "1" : "0"}
            />
            <input
              type="checkbox"
              checked={effectiveMonthly}
              disabled={summaryLevel}
              onChange={() => setMonthlyChoice((current) => !current)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
            />
            <span>
              <span className="block font-medium">
                Show a Plan/Actual column pair for every selected month
              </span>
              <span className="mt-0.5 block text-xs text-slate-500">
                {summaryLevel
                  ? "Not available at summary levels: a month column would have to add figures stated in different units of measure."
                  : "Off shows period totals only. An unplanned month prints as a dash rather than as a zero plan."}
              </span>
            </span>
          </label>

          <label className="flex cursor-pointer items-start gap-2.5 text-sm">
            <input
              type="hidden"
              name="sections"
              value={showSections ? "1" : "0"}
            />
            <input
              type="checkbox"
              checked={showSections}
              onChange={() => setShowSections((current) => !current)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
            />
            <span>
              <span className="block font-medium">
                Show perspective and objective header rows
              </span>
              <span className="mt-0.5 block text-xs text-slate-500">
                Turn these off for a flat table. Every row still names its own
                perspective and objective, so an export stays self-describing.
              </span>
            </span>
          </label>
        </section>

        {/* ------------------------------------------------------------------
            Row filters
            ------------------------------------------------------------------ */}
        <section className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Rows to include
          </h3>

          <label className="flex cursor-pointer items-start gap-2.5 text-sm">
            <input
              type="hidden"
              name="hideUnplanned"
              value={hideUnplanned ? "1" : "0"}
            />
            <input
              type="checkbox"
              checked={hideUnplanned}
              onChange={() => setHideUnplanned((current) => !current)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
            />
            <span>
              <span className="block font-medium">
                Hide rows with no plan for this period
              </span>
              <span className="mt-0.5 block text-xs text-slate-500">
                The same set the engine labels &ldquo;No plan&rdquo;; they take
                no part in scoring, so hiding them leaves the score unchanged.
              </span>
            </span>
          </label>

          <div className="space-y-1.5">
            <span className="block text-sm font-medium">Status</span>
            <p className="text-xs text-slate-500">
              Selecting none shows every status. Filtering never changes the
              consolidated score — that is a fact about the whole scorecard.
            </p>

            {/*
              A multi-select has no native form field, so the selection is
              submitted as one canonical comma-separated value rather than as a
              set of same-named checkboxes, which could not express "none".
            */}
            <input
              type="hidden"
              name="status"
              value={allStatusesSelected ? "" : statuses.join(",")}
            />

            <div className="flex flex-wrap gap-2">
              {REPORT_STATUSES.map((status) => {
                const isSelected = statuses.includes(status);

                return (
                  <label
                    key={status}
                    className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm transition-colors ${
                      isSelected
                        ? STATUS_SWATCHES[status]
                        : "border-slate-200 text-slate-500 dark:border-slate-800"
                    }`}>
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleStatus(status)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                    />
                    {STATUS_LABELS[status]}
                  </label>
                );
              })}
            </div>

            {statuses.length === 0 ? (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                No status is selected, so the report shows every status rather
                than nothing.
              </p>
            ) : null}
          </div>
        </section>

        {/* ------------------------------------------------------------------
            Perspective / objective selection
            ------------------------------------------------------------------ */}
        {filterTree.perspectives.length > 0 ? (
          <section className="space-y-3">
            <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Eye className="h-3.5 w-3.5" />
              Perspectives and objectives to report
            </h3>

            <p className="text-xs text-slate-500">
              Leave everything selected to report the whole scorecard. A
              perspective follows its objectives, so the two can never disagree.
            </p>

            {/* An entirely selected tree means "no filter", so it sends none. */}
            <input
              type="hidden"
              name="perspectives"
              value={submittedPerspectives.join(",")}
            />
            <input
              type="hidden"
              name="objectives"
              value={submittedObjectives.join(",")}
            />

            <div className="space-y-2">
              {filterTree.perspectives.map((perspective) => (
                <div
                  key={perspective.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800">
                  <label className="flex cursor-pointer items-start gap-2.5 p-3 text-sm">
                    <input
                      type="checkbox"
                      checked={perspectiveIsSelected(perspective.id)}
                      onChange={() => togglePerspective(perspective.id)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                    />
                    <span className="min-w-0">
                      <span className="block font-medium">
                        {perspective.name}
                        <span className="ml-1.5 text-xs font-normal text-slate-400">
                          {perspective.weight}%
                        </span>
                      </span>
                      <span className="mt-0.5 block text-xs text-slate-500">
                        {multiDepartment
                          ? `${perspective.departmentName} · `
                          : ""}
                        {perspective.objectiveCount} objective
                        {perspective.objectiveCount === 1 ? "" : "s"} ·{" "}
                        {perspective.activityCount} activit
                        {perspective.activityCount === 1 ? "y" : "ies"}
                      </span>
                    </span>
                  </label>

                  {perspective.objectives.length > 0 ? (
                    <div className="space-y-1 border-t border-slate-100 p-3 pl-9 dark:border-slate-800">
                      {perspective.objectives.map((objective) => (
                        <label
                          key={objective.id}
                          className="flex cursor-pointer items-center gap-2.5 text-sm">
                          <input
                            type="checkbox"
                            checked={objectiveIdSet.has(objective.id)}
                            onChange={() => toggleObjective(objective.id)}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                          />
                          <span className="min-w-0">
                            {objective.name}
                            <span className="ml-1.5 text-xs text-slate-400">
                              {objective.weight}% · {objective.activityCount}{" "}
                              activit
                              {objective.activityCount === 1 ? "y" : "ies"}
                            </span>
                          </span>
                        </label>
                      ))}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {/* ------------------------------------------------------------------
            Columns
            ------------------------------------------------------------------ */}
        <ReportColumnPicker
          applied={report.columns}
          initial={report.columns}
          multiDepartment={multiDepartment}
          unavailable={report.unavailableColumns}
        />

        <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 pt-3 dark:border-slate-800">
          <p className="text-xs text-slate-500">
            Options are applied with <strong>Apply filters</strong> above, and
            the same report drives the table, the print view, the CSV and the
            PDF.
          </p>
          <a
            href={resetHref}
            className="text-xs font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-400">
            Reset options
          </a>
        </div>
      </div>
    </details>
  );
}
