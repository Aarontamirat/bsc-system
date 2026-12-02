"use client";

import { useState } from "react";
import { Columns3, Info } from "lucide-react";

import {
  REPORT_COLUMNS,
  REPORT_COLUMN_KEYS,
  type ReportColumnKey,
} from "@/lib/report-columns";

type Props = {
  /** Columns currently applied to the report. */
  applied: ReportColumnKey[];
  /** Column selection currently in the URL, used as the starting point. */
  initial: ReportColumnKey[];
  multiDepartment: boolean;
  /**
   * Columns the chosen detail level cannot state — they are shown as
   * unavailable rather than hidden, so the reason is visible instead of
   * mysterious.
   */
  unavailable: ReportColumnKey[];
};

/**
 * Column picker for consolidated reports.
 *
 * The selection is submitted as part of the report form, so the server renders
 * the table with exactly these columns and hands the same list to the CSV and
 * PDF exporters. Required identity columns are shown as locked rather than
 * hidden, so the rule is visible instead of surprising.
 *
 * The month-by-month toggle deliberately lives in the options panel rather than
 * here: two controls submitting the same `monthly` field would put two values
 * in one query string.
 */
export function ReportColumnPicker({
  applied,
  initial,
  multiDepartment,
  unavailable,
}: Props) {
  const available = REPORT_COLUMN_KEYS.filter(
    (key) => key !== "department" || multiDepartment,
  );

  const [selected, setSelected] = useState<ReportColumnKey[]>(() =>
    REPORT_COLUMN_KEYS.filter(
      (key) =>
        available.includes(key) &&
        (initial.includes(key) || REPORT_COLUMNS[key].required),
    ),
  );

  function toggle(key: ReportColumnKey) {
    if (REPORT_COLUMNS[key].required) {
      return;
    }

    setSelected((current) =>
      current.includes(key)
        ? current.filter((entry) => entry !== key)
        : [...current, key],
    );
  }

  // The applied report already had unavailable columns stripped server-side, so
  // they are excluded from both sides of this comparison.
  const comparableApplied = applied.filter(
    (key) => !unavailable.includes(key),
  );

  const changed =
    selected.length !== comparableApplied.length ||
    selected.some((key) => !comparableApplied.includes(key));

  return (
    <details className="rounded-xl border border-slate-200 dark:border-slate-800">
      <summary className="flex flex-wrap cursor-pointer items-center gap-2 p-3 text-sm font-semibold">
        <Columns3 className="h-4 w-4 text-slate-500" />
        Columns
        <span className="text-xs font-normal text-slate-500">
          {applied.length} shown
        </span>
        {changed ? (
          <span className="ml-auto rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
            Unapplied changes
          </span>
        ) : null}
      </summary>

      <div className="space-y-4 border-t border-slate-200 p-3 dark:border-slate-800">
        <p className="flex items-start gap-2 text-xs text-slate-500">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          The same column selection drives the table on this page, the CSV
          export and the PDF export, so an exported file always matches what
          you reviewed on screen.
        </p>

        {/*
          The checkbox list is presentation only. The submitted value is a
          single canonical column list, so the URL stays readable and "no
          optional columns" is expressible instead of being indistinguishable
          from "no selection was made".
        */}
        <input type="hidden" name="columns" value={selected.join(",")} />

        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {available.map((key) => {
            const definition = REPORT_COLUMNS[key];
            const isUnavailable = unavailable.includes(key);
            const isSelected = selected.includes(key) && !isUnavailable;
            const isLocked = definition.required;

            return (
              <label
                key={key}
                title={
                  isUnavailable
                    ? "Not available at this detail level."
                    : definition.description
                }
                className={`flex items-start gap-2.5 rounded-lg border p-3 text-sm transition-colors ${
                  isSelected
                    ? "border-sky-300 bg-sky-50/60 dark:border-sky-900 dark:bg-sky-950/20"
                    : "border-slate-200 dark:border-slate-800"
                } ${
                  isLocked || isUnavailable
                    ? "cursor-not-allowed opacity-70"
                    : "cursor-pointer"
                }`}>
                <input
                  type="checkbox"
                  checked={isSelected}
                  disabled={isLocked || isUnavailable}
                  onChange={() => toggle(key)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                />
                <span className="min-w-0">
                  <span className="block font-medium">
                    {definition.label}
                    {isUnavailable ? (
                      <span className="ml-1.5 text-[10px] font-normal uppercase tracking-wide text-amber-600">
                        not at this level
                      </span>
                    ) : isLocked ? (
                      <span className="ml-1.5 text-[10px] font-normal uppercase tracking-wide text-slate-400">
                        always shown
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-0.5 block text-xs text-slate-500">
                    {isUnavailable
                      ? "Stated in each activity's own unit of measure, so it cannot be carried up to a summary row."
                      : definition.description}
                  </span>
                </span>
              </label>
            );
          })}
        </div>

        <p className="text-xs text-slate-500">
          Selections are applied with <strong>Apply filters</strong> above.
        </p>
      </div>
    </details>
  );
}
