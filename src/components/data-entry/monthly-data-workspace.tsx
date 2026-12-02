"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  CheckCircle2,
  CircleAlert,
  Edit3,
  Eye,
  Loader2,
  Lock,
  RefreshCcw,
  Save,
  Send,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type {
  MonthlyActivityDto,
  MonthlyValueInput,
  MonthlyWorkspaceDto,
} from "@/lib/monthly-data-types";
import {
  initializeMonthlyPlansAction,
  saveMonthlyActualsAction,
  saveMonthlyPlansAction,
} from "@/app/actions/monthly-data";
import { submitPlansReviewAction } from "@/app/actions/review";
import { REVIEW_STATUS_DEFINITIONS } from "@/lib/review";
import { type FiscalMonthIndex } from "@/lib/bsc-calculations";
import { activityValuesKey, evaluateMonthlyPreview } from "@/lib/monthly-preview";
import { bscValueError } from "@/lib/bsc-input";
import { TARGET_METRIC_DEFINITIONS } from "@/lib/target-metric";
import { UNIT_LABELS, formatUnitValue } from "@/lib/units";

type Props = {
  initialData: MonthlyWorkspaceDto;
};

/** A saved actual, or `null` when the field has never been entered. */
type ActualCell = string | null;

type PlanCell = string;

function buildPlanState(data: MonthlyWorkspaceDto) {
  const values = new Map<string, PlanCell[]>();

  for (const perspective of data.perspectives) {
    for (const objective of perspective.objectives) {
      for (const activity of objective.activities) {
        values.set(activityValuesKey(activity.id, "plans"), [
          ...activity.plansExact,
        ]);
      }
    }
  }

  return values;
}

/**
 * An actual cell is `null` until a value has actually been saved. "Not yet
 * entered" and "saved as zero" are deliberately different states: the second
 * one locks the field.
 */
function buildActualState(data: MonthlyWorkspaceDto) {
  const values = new Map<string, ActualCell[]>();

  for (const perspective of data.perspectives) {
    for (const objective of perspective.objectives) {
      for (const activity of objective.activities) {
        values.set(
          activityValuesKey(activity.id, "actuals"),
          activity.actualsExact.map((value, monthIndex) =>
            activity.actualEntered[monthIndex] ? value : null,
          ),
        );
      }
    }
  }

  return values;
}

function flattenActivities(data: MonthlyWorkspaceDto): MonthlyActivityDto[] {
  return data.perspectives.flatMap((perspective) =>
    perspective.objectives.flatMap((objective) => objective.activities),
  );
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat("en", {
    maximumFractionDigits: 2,
  }).format(value);
}

function formatPercent(value: number | null): string {
  if (value === null) {
    return "No plan";
  }

  return `${formatNumber(value)}%`;
}

function statusClasses(status: MonthlyActivityDto["status"]): string {
  switch (status) {
    case "GREEN":
      return "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-400";
    case "YELLOW":
      return "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-400";
    case "NO_PLAN":
      return "border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-800 dark:bg-slate-800 dark:text-slate-400";
    default:
      return "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-400";
  }
}

export function MonthlyDataWorkspace({ initialData }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [previewMonth, setPreviewMonth] = useState("ALL");
  const [planValues, setPlanValues] = useState(() =>
    buildPlanState(initialData),
  );
  const [actualValues, setActualValues] = useState(() =>
    buildActualState(initialData),
  );

  const activities = useMemo(
    () => flattenActivities(initialData),
    [initialData],
  );

  const initialPlans = useMemo(() => buildPlanState(initialData), [initialData]);
  const initialActuals = useMemo(
    () => buildActualState(initialData),
    [initialData],
  );

  /** Only months whose plan value actually changed are submitted. */
  const changedPlanEntries = useMemo(() => {
    const entries: MonthlyValueInput[] = [];

    for (const activity of activities) {
      const key = activityValuesKey(activity.id, "plans");
      const current = planValues.get(key) ?? activity.plansExact;
      const initial = initialPlans.get(key) ?? activity.plansExact;

      current.forEach((value, monthIndex) => {
        if (value !== (initial[monthIndex] ?? "0")) {
          entries.push({ activityId: activity.id, monthIndex, value });
        }
      });
    }

    return entries;
  }, [activities, planValues, initialPlans]);

  /** Only months the user actually filled in are submitted. */
  const newActualEntries = useMemo(() => {
    const entries: MonthlyValueInput[] = [];

    for (const activity of activities) {
      const key = activityValuesKey(activity.id, "actuals");
      const current = actualValues.get(key) ?? [];
      const initial = initialActuals.get(key) ?? [];

      current.forEach((value, monthIndex) => {
        if (value === null) {
          return;
        }

        if (value !== (initial[monthIndex] ?? null)) {
          entries.push({ activityId: activity.id, monthIndex, value });
        }
      });
    }

    return entries;
  }, [activities, actualValues, initialActuals]);

  const preview = useMemo(() => evaluateMonthlyPreview(
    initialData, planValues, actualValues,
    previewMonth === "ALL" ? initialData.months.map(month => month.index) : [Number(previewMonth) as FiscalMonthIndex],
  ), [initialData, planValues, actualValues, previewMonth]);

  function updatePlan(
    activityId: string,
    monthIndex: number,
    rawValue: string,
  ) {
    setPlanValues((current) => {
      const next = new Map(current);
      const key = activityValuesKey(activityId, "plans");
      const values = [...(next.get(key) ?? Array.from({ length: 12 }, () => "0"))];
      values[monthIndex] = rawValue;
      next.set(key, values);
      return next;
    });
  }

  function updateActual(
    activityId: string,
    monthIndex: number,
    rawValue: string,
  ) {
    setActualValues((current) => {
      const next = new Map(current);
      const key = activityValuesKey(activityId, "actuals");
      const values = [
        ...(next.get(key) ?? Array.from({ length: 12 }, () => null)),
      ];

      if (rawValue === "") {
        // Clearing an unsaved cell simply returns it to "not yet entered".
        values[monthIndex] = null;
      } else {
        values[monthIndex] = rawValue;
      }

      next.set(key, values);
      return next;
    });
  }

  function changeScorecard(scorecardId: string | null) {
    if (!scorecardId) {
      return;
    }

    router.push(`/data-entry?scorecardId=${scorecardId}`);
  }

  function initializePlans() {
    const scorecardId = initialData.selectedScorecard?.id;

    if (!scorecardId) {
      return;
    }

    startTransition(async () => {
      const result = await initializeMonthlyPlansAction(scorecardId);

      if (!result.success) {
        toast.error(result.message);
        return;
      }

      toast.success(result.message);
      router.refresh();
    });
  }

  function savePlans() {
    const scorecardId = initialData.selectedScorecard?.id;

    if (!scorecardId || changedPlanEntries.length === 0 || preview.errors.length > 0) {
      return;
    }

    startTransition(async () => {
      const result = await saveMonthlyPlansAction({
        scorecardId,
        values: changedPlanEntries,
      });

      if (!result.success) {
        toast.error(result.message);
        return;
      }

      toast.success(result.message);
      router.refresh();
    });
  }

  function saveActuals() {
    const scorecardId = initialData.selectedScorecard?.id;

    if (!scorecardId || newActualEntries.length === 0 || preview.errors.length > 0) {
      return;
    }

    startTransition(async () => {
      const result = await saveMonthlyActualsAction({
        scorecardId,
        values: newActualEntries,
      });

      if (!result.success) {
        toast.error(result.message);
        return;
      }

      toast.success(result.message);
      router.refresh();
    });
  }

  function submitPlans() {
    const scorecardId = initialData.selectedScorecard?.id;

    if (!scorecardId) {
      return;
    }

    startTransition(async () => {
      const result = await submitPlansReviewAction(scorecardId);

      if (!result.success) {
        toast.error(result.message);
        return;
      }

      toast.success(result.message);
      router.refresh();
    });
  }

  if (initialData.scorecards.length === 0) {
    return (
      <Card className="border-dashed">
        <CardContent className="flex min-h-72 flex-col items-center justify-center p-8 text-center">
          <CircleAlert className="h-10 w-10 text-slate-400" />
          <h2 className="mt-4 text-lg font-semibold">
            No scorecards available
          </h2>
          <p className="mt-2 max-w-md text-sm text-slate-500">
            Create and validate a departmental scorecard before entering monthly
            plans or actual performance.
          </p>
        </CardContent>
      </Card>
    );
  }

  const totalTableColumns = initialData.months.length + 9;
  const canOverrideActuals = initialData.canOverrideActuals;
  const pendingActualCount = newActualEntries.length;

  return (
    <div className="space-y-6">
      {/* Top Header & Department Selection Card */}
      <Card className="shadow-xs border-slate-200 dark:border-slate-800">
        <CardContent className="flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Monthly Data Workspace
            </p>
            <h2 className="mt-1 truncate text-2xl font-bold tracking-tight">
              {initialData.selectedScorecard?.label ?? "Select Scorecard"}
            </h2>
            {initialData.selectedScorecard ? (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Badge
                  variant="outline"
                  className={
                    initialData.selectedScorecard.validated
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                      : "border-amber-200 bg-amber-50 text-amber-700"
                  }>
                  {initialData.selectedScorecard.validated
                    ? "Validated"
                    : "Draft"}
                </Badge>

                {initialData.selectedScorecard.ownership === "DESCENDANT" ? (
                  <Badge variant="outline">Subordinate department</Badge>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            {/* Scorecard Dropdown with Fix */}
            <Select
              value={initialData.selectedScorecard?.id ?? ""}
              onValueChange={changeScorecard}>
              <SelectTrigger className="w-full sm:w-80 font-medium">
                <SelectValue placeholder="Select scorecard">
                  {initialData.selectedScorecard?.label}
                </SelectValue>
              </SelectTrigger>
              <SelectContent className="z-50 shadow-lg rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-1">
                {initialData.scorecards.map((scorecard) => (
                  <SelectItem
                    key={scorecard.id}
                    value={scorecard.id}
                    className="cursor-pointer rounded-sm px-2.5 py-2 text-sm focus:bg-slate-100 dark:focus:bg-slate-800">
                    {scorecard.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {initialData.canEditPlans ? (
              <Button
                type="button"
                variant="outline"
                disabled={pending}
                onClick={initializePlans}
                className="gap-2">
                {pending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCcw className="h-4 w-4 text-slate-500" />
                )}
                Initialize plans
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {initialData.readOnlyReason ? (
        <div className="flex items-start gap-3 rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-800 dark:border-sky-900/50 dark:bg-sky-950/40 dark:text-sky-200">
          <Eye className="mt-0.5 h-4 w-4 shrink-0" />
          <p>{initialData.readOnlyReason}</p>
        </div>
      ) : null}

      {/* Plan review state */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Monthly plan review
            </p>

            <Badge
              variant="outline"
              className={
                REVIEW_STATUS_DEFINITIONS[initialData.planStatus].badgeClassName
              }>
              {REVIEW_STATUS_DEFINITIONS[initialData.planStatus].label}
            </Badge>
          </div>

          {initialData.canSubmitPlans ? (
            <Button
              type="button"
              size="sm"
              onClick={submitPlans}
              disabled={pending || changedPlanEntries.length > 0 || preview.errors.length > 0}
              className="gap-2">
              {pending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              Submit saved plans for review
            </Button>
          ) : null}
        </div>

        <p className="mt-2 text-xs leading-5 text-slate-500">
          {REVIEW_STATUS_DEFINITIONS[initialData.planStatus].description}
        </p>

        {changedPlanEntries.length > 0 && <p className="mt-2 text-xs text-sky-700">The calculations below include your unsaved draft. Save the draft and check the results before submitting it for review.</p>}
        {initialData.selectedScorecard && <a href={`/scorecards/${initialData.selectedScorecard.id}#plan-review`} className="mt-2 inline-block text-xs font-semibold text-sky-700 hover:underline">Open scorecard and review decisions →</a>}
        {initialData.planLockReason ? (
          <p className="mt-1 text-xs leading-5 text-amber-700 dark:text-amber-300">
            {initialData.planLockReason}
          </p>
        ) : null}

        {initialData.planReviewComment ? (
          <p className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
            <span className="font-semibold">Reviewer comment:</span>{" "}
            {initialData.planReviewComment}
          </p>
        ) : null}
      </div>

      {/* KPI Overview Cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="shadow-xs border-slate-200 dark:border-slate-800">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-semibold uppercase text-slate-500">
              Total Activities
            </CardTitle>
            <Activity className="h-4 w-4 text-slate-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{activities.length}</div>
          </CardContent>
        </Card>

        <Card className="shadow-xs border-slate-200 dark:border-slate-800">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-semibold uppercase text-slate-500">
              Plan Editing
            </CardTitle>
            {initialData.canEditPlans ? (
              <Edit3 className="h-4 w-4 text-blue-500" />
            ) : (
              <Eye className="h-4 w-4 text-slate-400" />
            )}
          </CardHeader>
          <CardContent className="flex items-center gap-2">
            <Badge
              variant={initialData.canEditPlans ? "default" : "secondary"}
              className={
                initialData.canEditPlans ? "bg-blue-600 hover:bg-blue-700" : ""
              }>
              {initialData.canEditPlans ? "Draft editing" : "Locked / view only"}
            </Badge>
          </CardContent>
        </Card>

        <Card className="shadow-xs border-slate-200 dark:border-slate-800">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-semibold uppercase text-slate-500">
              Actual Editing
            </CardTitle>
            {initialData.canEditActuals ? (
              <Sparkles className="h-4 w-4 text-emerald-500" />
            ) : (
              <Eye className="h-4 w-4 text-slate-400" />
            )}
          </CardHeader>
          <CardContent className="flex items-center gap-2">
            <Badge
              variant={initialData.canEditActuals ? "default" : "secondary"}
              className={
                initialData.canEditActuals
                  ? "bg-emerald-600 hover:bg-emerald-700"
                  : ""
              }>
              {initialData.canEditActuals
                ? canOverrideActuals
                  ? "System corrections"
                  : "Enter once"
                : "View Only"}
            </Badge>
          </CardContent>
        </Card>
      </div>

      <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs leading-5 text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
        <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <p>
          {canOverrideActuals
            ? "As a company-wide administrator you may correct a value that has already been saved. The last saved value is recorded as an administrative correction."
            : "Each activity's actual for a given month can be entered once. Once saved — including a saved zero — the field locks and cannot be changed. Users and administrators of the owning department maintain draft plans."}
        </p>
      </div>

      {/* Action Buttons */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
        {initialData.canEditPlans ? (
          <Button
            type="button"
            variant={changedPlanEntries.length > 0 ? "default" : "outline"}
            disabled={pending || changedPlanEntries.length === 0 || preview.errors.length > 0}
            onClick={savePlans}
            className="gap-2">
            {pending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            Save draft plans
            {changedPlanEntries.length > 0 ? (
              <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse" />
            ) : null}
          </Button>
        ) : null}

        <Button
          type="button"
          disabled={pending || !initialData.canEditActuals || pendingActualCount === 0 || preview.errors.length > 0}
          onClick={saveActuals}
          className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50">
          {pending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <CheckCircle2 className="h-4 w-4" />
          )}
          Save actuals
          {pendingActualCount > 0 ? (
            <span className="rounded-full bg-white/20 px-1.5 text-[10px] font-bold">
              {pendingActualCount}
            </span>
          ) : null}
        </Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50/60 p-4 dark:border-sky-900 dark:bg-sky-950/20">
        <div><p className="text-sm font-semibold">Calculation preview</p><p className="mt-1 text-xs text-muted-foreground">Achievements and scores update as you enter values. Missing actuals earn no credit; recorded zeroes follow the indicator direction.</p></div>
        <div className="flex items-center gap-4"><label className="text-xs text-muted-foreground">Preview period<select className="mt-1 block h-9 rounded-md border bg-background px-2 text-sm" value={previewMonth} onChange={(event) => setPreviewMonth(event.target.value)}><option value="ALL">Whole fiscal year</option>{initialData.months.map((month) => <option key={month.index} value={month.index}>{month.longName} · YTD for cumulative metrics</option>)}</select></label><div className="text-right"><p className="text-xs text-muted-foreground">Score</p><p className="text-2xl font-bold">{preview.score === null ? "—" : formatNumber(preview.score)}</p></div></div>
      </div>

      {preview.errors.length > 0 && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200">{preview.errors[0]}{preview.errors.length > 1 ? ` (${preview.errors.length - 1} more invalid values)` : ""}</div>}

      {/* Workspace Data Table */}
      <div className="max-h-[75vh] overflow-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
        <table className="w-full border-collapse text-sm min-w-max">
          <thead className="sticky top-0 z-20 bg-slate-100/90 dark:bg-slate-800/90 backdrop-blur-md text-xs uppercase tracking-wider text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
            <tr>
              <th className="sticky top-0 left-0 z-30 w-72 bg-slate-100 dark:bg-slate-800 px-3 py-3 text-left border-r border-slate-200 dark:border-slate-700 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)]">
                Activity
              </th>
              <th className="px-3 py-3 text-left border-r border-slate-200 dark:border-slate-700">
                Unit
              </th>
              <th className="px-3 py-3 text-right border-r border-slate-200 dark:border-slate-700">
                Weight
              </th>
              <th className="px-2 py-3 text-center border-r border-slate-200 dark:border-slate-700">
                Type
              </th>
              {initialData.months.map((month) => (
                <th
                  key={month.index}
                  className="px-2 py-3 text-right border-r border-slate-200 dark:border-slate-700 min-w-24">
                  {month.shortName}
                </th>
              ))}
              <th className="px-3 py-3 text-right border-r border-slate-200 dark:border-slate-700 min-w-28">
                Period plan
              </th>
              <th className="px-3 py-3 text-right border-r border-slate-200 dark:border-slate-700 min-w-28">
                Period actual
              </th>
              <th className="px-3 py-3 text-right border-r border-slate-200 dark:border-slate-700">
                Achievement
              </th>
              <th className="px-3 py-3 text-right border-r border-slate-200 dark:border-slate-700">
                Score
              </th>
              <th className="px-3 py-3 text-left">Status</th>
            </tr>
          </thead>
          <tbody>
            {initialData.perspectives.flatMap((perspective) => [
              <tr
                key={perspective.id}
                className="border-t border-slate-200 dark:border-slate-800 bg-slate-200/60 dark:bg-slate-800/60 font-semibold text-slate-800 dark:text-slate-200">
                <td colSpan={totalTableColumns} className="px-3 py-2.5">
                  {perspective.name} ({formatNumber(perspective.weight)}%)
                </td>
              </tr>,
              ...perspective.objectives.flatMap((objective) => [
                <tr
                  key={objective.id}
                  className="border-t border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-800/30 text-slate-700 dark:text-slate-300 font-medium">
                  <td colSpan={totalTableColumns} className="px-3 py-2 pl-6">
                    {objective.name} ({formatNumber(objective.weight)}%)
                  </td>
                </tr>,
                ...objective.activities.flatMap((storedActivity) => {
                  const activity = preview.byId.get(storedActivity.id) ?? storedActivity;
                  const invalid = preview.invalidActivityIds.has(activity.id);
                  const planRow =
                    planValues.get(activityValuesKey(activity.id, "plans")) ??
                    activity.plansExact;
                  const actualRow =
                    actualValues.get(
                      activityValuesKey(activity.id, "actuals"),
                    ) ?? activity.actuals.map(() => null);

                  return [
                    /* Plan Row */
                    <tr
                      key={`${activity.id}:plan`}
                      className="border-t border-slate-200 dark:border-slate-800 hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                      <td
                        rowSpan={2}
                        className="sticky left-0 z-10 w-72 bg-white dark:bg-slate-900 px-3 py-3 align-top border-r border-slate-200 dark:border-slate-800 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.06)]">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {activity.name}
                        </div>
                        <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          Target {formatUnitValue(activity.annualTargetExact, activity.unitOfMeasure)} |
                          Baseline {formatUnitValue(activity.baselineExact, activity.unitOfMeasure)}
                        </div>
                        {activity.responsibleUnits.length > 0 ? (
                          <div className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                            {activity.responsibleUnits.join(", ")}
                          </div>
                        ) : null}
                      </td>

                      <td
                        rowSpan={2}
                        className="px-3 py-2 align-middle text-xs font-medium text-slate-600 dark:text-slate-400 border-r border-slate-200 dark:border-slate-800">
                        {UNIT_LABELS[activity.unitOfMeasure]}
                        <div className="mt-1 text-[11px] text-muted-foreground" title={TARGET_METRIC_DEFINITIONS[activity.targetMetricMode].description}>{TARGET_METRIC_DEFINITIONS[activity.targetMetricMode].label}</div>
                        <div className="mt-1 text-[11px] font-normal text-slate-400">
                          {activity.direction === "LOWER_IS_BETTER"
                            ? "↓ Lower is better"
                            : "↑ Higher is better"}
                        </div>
                      </td>

                      <td
                        rowSpan={2}
                        className="px-3 py-2 text-right align-middle text-xs font-semibold text-slate-700 dark:text-slate-300 border-r border-slate-200 dark:border-slate-800">
                        {formatNumber(activity.weight)}%
                      </td>

                      <td className="px-2 py-1.5 align-middle border-r border-slate-200 dark:border-slate-800 text-center bg-blue-50/30 dark:bg-blue-950/20">
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold tracking-wider bg-blue-100 text-blue-700 dark:bg-blue-900/60 dark:text-blue-300 uppercase">
                          Plan
                        </span>
                      </td>

                      {initialData.months.map((month) => (
                        <td
                          key={month.index}
                          className="px-1.5 py-1.5 border-r border-slate-100 dark:border-slate-800 bg-blue-50/10 dark:bg-blue-950/10">
                          <input
                            type="text"
                            inputMode="decimal"
                            aria-label={`${activity.name} plan ${month.longName}`}
                            disabled={pending || !initialData.canEditPlans}
                            value={planRow[month.index] ?? "0"}
                            aria-invalid={!!bscValueError(planRow[month.index] ?? "0")}
                            title={bscValueError(planRow[month.index] ?? "0") ?? "Non-negative value; up to 4 decimal places"}
                            onFocus={(e) => e.target.select()}
                            onChange={(event) =>
                              updatePlan(
                                activity.id,
                                month.index,
                                event.target.value,
                              )
                            }
                            className="h-8 w-20 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 text-right text-xs font-mono transition-colors focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 dark:disabled:bg-slate-800/50 disabled:text-slate-400"
                          />
                        </td>
                      ))}

                      <td
                        rowSpan={2}
                        className="px-3 py-2 text-right font-semibold align-middle border-r border-slate-200 dark:border-slate-800">
                        {invalid ? "—" : formatUnitValue(activity.annualPlanExact, activity.unitOfMeasure)}
                      </td>

                      <td
                        rowSpan={2}
                        className="px-3 py-2 text-right font-semibold align-middle border-r border-slate-200 dark:border-slate-800">
                        {invalid ? "—" : formatUnitValue(activity.annualActualExact, activity.unitOfMeasure)}
                      </td>

                      <td
                        rowSpan={2}
                        className="px-3 py-2 text-right font-semibold align-middle border-r border-slate-200 dark:border-slate-800">
                        {invalid ? "—" : formatPercent(activity.achievementPercent)}
                      </td>

                      <td
                        rowSpan={2}
                        className="px-3 py-2 text-right font-semibold align-middle border-r border-slate-200 dark:border-slate-800">
                        {invalid ? "—" : formatNumber(activity.weightedScore)}
                      </td>

                      <td rowSpan={2} className="px-3 py-2 align-middle">
                        <Badge
                          variant="outline"
                          className={statusClasses(invalid ? "RED" : activity.status)}>
                          {invalid ? "INVALID VALUE" : activity.status.replace("_", " ")}
                        </Badge>
                      </td>
                    </tr>,

                    /* Actual Row */
                    <tr
                      key={`${activity.id}:actual`}
                      className="border-t border-slate-100 dark:border-slate-800/60 hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                      <td className="px-2 py-1.5 align-middle border-r border-slate-200 dark:border-slate-800 text-center bg-emerald-50/30 dark:bg-emerald-950/20">
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold tracking-wider bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300 uppercase">
                          Actual
                        </span>
                      </td>

                      {initialData.months.map((month) => {
                        const cell = actualRow[month.index] ?? null;
                        const alreadyEntered =
                          activity.actualEntered[month.index] ?? false;
                        const locked =
                          alreadyEntered && !initialData.canOverrideActuals;
                        const disabled =
                          pending || !initialData.canEditActuals || locked;

                        return (
                          <td
                            key={month.index}
                            className="px-1.5 py-1.5 border-r border-slate-100 dark:border-slate-800 bg-emerald-50/10 dark:bg-emerald-950/10">
                            <div className="relative">
                              <input
                                type="text"
                                inputMode="decimal"
                                aria-label={`${activity.name} actual ${month.longName}`}
                                aria-invalid={cell !== null && !!bscValueError(cell)}
                                title={
                                  locked
                                    ? `${month.longName} actual is saved and locked.`
                                    : alreadyEntered
                                      ? `${month.longName} actual is saved. Saving again records an administrative correction.`
                                      : `Enter the ${month.longName} actual. It can only be entered once.`
                                }
                                disabled={disabled}
                                value={cell === null ? "" : cell}
                                placeholder="—"
                                onFocus={(e) => e.target.select()}
                                onChange={(event) =>
                                  updateActual(
                                    activity.id,
                                    month.index,
                                    event.target.value,
                                  )
                                }
                                className={
                                  "h-8 w-20 rounded-md border px-2 text-right text-xs font-mono transition-colors focus:outline-none focus:ring-2 disabled:cursor-not-allowed " +
                                  (locked
                                    ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300 focus:ring-emerald-500/20"
                                    : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 focus:border-emerald-500 focus:ring-emerald-500/20 disabled:bg-slate-100 dark:disabled:bg-slate-800/50 disabled:text-slate-400")
                                }
                              />
                              {locked ? (
                                <Lock
                                  aria-hidden
                                  className="pointer-events-none absolute right-1 top-1/2 h-3 w-3 -translate-y-1/2 text-emerald-500"
                                />
                              ) : null}
                            </div>
                          </td>
                        );
                      })}
                    </tr>,
                  ];
                }),
              ]),
            ])}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded border border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-950" />
          Not yet entered
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Lock className="h-3 w-3 text-emerald-500" />
          Saved &amp; locked
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="rounded border border-emerald-200 bg-emerald-50 px-1 font-mono text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
            0
          </span>
          A saved zero is an entry
        </span>
        {initialData.canEditActuals ? (
          <span className="inline-flex items-center gap-1.5">
            <Edit3 className="h-3 w-3 text-sky-500" />
            Editable now
          </span>
        ) : null}
      </div>
    </div>
  );
}
