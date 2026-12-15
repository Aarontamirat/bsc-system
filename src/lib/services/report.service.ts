import "server-only";

import {
  FISCAL_MONTHS,
  getCurrentFiscalYear,
  getFiscalMonthIdentifier,
  toDecimal,
  type FiscalMonthIndex,
  type PerformanceStatus,
} from "@/lib/bsc-calculations";
import {
  calculatePerformanceWeightAllocation,
  explainActivityWeightAllocation,
  usesRunningLevelAllocation,
  type ActivityAllocationInput,
  type WeightCalculationStep,
} from "@/lib/performance-weight-allocation";
import {
  effectiveAnnualWeight,
  rollUpPerformanceWeightAllocations,
} from "@/lib/performance-weight-rollup";
import {
  describeMonthRange,
  parseFiscalMonthIndex,
  parseFiscalYear,
  resolveMonthIndexes,
  validateMonthRange,
  type MonthRange,
} from "@/lib/reporting";
import {
  DEFAULT_REPORT_COLUMNS,
  REPORT_COLUMNS,
  REPORT_COLUMN_KEYS,
  parseReportColumns,
  reconcileReportColumns,
  type ReportColumnKey,
} from "@/lib/report-columns";
import {
  parseReportOptions,
  resolveReportOptions,
  unavailableColumnsForLevel,
  type ReportOptions,
  type ReportQueryOptions,
} from "@/lib/report-options";
import {
  applyReportViews,
  buildReportFilterTree,
  countStructure,
} from "@/lib/report-views";
import {
  resolveDepartmentScope,
  type DepartmentScope,
} from "@/lib/department-scope";
import type { ScorecardActor } from "@/lib/services/scorecard-errors";
import {
  evaluateScorecard,
  loadScorecardsForEvaluation,
  type EvaluatedScorecard,
  type LoadedScorecard,
} from "@/lib/services/scorecard-evaluation";
import type {
  ConsolidatedReportDto,
  PerformanceWeightAllocationRow,
  PerformanceWeightTraceDto,
  PerformanceWeightTracePeriod,
  ReportDepartmentGroup,
  ReportDepartmentSummary,
  ReportMonth,
  ReportRow,
} from "@/lib/report-types";

/**
 * Consolidated reporting.
 *
 * The same evaluation used by the dashboard and the activity workspace feeds
 * this report, so an exported PDF, an on-screen table and the data-entry grid
 * can never disagree about a number.
 *
 * Scope is always re-resolved from the authenticated actor: a department or
 * scorecard identifier arriving in the query string can only ever narrow the
 * report, never widen it. A reversed month range is rejected with an honest
 * message instead of being silently reordered.
 */

export type ReportQuery = {
  scorecardId?: string | null;
  departmentId?: string | null;
  allDepartments?: string | null;
  fiscalYear?: string | number | null;
  startMonthIndex?: string | number | null;
  endMonthIndex?: string | number | null;
  columns?: string | null;
  monthly?: string | null;
} & ReportQueryOptions;

function buildMonths(
  fiscalYear: number,
  monthIndexes: FiscalMonthIndex[],
): ReportMonth[] {
  return monthIndexes.map((index) => {
    const definition = FISCAL_MONTHS[index];

    return {
      index,
      calendarMonth: definition.calendarMonth,
      shortName: definition.shortName,
      longName: definition.longName,
      identifier: getFiscalMonthIdentifier(fiscalYear, index),
    };
  });
}

function buildGroups(
  evaluated: EvaluatedScorecard,
  scorecardLabel: string,
): ReportDepartmentGroup {
  const rows: ReportRow[] = [];

  const perspectiveGroups = evaluated.perspectives.map((perspective) => ({
    id: perspective.id,
    name: perspective.name,
    weight: perspective.weight,
    achievementPercent: perspective.achievementPercent,
    score: perspective.score,
    objectives: perspective.objectives.map((objective) => ({
      id: objective.id,
      name: objective.name,
      weight: objective.weight,
      achievementPercent: objective.achievementPercent,
      score: objective.score,
      rows: objective.activities.map((activity) => {
        const row: ReportRow = {
          key: `${evaluated.id}:${activity.id}`,
          departmentId: evaluated.departmentId,
          departmentName: evaluated.departmentName,
          perspectiveId: perspective.id,
          perspectiveName: perspective.name,
          perspectiveWeight: perspective.weight,
          objectiveId: objective.id,
          objectiveName: objective.name,
          objectiveWeight: objective.weight,
          activityId: activity.id,
          activityName: activity.name,
          unit: activity.unitOfMeasure,
          direction: activity.direction,
          targetMetricMode: activity.targetMetricMode,
          weight: activity.weight,
          baseline: activity.baseline,
          annualTarget: activity.annualTarget,
          annualTargetExact: activity.annualTargetExact,
          responsibleUnits: activity.responsibleUnits,
          plans: activity.plans,
          actuals: activity.actuals,
          plansExact: activity.plansExact,
          actualsExact: activity.actualsExact,
          baselineExact: activity.baselineExact,
          planExact: activity.annualPlanExact,
          actualExact: activity.annualActualExact,
          planEntered: activity.planEntered,
          actualEntered: activity.actualEntered,
          plan: activity.annualPlan,
          actual: activity.annualActual,
          achievement: activity.achievementPercent,
          rawAchievement: activity.rawAchievementPercent,
          score: activity.weightedScore,
          status: activity.status,
        };

        rows.push(row);

        return row;
      }),
    })),
  }));

  return {
    key: evaluated.id,
    departmentId: evaluated.departmentId,
    departmentName: evaluated.departmentName,
    scorecardId: evaluated.id,
    scorecardLabel,
    validated: evaluated.isValidated,
    status: evaluated.status,
    planStatus: evaluated.planStatus,
    score: evaluated.score,
    scoreUnavailableReason: evaluated.scoreUnavailableReason,
    activityCount: evaluated.activityCount,
    perspectiveGroups,
  };
}

function countStatuses(
  groups: ReportDepartmentGroup[],
): Record<PerformanceStatus, number> {
  const counts: Record<PerformanceStatus, number> = {
    GREEN: 0,
    YELLOW: 0,
    RED: 0,
    NO_PLAN: 0,
  };

  for (const group of groups) {
    for (const perspective of group.perspectiveGroups) {
      for (const objective of perspective.objectives) {
        for (const row of objective.rows) {
          counts[row.status] += 1;
        }
      }
    }
  }

  return counts;
}

function countRows(groups: ReportDepartmentGroup[]) {
  let rowCount = 0;
  let activitiesWithPlan = 0;
  let activitiesWithActual = 0;

  for (const group of groups) {
    for (const perspective of group.perspectiveGroups) {
      for (const objective of perspective.objectives) {
        for (const row of objective.rows) {
          rowCount += 1;

          if (row.plan > 0) {
            activitiesWithPlan += 1;
          }

          if (row.actual > 0) {
            activitiesWithActual += 1;
          }
        }
      }
    }
  }

  return { rowCount, activitiesWithPlan, activitiesWithActual };
}

function activityAllocationInput(
  row: ReportRow,
  annualWeight: string,
  range: MonthRange,
): ActivityAllocationInput {
  return {
    annualWeight,
    annualTarget: row.annualTargetExact ?? String(row.annualTarget),
    unit: row.unit,
    mode: row.targetMetricMode ?? "PERIODIC",
    direction: row.direction,
    plans: row.planEntered.map((entered, index) =>
      entered ? (row.plansExact?.[index] ?? String(row.plans[index])) : null,
    ),
    actuals: row.actualEntered.map((entered, index) =>
      entered ? (row.actualsExact?.[index] ?? String(row.actuals[index])) : null,
    ),
    startMonthIndex: range.startMonthIndex,
    endMonthIndex: range.endMonthIndex,
  };
}

function buildActivityAllocation(
  row: ReportRow,
  group: ReportDepartmentGroup,
  parentKey: string,
  objectiveAnnualWeight: string,
  range: MonthRange,
): PerformanceWeightAllocationRow {
  const annualWeight = effectiveAnnualWeight(row.weight, objectiveAnnualWeight);
  const input = activityAllocationInput(row, annualWeight, range);
  const issue = toDecimal(input.annualTarget).lte(0) && !usesRunningLevelAllocation(input)
    ? "A positive annual target is required to allocate the activity weight."
    : null;

  return {
    key: row.key,
    scorecardId: group.scorecardId,
    parentKey,
    kind: "activity",
    name: row.activityName,
    departmentName: row.departmentName,
    perspectiveName: row.perspectiveName,
    objectiveName: row.objectiveName,
    assignedWeight: row.weight,
    annualWeight,
    annualTarget: input.annualTarget,
    unit: row.unit,
    targetMetricMode: input.mode,
    structureStatus: group.status,
    planStatus: group.planStatus,
    allocation: issue ? null : calculatePerformanceWeightAllocation(input),
    issue,
  };
}

type AllocationSummary = Pick<
  PerformanceWeightAllocationRow,
  "key" | "parentKey" | "kind" | "name" | "perspectiveName" | "objectiveName" | "assignedWeight" | "annualWeight"
>;

function buildScorecardAllocations(
  group: ReportDepartmentGroup,
  visibleGroup: ReportDepartmentGroup | undefined,
  level: ReportOptions["level"],
  range: MonthRange,
): PerformanceWeightAllocationRow[] {
  const scorecardKey = `${group.key}:scorecard`;
  const monthCount = range.endMonthIndex - range.startMonthIndex + 1;
  const summarize = (
    identity: AllocationSummary,
    children: PerformanceWeightAllocationRow[],
  ): PerformanceWeightAllocationRow => ({
    ...identity,
    scorecardId: group.scorecardId,
    departmentName: group.departmentName,
    annualTarget: null,
    unit: null,
    targetMetricMode: null,
    structureStatus: group.status,
    planStatus: group.planStatus,
    allocation: rollUpPerformanceWeightAllocations(children, monthCount),
    issue: null,
  });

  const visiblePerspectives = new Map(
    visibleGroup?.perspectiveGroups.map((perspective) => [perspective.id, perspective]),
  );
  const perspectiveTotals: PerformanceWeightAllocationRow[] = [];
  const visibleRows: PerformanceWeightAllocationRow[] = [];

  // Roll up the full hierarchy while using the official report view for row visibility.
  for (const perspective of group.perspectiveGroups) {
    const perspectiveKey = `${group.key}:perspective:${perspective.id}`;
    const perspectiveAnnualWeight = effectiveAnnualWeight(perspective.weight);
    const visiblePerspective = visiblePerspectives.get(perspective.id);
    const visibleObjectives = new Map(
      visiblePerspective?.objectives.map((objective) => [objective.id, objective]),
    );
    const objectiveTotals: PerformanceWeightAllocationRow[] = [];
    const visibleObjectiveRows: PerformanceWeightAllocationRow[] = [];

    for (const objective of perspective.objectives) {
      const objectiveKey = `${group.key}:objective:${objective.id}`;
      const annualWeight = effectiveAnnualWeight(objective.weight, perspectiveAnnualWeight);
      const activities = objective.rows.map((row) =>
        buildActivityAllocation(row, group, objectiveKey, annualWeight, range),
      );
      const objectiveTotal = summarize({
        key: objectiveKey,
        parentKey: perspectiveKey,
        kind: "objective",
        name: objective.name,
        perspectiveName: perspective.name,
        objectiveName: objective.name,
        assignedWeight: objective.weight,
        annualWeight,
      }, activities);
      objectiveTotals.push(objectiveTotal);

      const visibleObjective = visibleObjectives.get(objective.id);
      if (!visibleObjective || level === "perspective") continue;
      visibleObjectiveRows.push(objectiveTotal);
      if (level === "full") {
        const visibleKeys = new Set(visibleObjective.rows.map((row) => row.key));
        visibleObjectiveRows.push(...activities.filter((row) => visibleKeys.has(row.key)));
      }
    }

    const perspectiveTotal = summarize({
      key: perspectiveKey,
      parentKey: scorecardKey,
      kind: "perspective",
      name: perspective.name,
      perspectiveName: perspective.name,
      objectiveName: null,
      assignedWeight: perspective.weight,
      annualWeight: perspectiveAnnualWeight,
    }, objectiveTotals);
    perspectiveTotals.push(perspectiveTotal);
    if (visiblePerspective && level !== "objective") {
      visibleRows.push(perspectiveTotal);
    }
    visibleRows.push(...visibleObjectiveRows);
  }

  return [
    summarize({
      key: scorecardKey,
      parentKey: null,
      kind: "scorecard",
      name: "Scorecard total",
      perspectiveName: null,
      objectiveName: null,
      assignedWeight: null,
      annualWeight: "100",
    }, perspectiveTotals),
    ...visibleRows,
  ];
}

function resolveTracePeriod(
  requested: string | null,
  range: MonthRange,
): { period: PerformanceWeightTracePeriod; dates: MonthRange } | null {
  if (requested === "annual") {
    return { period: requested, dates: { ...range, startMonthIndex: 0, endMonthIndex: 11 } };
  }
  if (requested === "as-of") {
    return { period: requested, dates: { ...range, startMonthIndex: 0 } };
  }
  if (requested === "range" || requested === null) return { period: "range", dates: range };

  const index = requested.startsWith("month-")
    ? parseFiscalMonthIndex(requested.slice("month-".length))
    : null;
  if (
    index === null ||
    index < range.startMonthIndex ||
    index > range.endMonthIndex ||
    requested !== `month-${index}`
  ) return null;

  return {
    period: `month-${index}`,
    dates: { ...range, startMonthIndex: index, endMonthIndex: index },
  };
}

function contributionSteps(
  result: NonNullable<PerformanceWeightTraceDto["result"]>,
  contributors: PerformanceWeightTraceDto["contributors"],
): WeightCalculationStep[] {
  const weighted = contributors.filter((child) => toDecimal(child.annualWeight).gt(0));
  const weightInputs = weighted.flatMap(({ result: child }) =>
    child?.allocatedWeight ?? child?.knownAllocatedWeight ?? [],
  );
  const scoreInputs = weighted.flatMap(({ result: child }) =>
    child?.score ?? child?.knownScore ?? [],
  );

  return [
    {
      label: result.knownAllocatedWeight === undefined
        ? "Total allocated weight (%)"
        : "Known allocation subtotal (%)",
      expression: weightInputs.length ? weightInputs.join(" + ") : "Sum of contributing allocated weights",
      result: result.allocatedWeight ?? result.knownAllocatedWeight ?? null,
    },
    {
      label: result.knownScore === undefined ? "Total earned points" : "Known points subtotal",
      expression: scoreInputs.length ? scoreInputs.join(" + ") : "Sum of contributing earned points",
      result: result.score ?? result.knownScore ?? null,
    },
    {
      label: "Allocated weight earned (%)",
      expression: result.achievement === null
        ? "Complete earned points ÷ complete allocated weight × 100"
        : `${result.score} ÷ ${result.allocatedWeight} × 100`,
      result: result.achievement,
    },
  ];
}

export async function getPerformanceWeightTrace(
  actor: ScorecardActor,
  query: {
    scorecardId: string | null;
    rowKey: string | null;
    startMonthIndex: string | null;
    endMonthIndex: string | null;
    period: string | null;
  },
): Promise<PerformanceWeightTraceDto | null> {
  const startMonthIndex = parseFiscalMonthIndex(query.startMonthIndex);
  const endMonthIndex = parseFiscalMonthIndex(query.endMonthIndex);
  if (
    !query.scorecardId || !query.rowKey ||
    startMonthIndex === null || endMonthIndex === null || startMonthIndex > endMonthIndex
  ) return null;

  const scope = await resolveDepartmentScope(actor);
  const [card] = await loadScorecardsForEvaluation({
    id: query.scorecardId,
    departmentId: { in: scope.viewableDepartmentIds },
  });
  if (!card) return null;

  const range = { fiscalYear: card.year, startMonthIndex, endMonthIndex };
  const selected = resolveTracePeriod(query.period, range);
  if (!selected) return null;

  const monthIndexes = resolveMonthIndexes(range);
  const { dates, period } = selected;
  const group = buildGroups(
    evaluateScorecard(card, resolveMonthIndexes(dates)),
    `${card.department.name} — FY${card.year}/${card.year + 1}`,
  );
  const rows = buildScorecardAllocations(group, group, "full", dates);
  const row = rows.find((item) => item.key === query.rowKey);
  if (!row) return null;

  const parent = rows.find((item) => item.key === row.parentKey);
  const steps: WeightCalculationStep[] = [{
    label: "Annual share of the scorecard (%)",
    expression: parent
      ? `${parent.annualWeight} × ${row.assignedWeight} ÷ 100 (parent annual share × assigned weight ÷ 100)`
      : "A scorecard starts with 100% annual weight.",
    result: row.annualWeight,
  }];
  const contributors = rows
    .filter((item) => item.parentKey === row.key)
    .map((item) => ({
      key: item.key, name: item.name, kind: item.kind, annualWeight: item.annualWeight,
      result: item.allocation?.range ?? null, issue: item.issue,
    }));

  const result = row.allocation?.range ?? null;
  let inputs: PerformanceWeightTraceDto["inputs"] = [];
  if (row.kind === "activity") {
    const activity = group.perspectiveGroups.flatMap(({ objectives }) =>
      objectives.flatMap(({ rows }) => rows),
    ).find((item) => item.key === row.key);
    if (!activity) return null;

    const input = activityAllocationInput(activity, row.annualWeight, dates);
    const explanation = explainActivityWeightAllocation(input);
    steps.push(...explanation.steps);
    inputs = buildMonths(card.year, FISCAL_MONTHS.map((month) => month.index)).map((month) => ({
      month,
      target: input.plans[month.index] ?? null,
      actual: input.actuals[month.index] ?? null,
      inPeriod: month.index >= dates.startMonthIndex && month.index <= dates.endMonthIndex,
      result: explanation.monthly[month.index - dates.startMonthIndex] ?? null,
    }));
  } else if (result) {
    steps.push(...contributionSteps(result, contributors));
  }

  if (period === "annual") {
    const fullYearAllocation = result?.allocatedWeight ?? null;
    steps.push({
      label: "Annual share less full-year allocation (%)",
      expression: fullYearAllocation === null
        ? "Annual scorecard share − complete full-year allocation"
        : `${row.annualWeight} − ${fullYearAllocation}`,
      result: fullYearAllocation === null
        ? null
        : toDecimal(row.annualWeight).sub(fullYearAllocation).toFixed(),
    });
  }

  const periodLabel = period === "annual"
    ? "Annual weight and fiscal-year plan"
    : period === "as-of"
      ? `As of ${FISCAL_MONTHS[dates.endMonthIndex].longName}`
      : describeMonthRange(dates);

  return {
    row,
    range: { ...range, label: describeMonthRange(range), monthIndexes },
    months: buildMonths(card.year, monthIndexes),
    period,
    periodLabel,
    result,
    steps,
    inputs,
    contributors,
  };
}

export async function getConsolidatedReport(
  actor: ScorecardActor,
  query: ReportQuery = {},
): Promise<ConsolidatedReportDto> {
  const scope: DepartmentScope = await resolveDepartmentScope(actor);

  const loaded = await loadScorecardsForEvaluation({
    departmentId: { in: scope.viewableDepartmentIds },
  });

  const fiscalYearOptions = Array.from(
    new Set([getCurrentFiscalYear(), ...loaded.map((card) => card.year)]),
  ).sort((a, b) => b - a);

  const scorecardOptions = loaded.map((card) => ({
    id: card.id,
    label: `${card.department.name} — FY${card.year}/${card.year + 1}`,
    departmentId: card.departmentId,
    departmentName: card.department.name,
    year: card.year,
    validated: card.validatedAt !== null,
    ownership: scope.isGlobalAdministrator
      ? ("GLOBAL" as const)
      : card.departmentId === scope.homeDepartmentId
        ? ("OWN" as const)
        : ("DESCENDANT" as const),
  }));

  // A department only needs to be selectable if it can be reported on, but a
  // department with no scorecard is still listed so the absence is visible.
  const departmentIds = Array.from(
    new Set([
      ...scope.viewableDepartmentIds,
      ...loaded.map((card) => card.departmentId),
    ]),
  );

  const departmentOptions = departmentIds
    .map((departmentId) => {
      const card = loaded.find((entry) => entry.departmentId === departmentId);

      return {
        id: departmentId,
        name: card?.department.name ?? departmentId,
        depth: 0,
        writable: scope.writableDepartmentIds.includes(departmentId),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const requestedScorecardId =
    typeof query.scorecardId === "string" && query.scorecardId.length > 0
      ? query.scorecardId
      : null;

  const selectedScorecard = requestedScorecardId
    ? (loaded.find((card) => card.id === requestedScorecardId) ?? null)
    : null;

  const includeAllDepartments = query.allDepartments === "1";

  const requestedDepartmentId =
    typeof query.departmentId === "string" && query.departmentId.length > 0
      ? query.departmentId
      : null;

  const scopedByDepartment = requestedDepartmentId
    ? loaded.filter((card) => card.departmentId === requestedDepartmentId)
    : null;

  // Selection precedence: an explicit "all departments" request, then an
  // explicit scorecard, then an explicit department, then a sensible default.
  let selected: LoadedScorecard[];

  if (includeAllDepartments) {
    selected = loaded;
  } else if (selectedScorecard) {
    selected = [selectedScorecard];
  } else if (scopedByDepartment && scopedByDepartment.length > 0) {
    selected = scopedByDepartment;
  } else {
    const own = loaded.find(
      (card) => card.departmentId === scope.homeDepartmentId,
    );

    selected = own
      ? [own]
      : loaded.length > 0
        ? [loaded[0]]
        : [];
  }

  const selectedDepartmentId = includeAllDepartments
    ? requestedDepartmentId
    : (selected[0]?.departmentId ?? null);

  const selectedScorecardId = includeAllDepartments
    ? requestedScorecardId
    : (selected[0]?.id ?? null);

  // The fiscal year follows the selection so the period control can never
  // point at a year the reported scorecard does not have.
  const fallbackYear =
    selected[0]?.year ?? fiscalYearOptions[0] ?? getCurrentFiscalYear();

  const requestedYear = parseFiscalYear(query.fiscalYear);
  const fiscalYear =
    requestedYear !== null && fiscalYearOptions.includes(requestedYear)
      ? requestedYear
      : fallbackYear;

  const startMonthIndex =
    parseFiscalMonthIndex(query.startMonthIndex ?? null) ?? 0;
  const endMonthIndex =
    parseFiscalMonthIndex(query.endMonthIndex ?? null) ?? 11;

  const range: MonthRange = {
    fiscalYear,
    startMonthIndex: startMonthIndex as FiscalMonthIndex,
    endMonthIndex: endMonthIndex as FiscalMonthIndex,
  };

  const rangeError = validateMonthRange(range);

  // A reversed range is reported, not silently corrected. The report still
  // renders, using the full fiscal year, so the page is never a dead end —
  // but the caller is told exactly what was wrong.
  const effectiveRange: MonthRange = rangeError
    ? {
        fiscalYear,
        startMonthIndex: 0 as FiscalMonthIndex,
        endMonthIndex: 11 as FiscalMonthIndex,
      }
    : range;

  const monthIndexes = Array.from(
    { length: effectiveRange.endMonthIndex - effectiveRange.startMonthIndex + 1 },
    (_, offset) => (effectiveRange.startMonthIndex + offset) as FiscalMonthIndex,
  );

  const columnParse = parseReportColumns(query.columns);

  const multiDepartment = selected.length > 1;

  const parsedOptions = parseReportOptions({
    level: query.level,
    monthly: query.monthly,
    sections: query.sections,
    hideUnplanned: query.hideUnplanned,
    status: query.status,
    perspectives: query.perspectives,
    objectives: query.objectives,
  });

  // Resolved before the groups are built, because the detail level decides
  // which columns can honestly exist.
  const options: ReportOptions = resolveReportOptions(parsedOptions, {
    monthCount: monthIndexes.length,
  });

  const unavailableColumns = unavailableColumnsForLevel(options.level).filter(
    (key): key is ReportColumnKey =>
      (REPORT_COLUMN_KEYS as readonly string[]).includes(key),
  );

  // The column set is reconciled on the server, so the table, the CSV and the
  // PDF can never disagree about which columns exist.
  const columns: ReportColumnKey[] = reconcileReportColumns({
    requested: columnParse.columns,
    multiDepartment,
    unavailable: unavailableColumns,
  });

  const showMonthlyBreakdown = options.showMonthly;

  const builtGroups = selected.map((card) => {
    const evaluated = evaluateScorecard(card, monthIndexes);

    return buildGroups(
      evaluated,
      `${card.department.name} — FY${card.year}/${card.year + 1}`,
    );
  });

  const view = applyReportViews(builtGroups, options);
  const fiscalYearScorecardIds = new Set(
    selected.filter((card) => card.year === fiscalYear).map((card) => card.id),
  );
  const visibleGroupsByKey = new Map(view.groups.map((group) => [group.key, group]));
  const performanceWeightAllocations = builtGroups
    .filter((group) => fiscalYearScorecardIds.has(group.scorecardId))
    .flatMap((group) =>
      buildScorecardAllocations(
        group,
        visibleGroupsByKey.get(group.key),
        options.level,
        effectiveRange,
      ),
    );

  const optionNotices = [...view.notices];
  if (view.groups.some((group) => group.perspectiveGroups.some((perspective) => perspective.objectives.some((objective) => objective.rows.some((row) => row.targetMetricMode && row.targetMetricMode !== "PERIODIC"))))) {
    optionNotices.push("Cumulative metrics compare YTD target and actual through the period end, starting in July. Running totals use only the endpoint snapshot; monthly increments include earlier fiscal months. Monthly columns show values as entered.");
  }

  if (parsedOptions.rejected.length > 0) {
    optionNotices.push(
      `Ignored ${parsedOptions.rejected.length} unrecognised option${
        parsedOptions.rejected.length === 1 ? "" : "s"
      }: ${parsedOptions.rejected.join(", ")}.`,
    );
  }

  if (unavailableColumns.length > 0) {
    optionNotices.push(
      `${unavailableColumns
        .map((key) => REPORT_COLUMNS[key].label)
        .join(", ")} cannot be shown at this detail level, because they are stated in each activity's own unit of measure.`,
    );
  }

  if (options.level !== "full" && parsedOptions.monthlyOverride === true) {
    optionNotices.push(
      "Month-by-month columns are only available at activity detail, so they were turned off.",
    );
  }

  const totalCounts = countStructure(builtGroups);

  const departmentSummaries: ReportDepartmentSummary[] = view.groups.map(
    (group) => ({
      departmentId: group.departmentId,
      departmentName: group.departmentName,
      scorecardId: group.scorecardId,
      score: group.score,
      reason: group.scoreUnavailableReason,
    }),
  );

  const groups = view.groups;

  return {
    range: {
      fiscalYear: effectiveRange.fiscalYear,
      startMonthIndex: effectiveRange.startMonthIndex,
      endMonthIndex: effectiveRange.endMonthIndex,
      label: describeMonthRange(effectiveRange),
      monthIndexes,
    },
    months: buildMonths(effectiveRange.fiscalYear, monthIndexes),
    periodIdentifier:
      monthIndexes.length === 1
        ? getFiscalMonthIdentifier(
            effectiveRange.fiscalYear,
            monthIndexes[0] as FiscalMonthIndex,
          )
        : `${getFiscalMonthIdentifier(
            effectiveRange.fiscalYear,
            effectiveRange.startMonthIndex,
          )}–${getFiscalMonthIdentifier(
            effectiveRange.fiscalYear,
            effectiveRange.endMonthIndex,
          )}`,
    fiscalYearOptions,
    scorecardOptions,
    departmentOptions,
    selectedScorecardId,
    selectedDepartmentId,
    includeAllDepartments,
    columns: columns.length > 0 ? columns : [...DEFAULT_REPORT_COLUMNS],
    rejectedColumns: columnParse.rejected,
    showMonthlyBreakdown,
    rangeError: rangeError?.message ?? null,
    options,
    hiddenCounts: view.hidden,
    totalCounts,
    visibleRowCount: view.visibleRows,
    visibleStatusCounts: view.visibleStatusCounts,
    filterTree: buildReportFilterTree(builtGroups),
    unavailableColumns,
    optionNotices,
    groups,
    performanceWeightAllocations,
    departmentSummaries,
    overallScore: !multiDepartment ? (groups[0]?.score ?? null) : null,
    // Counted over the whole selected scorecard, not over the rows in view: a
    // filter is a way of reading the report, not a way of changing what the
    // scorecard contains. The view's own distribution is
    // `visibleStatusCounts`, so the two can be shown side by side without
    // either one being wrong.
    counts: {
      ...countRows(builtGroups),
      statusCounts: countStatuses(builtGroups),
    },
  };
}
