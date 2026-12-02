"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { Download, FileSpreadsheet, ShieldAlert, Upload } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  IMPORT_KINDS,
  IMPORT_KIND_LABELS,
  IMPORT_KIND_SUMMARIES,
  type ImportKind,
  type ImportOptionsDto,
  type ImportOutcome,
  type ImportPreview,
} from "@/lib/excel/types";

type ExcelImportWorkspaceProps = {
  options: ImportOptionsDto;
};

type Status =
  | { state: "idle" }
  | { state: "working"; label: string }
  | { state: "preview"; preview: ImportPreview }
  | { state: "done"; outcome: ImportOutcome }
  | { state: "error"; message: string };

const ISSUES_SHOWN_BY_DEFAULT = 25;

function fieldClasses(): string {
  return "h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";
}

function SummaryTile({
  label,
  value,
  hint,
}: {
  label: string;
  value: string | number;
  hint?: string;
}) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/60">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
        {label}
      </p>
      <p className="mt-1 text-2xl font-semibold text-slate-900 dark:text-slate-50">
        {value}
      </p>
      {hint ? <p className="mt-1 text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
}

export function ExcelImportWorkspace({
  options,
}: ExcelImportWorkspaceProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [kind, setKind] = useState<ImportKind>("structure");
  const [departmentId, setDepartmentId] = useState(
    options.departments[0]?.id ?? "",
  );
  const [fiscalYear, setFiscalYear] = useState(
    String(options.currentFiscalYear),
  );
  const [scorecardId, setScorecardId] = useState(
    options.scorecards[0]?.id ?? "",
  );
  const [validateAfterImport, setValidateAfterImport] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [overwriteConfirmed, setOverwriteConfirmed] = useState(false);
  const [showAllIssues, setShowAllIssues] = useState(false);
  const [status, setStatus] = useState<Status>({ state: "idle" });

  const isStructure = kind === "structure";

  const selectedScorecard = useMemo(
    () => options.scorecards.find((scorecard) => scorecard.id === scorecardId),
    [options.scorecards, scorecardId],
  );

  // Changing the target invalidates any preview: it was produced for a
  // different scorecard, so it must not be committed against this one.
  const resetPreview = useCallback(() => {
    setStatus({ state: "idle" });
    setOverwriteConfirmed(false);
    setShowAllIssues(false);
    setFile(null);

    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }, []);

  const targetReady = isStructure
    ? Boolean(departmentId && fiscalYear)
    : Boolean(scorecardId);

  const templateUrl = useMemo(() => {
    if (!targetReady) {
      return null;
    }

    const params = new URLSearchParams({ kind });

    if (isStructure) {
      params.set("departmentId", departmentId);
      params.set("fiscalYear", fiscalYear);
    } else {
      params.set("scorecardId", scorecardId);
    }

    return `/api/admin/excel/template?${params.toString()}`;
  }, [kind, departmentId, fiscalYear, scorecardId, isStructure, targetReady]);

  const buildFormData = useCallback(
    (mode: "preview" | "commit") => {
      const formData = new FormData();

      formData.set("kind", kind);
      formData.set("departmentId", departmentId);
      formData.set("fiscalYear", fiscalYear);
      formData.set("scorecardId", scorecardId);
      formData.set("overwrite", String(mode === "commit" && overwriteConfirmed));
      formData.set("validateAfterImport", String(isStructure && validateAfterImport));

      if (file) {
        formData.set("file", file);
      }

      return formData;
    },
    [
      kind,
      departmentId,
      fiscalYear,
      scorecardId,
      overwriteConfirmed,
      validateAfterImport,
      isStructure,
      file,
    ],
  );

  const send = useCallback(
    async (mode: "preview" | "commit") => {
      if (!file) {
        setStatus({ state: "error", message: "Choose an .xlsx workbook first." });
        return;
      }

      setStatus({
        state: "working",
        label: mode === "preview" ? "Checking the workbook…" : "Importing…",
      });

      try {
        const response = await fetch(`/api/admin/excel/import?mode=${mode}`, {
          method: "POST",
          body: buildFormData(mode),
        });

        const payload = (await response.json()) as
          | { ok: true; preview: ImportPreview }
          | { ok: true; outcome: ImportOutcome }
          | { ok: false; message: string };

        if (!response.ok || !payload.ok) {
          setStatus({
            state: "error",
            message:
              "message" in payload
                ? payload.message
                : "The import request failed.",
          });

          return;
        }

        setOverwriteConfirmed(false);
        setShowAllIssues(false);

        setStatus(
          mode === "preview"
            ? { state: "preview", preview: (payload as { preview: ImportPreview }).preview }
            : { state: "done", outcome: (payload as { outcome: ImportOutcome }).outcome },
        );
      } catch {
        setStatus({
          state: "error",
          message:
            "The server could not be reached. Check your connection and try again — nothing was imported.",
        });
      }
    },
    [buildFormData, file],
  );

  if (!options.canImport) {
    return (
      <Card>
        <CardContent className="flex items-start gap-3 p-5">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Excel templates and imports are not available to your account
            </p>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {options.restriction}
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {options.restriction ? (
        <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-800 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-200">
          {options.restriction}
        </div>
      ) : null}

      {/* Step 1 — what is being imported */}
      <Card>
        <CardHeader>
          <CardTitle>1 · Choose what you are importing</CardTitle>
        </CardHeader>
        <CardContent>
          <fieldset>
            <legend className="sr-only">Import type</legend>
            <div className="grid gap-3 md:grid-cols-3">
              {IMPORT_KINDS.map((option) => {
                const selected = kind === option;

                return (
                  <label
                    key={option}
                    className={`flex cursor-pointer flex-col gap-1 rounded-lg border p-4 text-sm transition ${
                      selected
                        ? "border-sky-400 bg-sky-50 dark:border-sky-700 dark:bg-sky-950/40"
                        : "border-slate-200 hover:border-slate-300 dark:border-slate-800"
                    }`}>
                    <span className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="importKind"
                        value={option}
                        checked={selected}
                        onChange={() => {
                          resetPreview();
                          setKind(option);
                        }}
                        className="h-4 w-4"
                      />
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {IMPORT_KIND_LABELS[option]}
                      </span>
                    </span>
                    <span className="text-xs leading-5 text-slate-600 dark:text-slate-400">
                      {IMPORT_KIND_SUMMARIES[option]}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        </CardContent>
      </Card>

      {/* Step 2 — target and template */}
      <Card>
        <CardHeader>
          <CardTitle>2 · Choose the target and download the template</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {isStructure ? (
            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="import-department"
                  className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  Department
                </label>
                <select
                  id="import-department"
                  value={departmentId}
                  onChange={(event) => {
                    resetPreview();
                    setDepartmentId(event.target.value);
                  }}
                  className={fieldClasses()}>
                  {options.departments.length === 0 ? (
                    <option value="">No department available</option>
                  ) : null}
                  {options.departments.map((department) => (
                    <option key={department.id} value={department.id}>
                      {department.name}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-slate-500">
                  The scorecard belongs to this department and this fiscal year.
                </p>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="import-year"
                  className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  Fiscal year (July – June)
                </label>
                <select
                  id="import-year"
                  value={fiscalYear}
                  onChange={(event) => {
                    resetPreview();
                    setFiscalYear(event.target.value);
                  }}
                  className={fieldClasses()}>
                  {options.fiscalYears.map((year) => (
                    <option key={year} value={String(year)}>
                      FY{year}/{year + 1}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-slate-500">
                  Importing for a year that already has a draft replaces that
                  draft&apos;s structure entirely.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              <label
                htmlFor="import-scorecard"
                className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Scorecard
              </label>
              {options.scorecards.length === 0 ? (
                <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                  There is no scorecard for your department yet. Import a
                  scorecard structure first, or ask an administrator to create
                  one.
                </p>
              ) : (
                <select
                  id="import-scorecard"
                  value={scorecardId}
                  onChange={(event) => {
                    resetPreview();
                    setScorecardId(event.target.value);
                  }}
                  className={fieldClasses()}>
                  {options.scorecards.map((scorecard) => (
                    <option key={scorecard.id} value={scorecard.id}>
                      {scorecard.label}
                    </option>
                  ))}
                </select>
              )}

              {selectedScorecard ? (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Badge variant="outline">
                    {selectedScorecard.validated
                      ? "Structure validated"
                      : "Draft structure"}
                  </Badge>
                  {selectedScorecard.hasMonthlyData ? (
                    <Badge variant="outline">
                      Monthly data recorded
                    </Badge>
                  ) : null}
                  <span className="text-xs text-slate-500">
                    Rows in the workbook are matched on Activity ID, and only
                    activities of this scorecard are accepted.
                  </span>
                </div>
              ) : null}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            {templateUrl ? (
              <Button
                render={<a href={templateUrl} download />}
                nativeButton={false}
                variant="outline">
                <Download className="mr-2 h-4 w-4" />
                Download {IMPORT_KIND_LABELS[kind].toLowerCase()} template
              </Button>
            ) : (
              <Button variant="outline" disabled>
                <Download className="mr-2 h-4 w-4" />
                Download template
              </Button>
            )}

            {isStructure ? (
              <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={validateAfterImport}
                  onChange={(event) =>
                    setValidateAfterImport(event.target.checked)
                  }
                  className="h-4 w-4"
                />
                Validate the scorecard straight after importing
              </label>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {/* Step 3 — upload */}
      <Card>
        <CardHeader>
          <CardTitle>3 · Upload the filled-in workbook</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="import-file"
              className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Excel workbook (.xlsx, up to 5 MB)
            </label>
            <input
              ref={fileInputRef}
              id="import-file"
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(event) => {
                setFile(event.target.files?.[0] ?? null);
                setStatus({ state: "idle" });
                setOverwriteConfirmed(false);
              }}
              className="block w-full cursor-pointer rounded-md border border-slate-200 text-sm text-slate-700 file:mr-3 file:cursor-pointer file:rounded-l-md file:border-0 file:bg-slate-100 file:px-4 file:py-2 file:text-sm file:font-medium dark:border-slate-700 dark:text-slate-300 dark:file:bg-slate-800"
            />
            <p className="text-xs text-slate-500">
              Nothing is written until you review the check and confirm the
              import. Formulas, macros and links in the file are never
              executed — a cell containing a formula is reported as an error.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              onClick={() => void send("preview")}
              disabled={!file || !targetReady || status.state === "working"}>
              <FileSpreadsheet className="mr-2 h-4 w-4" />
              Check the workbook
            </Button>
            {status.state === "working" ? (
              <span className="text-sm text-slate-500">{status.label}</span>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <div aria-live="polite" className="space-y-6">
        {status.state === "error" ? (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
            {status.message}
          </div>
        ) : null}

        {status.state === "preview" ? (
          <PreviewPanel
            preview={status.preview}
            overwriteConfirmed={overwriteConfirmed}
            onOverwriteChange={setOverwriteConfirmed}
            showAllIssues={showAllIssues}
            onShowAllIssues={() => setShowAllIssues(true)}
            busy={false}
            onCommit={() => void send("commit")}
            onDiscard={() => {
              setStatus({ state: "idle" });
              setOverwriteConfirmed(false);
            }}
          />
        ) : null}

        {status.state === "done" ? (
          <Card className="border-emerald-300 dark:border-emerald-800">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Upload className="h-4 w-4 text-emerald-600" />
                Import complete
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-slate-700 dark:text-slate-300">
                {status.outcome.message}
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                <SummaryTile label="Created" value={status.outcome.created} />
                <SummaryTile label="Updated" value={status.outcome.updated} />
                <SummaryTile
                  label="Already matching"
                  value={status.outcome.unchanged}
                />
                {status.outcome.skipped > 0 ? (
                  <SummaryTile
                    label="Skipped (already recorded)"
                    value={status.outcome.skipped}
                  />
                ) : null}
              </div>
              <p className="text-xs text-slate-500">
                {status.outcome.target.departmentName} ·{" "}
                {status.outcome.target.fiscalYear
                  ? `FY${status.outcome.target.fiscalYear}/${status.outcome.target.fiscalYear + 1}`
                  : ""}
              </p>
              <Button
                type="button"
                variant="outline"
                onClick={() => setStatus({ state: "idle" })}>
                Start another import
              </Button>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}

type PreviewPanelProps = {
  preview: ImportPreview;
  overwriteConfirmed: boolean;
  onOverwriteChange: (value: boolean) => void;
  showAllIssues: boolean;
  onShowAllIssues: () => void;
  busy: boolean;
  onCommit: () => void;
  onDiscard: () => void;
};

function PreviewPanel({
  preview,
  overwriteConfirmed,
  onOverwriteChange,
  showAllIssues,
  onShowAllIssues,
  busy,
  onCommit,
  onDiscard,
}: PreviewPanelProps) {
  const issues = showAllIssues
    ? preview.issues
    : preview.issues.slice(0, ISSUES_SHOWN_BY_DEFAULT);

  const confirmLabel =
    preview.kind === "structure"
      ? "I understand this replaces the entire existing structure of this scorecard."
      : preview.kind === "actuals"
        ? "I understand recorded actuals are left untouched: the import only fills months that have no value yet."
        : "I understand this replaces planned values that are already stored.";

  const blocked = !preview.canCommit;

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {blocked ? "Check result — the workbook cannot be imported yet" : "Check result"}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
          <Badge variant="outline">{preview.target.departmentName}</Badge>
          <Badge variant="outline">
            FY{preview.target.fiscalYear}/{preview.target.fiscalYear + 1}
          </Badge>
          <Badge variant="outline">
            {preview.target.mode === "create"
              ? "Creates a new scorecard"
              : preview.target.mode === "replace"
                ? "Replaces the existing structure"
                : "Updates stored values"}
          </Badge>
        </div>

        <div className="grid gap-3 sm:grid-cols-4">
          <SummaryTile label="New records" value={preview.created} />
          <SummaryTile label="Changed" value={preview.updated} />
          <SummaryTile label="Already matching" value={preview.unchanged} />
          {preview.kind === "actuals" ? (
            <SummaryTile
              label="Skipped"
              value={preview.skipped}
              hint="Recorded actuals are never overwritten"
            />
          ) : null}
          <SummaryTile
            label="Problems"
            value={preview.issues.length}
            hint={preview.issues.length > 0 ? "Must be fixed first" : "None found"}
          />
        </div>

        {preview.notes.length > 0 ? (
          <ul className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300">
            {preview.notes.map((note) => (
              <li key={note} className="flex gap-2">
                <span aria-hidden="true" className="text-slate-400">
                  •
                </span>
                <span>{note}</span>
              </li>
            ))}
          </ul>
        ) : null}

        {preview.conflicts.length > 0 ? (
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-amber-800 dark:text-amber-200">
              {preview.conflicts.length} value
              {preview.conflicts.length === 1 ? "" : "s"} would be overwritten
            </h3>
            <div className="max-h-64 overflow-y-auto rounded-lg border border-amber-200 dark:border-amber-900">
              <table className="w-full text-left text-sm">
                <thead className="bg-amber-50 text-xs uppercase text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  <tr>
                    <th scope="col" className="px-3 py-2">
                      Sheet
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Row
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Change
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {preview.conflicts.slice(0, 50).map((conflict) => (
                    <tr
                      key={`${conflict.sheet}-${conflict.row}-${conflict.description}`}
                      className="border-t border-amber-100 dark:border-amber-900/60">
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-400">
                        {conflict.sheet}
                      </td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-400">
                        {conflict.row}
                      </td>
                      <td className="px-3 py-2 text-slate-800 dark:text-slate-200">
                        {conflict.description}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {preview.conflicts.length > 50 ? (
              <p className="text-xs text-slate-500">
                Showing the first 50 of {preview.conflicts.length} changes.
              </p>
            ) : null}
          </div>
        ) : null}

        {preview.issues.length > 0 ? (
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-red-700 dark:text-red-300">
              Problems found ({preview.issues.length})
            </h3>
            <div className="overflow-x-auto rounded-lg border border-red-200 dark:border-red-900">
              <table className="w-full min-w-160 text-left text-sm">
                <thead className="bg-red-50 text-xs uppercase text-red-800 dark:bg-red-950/40 dark:text-red-200">
                  <tr>
                    <th scope="col" className="px-3 py-2">
                      Sheet
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Row
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Column
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Value
                    </th>
                    <th scope="col" className="px-3 py-2">
                      What to do
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {issues.map((issue, index) => (
                    <tr
                      key={`${issue.sheet}-${issue.row}-${issue.field}-${index}`}
                      className="border-t border-red-100 dark:border-red-900/60">
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-400">
                        {issue.sheet}
                      </td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-400">
                        {issue.row ?? "—"}
                      </td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-400">
                        {issue.field ?? "—"}
                      </td>
                      <td className="max-w-40 truncate px-3 py-2 text-slate-600 dark:text-slate-400">
                        {issue.value ?? "—"}
                      </td>
                      <td className="px-3 py-2 text-slate-800 dark:text-slate-200">
                        {issue.reason}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!showAllIssues && preview.issues.length > ISSUES_SHOWN_BY_DEFAULT ? (
              <Button type="button" variant="outline" onClick={onShowAllIssues}>
                Show all {preview.issues.length} problems
              </Button>
            ) : null}
          </div>
        ) : null}

        {preview.requiresOverwrite && preview.canCommit ? (
          <label className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
            <input
              type="checkbox"
              checked={overwriteConfirmed}
              onChange={(event) => onOverwriteChange(event.target.checked)}
              className="mt-0.5 h-4 w-4"
            />
            <span>{confirmLabel}</span>
          </label>
        ) : null}

        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            onClick={onCommit}
            disabled={
              blocked ||
              busy ||
              (preview.requiresOverwrite && !overwriteConfirmed)
            }>
            <Upload className="mr-2 h-4 w-4" />
            {preview.kind === "structure" ? "Import structure" : "Import values"}
          </Button>
          <Button type="button" variant="outline" onClick={onDiscard}>
            Discard
          </Button>
          {preview.requiresOverwrite && !overwriteConfirmed && preview.canCommit ? (
            <span className="text-xs text-amber-700 dark:text-amber-300">
              Confirm the change above to enable the import.
            </span>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
