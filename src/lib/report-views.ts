import {
  getPerformanceStatus,
  type PerformanceStatus,
} from "@/lib/bsc-calculations";
import { DEFAULT_MEASUREMENT_DIRECTION } from "@/lib/measurement";
import type { ReportOptions } from "@/lib/report-options";
import type {
  ReportDepartmentGroup,
  ReportObjectiveGroup,
  ReportPerspectiveGroup,
  ReportRow,
} from "@/lib/report-types";

/**
 * Applies reporting options to an already-evaluated report.
 *
 * This is the one place a report is narrowed. The on-screen table, the CSV
 * export, the PDF export and the browser's own print view all render the
 * structure this function returns, so "what I filtered" and "what I exported"
 * are the same object rather than two implementations that have to be kept in
 * step.
 *
 * Two rules are deliberate and worth stating:
 *
 *  - **Filtering never rescopes the score.** A scorecard's consolidated score
 *    is a fact about the whole scorecard, so hiding a row cannot change it.
 *    A report showing only the red activities still reports the real score, and
 *    the page says so.
 *  - **No figure is invented for a roll-up.** A rolled-up row carries only
 *    unit-free figures — weight, reported achievement, weighted score and
 *    status. Plans and actuals are stated in each activity's own unit of
 *    measure, so summing an ETB plan with a COUNT plan would be a fabrication;
 *    the service switches those columns off at summary levels instead, and the
 *    options panel shows them as unavailable rather than hiding the decision.
 */

export type ReportViewHiddenCounts = {
  perspectives: number;
  objectives: number;
  activities: number;
  /**
   * Which decision removed each withheld *container* (perspective, objective or
   * activity). The counters are explanatory and overlap by design: dropping a
   * perspective also withholds everything under it, so these do not sum to
   * `activities`. That total is computed by subtraction and cannot drift.
   */
  byReason: {
    /** Summarised away by the chosen detail level. */
    level: number;
    /** Not selected in the options panel. */
    selection: number;
    /** No plan for the selected period. */
    unplanned: number;
    /** Status was filtered out. */
    status: number;
  };
};

export type ReportViewResult = {
  groups: ReportDepartmentGroup[];
  hidden: ReportViewHiddenCounts;
  /** Rows the report will actually print, across every group. */
  visibleRows: number;
  /** Status distribution of the rows in view, so the chips match the table. */
  visibleStatusCounts: Record<PerformanceStatus, number>;
  /** Plain-language notes about what the options withheld. */
  notices: string[];
};

/**
 * Whether an activity has no plan for the selected period.
 *
 * `NO_PLAN` is the engine's own verdict on exactly this question, so it is used
 * rather than re-deriving the rule from the plan figure. That keeps the "hide
 * unplanned" shortcut and the status filter from ever disagreeing.
 */
function hasNoPlan(row: ReportRow): boolean {
  return row.status === "NO_PLAN";
}

/**
 * The unit to stamp on a summary row.
 *
 * A summary row is well-formed but its unit column is never rendered — the
 * service removes it at summary levels precisely because the children may be
 * measured in different units. This reports the unit the children share, or the
 * first one when they differ, purely so the row carries a valid unit.
 */
function representativeUnit(rows: ReportRow[]): ReportRow["unit"] {
  return rows[0]?.unit ?? "NUMBER";
}

function unionResponsibleUnits(rows: ReportRow[]): string[] {
  const seen = new Set<string>();

  for (const row of rows) {
    for (const unit of row.responsibleUnits) {
      seen.add(unit);
    }
  }

  return [...seen];
}

function statusCountsFor(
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

function countRows(groups: ReportDepartmentGroup[]): number {
  return groups.reduce(
    (total, group) =>
      total +
      group.perspectiveGroups.reduce(
        (perspectiveTotal, perspective) =>
          perspectiveTotal +
          perspective.objectives.reduce(
            (objectiveTotal, objective) => objectiveTotal + objective.rows.length,
            0,
          ),
        0,
      ),
    0,
  );
}

function countObjectives(groups: ReportDepartmentGroup[]): number {
  return groups.reduce(
    (total, group) =>
      total +
      group.perspectiveGroups.reduce(
        (perspectiveTotal, perspective) =>
          perspectiveTotal + perspective.objectives.length,
        0,
      ),
    0,
  );
}

/**
 * Builds the single summary row that represents an objective or a perspective.
 *
 * The score is not recomputed here: `evaluateScorecard` already ran the engine
 * and recorded each objective's reported achievement and weighted contribution,
 * so a roll-up is a *re-presentation* of the scorecard's own arithmetic and
 * cannot drift away from it.
 */
function summaryRow(options: {
  key: string;
  departmentId: string;
  departmentName: string;
  perspective: { id: string; name: string; weight: number };
  objective: { id: string; name: string; weight: number } | null;
  weight: number;
  achievementPercent: number | null;
  score: number | null;
  children: ReportRow[];
  label: string;
}): ReportRow {
  const { achievementPercent } = options;

  return {
    key: options.key,
    departmentId: options.departmentId,
    departmentName: options.departmentName,
    perspectiveId: options.perspective.id,
    perspectiveName: options.perspective.name,
    perspectiveWeight: options.perspective.weight,
    objectiveId: options.objective?.id ?? options.perspective.id,
    objectiveName: options.objective?.name ?? options.label,
    objectiveWeight: options.objective?.weight ?? options.perspective.weight,
    activityId: `${options.key}:summary`,
    activityName: options.label,
    // Retained so the row is well-formed, but the unit, baseline, plan, actual
    // and responsible-unit columns are unavailable at summary levels and are
    // removed by the service before the report is built.
    unit: representativeUnit(options.children),
    // Direction is per activity, like the unit, and is removed from summary
    // levels. Kept well-formed from the first child.
    direction:
      options.children[0]?.direction ?? DEFAULT_MEASUREMENT_DIRECTION,
    weight: options.weight,
    baseline: 0,
    annualTarget: 0,
    responsibleUnits: unionResponsibleUnits(options.children),
    plans: Array.from({ length: 12 }, () => 0),
    actuals: Array.from({ length: 12 }, () => 0),
    planEntered: Array.from({ length: 12 }, () => false),
    actualEntered: Array.from({ length: 12 }, () => false),
    plan: 0,
    actual: 0,
    achievement: achievementPercent,
    rawAchievement: achievementPercent,
    score: options.score ?? 0,
    // Nothing planned is reported as `NO_PLAN` — the same verdict the engine
    // gives an unplanned activity — never as a zero.
    status:
      achievementPercent === null
        ? "NO_PLAN"
        : getPerformanceStatus(achievementPercent),
  };
}

/** Whether any activity under an objective carries a plan in this period. */
function objectiveIsPlanned(objective: ReportObjectiveGroup): boolean {
  return objective.rows.some((row) => !hasNoPlan(row));
}

export function applyReportViews(
  groups: ReportDepartmentGroup[],
  options: ReportOptions,
): ReportViewResult {
  const hidden: ReportViewHiddenCounts = {
    perspectives: 0,
    objectives: 0,
    activities: 0,
    byReason: { level: 0, selection: 0, unplanned: 0, status: 0 },
  };

  const notices: string[] = [];

  // Omitted when nothing is selected: an empty list means "everything", which
  // is also what an unconfigured report asks for.
  const perspectiveFilter =
    options.perspectiveIds.length > 0 ? new Set(options.perspectiveIds) : null;
  const objectiveFilter =
    options.objectiveIds.length > 0 ? new Set(options.objectiveIds) : null;

  const statusFilter =
    options.statuses.length < 4 ? new Set<PerformanceStatus>(options.statuses) : null;

  const keepPerspective = (perspective: ReportPerspectiveGroup) =>
    perspectiveFilter === null || perspectiveFilter.has(perspective.id);

  const keepObjective = (objective: ReportObjectiveGroup) =>
    objectiveFilter === null || objectiveFilter.has(objective.id);

  const keepActivity = (row: ReportRow) => {
    if (options.hideUnplanned && hasNoPlan(row)) {
      hidden.byReason.unplanned += 1;
      return false;
    }

    if (statusFilter !== null && !statusFilter.has(row.status)) {
      hidden.byReason.status += 1;
      return false;
    }

    return true;
  };

  const filteredGroups: ReportDepartmentGroup[] = groups.map((group) => {
    const perspectiveGroups: ReportPerspectiveGroup[] = [];

    for (const perspective of group.perspectiveGroups) {
      if (!keepPerspective(perspective)) {
        hidden.perspectives += 1;
        hidden.byReason.selection += 1;
        continue;
      }

      const objectives: ReportObjectiveGroup[] = [];

      for (const objective of perspective.objectives) {
        if (!keepObjective(objective)) {
          hidden.objectives += 1;
          hidden.byReason.selection += 1;
          continue;
        }

        if (options.level === "full") {
          const rows = objective.rows.filter(keepActivity);

          if (rows.length === 0) {
            hidden.objectives += 1;
            continue;
          }

          objectives.push({ ...objective, rows });
          continue;
        }

        // Summary levels: the activities themselves are withheld, and the
        // filters are judged against the group rather than against each child,
        // because a summary row has no plan figure of its own to test.
        hidden.byReason.level += objective.rows.length;

        if (options.hideUnplanned && !objectiveIsPlanned(objective)) {
          hidden.objectives += 1;
          hidden.byReason.unplanned += 1;
          continue;
        }

        const summaryStatus =
          objective.achievementPercent === null
            ? ("NO_PLAN" as const)
            : getPerformanceStatus(objective.achievementPercent);

        if (statusFilter !== null && !statusFilter.has(summaryStatus)) {
          hidden.objectives += 1;
          hidden.byReason.status += 1;
          continue;
        }

        objectives.push({
          ...objective,
          rows: [
            summaryRow({
              key: `${group.key}:${objective.id}`,
              departmentId: group.departmentId,
              departmentName: group.departmentName,
              perspective,
              objective,
              weight: objective.weight,
              achievementPercent: objective.achievementPercent,
              score: objective.score,
              children: objective.rows,
              label: "Total for objective",
            }),
          ],
        });
      }

      if (objectives.length === 0) {
        hidden.perspectives += 1;
        continue;
      }

      if (options.level === "perspective") {
        // One headline row replaces the objectives. The perspective's own
        // figures come from the same engine result the consolidated score is
        // built from.
        const children = objectives.flatMap((objective) => objective.rows);

        hidden.objectives += objectives.length;
        hidden.byReason.level += objectives.length;

        const summaryStatus =
          perspective.achievementPercent === null
            ? ("NO_PLAN" as const)
            : getPerformanceStatus(perspective.achievementPercent);

        if (statusFilter !== null && !statusFilter.has(summaryStatus)) {
          hidden.perspectives += 1;
          hidden.byReason.status += 1;
          continue;
        }

        perspectiveGroups.push({
          ...perspective,
          objectives: [
            {
              id: perspective.id,
              name: perspective.name,
              weight: perspective.weight,
              achievementPercent: perspective.achievementPercent,
              score: perspective.score,
              // The objective-level detail is folded into the headline row, so
              // it is reported as hidden rather than quietly dropped.
              rows: [
                summaryRow({
                  key: `${group.key}:${perspective.id}`,
                  departmentId: group.departmentId,
                  departmentName: group.departmentName,
                  perspective,
                  objective: null,
                  weight: perspective.weight,
                  achievementPercent: perspective.achievementPercent,
                  score: perspective.score,
                  children,
                  label: "Total for perspective",
                }),
              ],
            },
          ],
        });

        continue;
      }

      perspectiveGroups.push({ ...perspective, objectives });
    }

    return { ...group, perspectiveGroups };
  });

  // Derived rather than tallied as rows are dropped: a perspective withheld by
  // selection withholds its activities too, and a counter incremented in three
  // places would eventually miss one of them. The subtraction is only
  // meaningful at full detail, where the visible rows *are* activities — at a
  // summary level every activity is withheld by definition, and counting the
  // summary rows as survivors would be a category error.
  const activityTotal = countRows(groups);
  hidden.activities =
    options.level === "full"
      ? activityTotal - countRows(filteredGroups)
      : activityTotal;

  if (options.level === "objective") {
    notices.push(
      "Summarised to one row per objective. Reported achievement, weighted score and status are carried up from the activities; plans and actuals are not, because they are stated in different units of measure.",
    );
  }

  if (options.level === "perspective") {
    notices.push(
      "Summarised to one row per perspective. Reported achievement, weighted score and status are carried up from the objectives.",
    );
  }

  if (hidden.activities > 0 && options.level === "full") {
    const reasons: string[] = [];

    if (hidden.byReason.unplanned > 0) {
      reasons.push(`${hidden.byReason.unplanned} with no plan`);
    }

    if (hidden.byReason.status > 0) {
      reasons.push(`${hidden.byReason.status} filtered by status`);
    }

    if (reasons.length > 0) {
      notices.push(
        `${hidden.activities} activit${
          hidden.activities === 1 ? "y" : "ies"
        } hidden (${reasons.join(", ")}).`,
      );
    }
  }

  return {
    groups: filteredGroups,
    hidden,
    visibleRows: countRows(filteredGroups),
    visibleStatusCounts: statusCountsFor(filteredGroups),
    notices,
  };
}

/** Objective/perspective tree offered to the options panel for selection. */
export type ReportFilterTree = {
  perspectives: {
    id: string;
    name: string;
    weight: number;
    /** Only meaningful in a consolidated report. */
    departmentName: string;
    objectiveCount: number;
    activityCount: number;
    objectives: {
      id: string;
      name: string;
      weight: number;
      activityCount: number;
    }[];
  }[];
};

export function buildReportFilterTree(
  groups: ReportDepartmentGroup[],
): ReportFilterTree {
  return {
    perspectives: groups.flatMap((group) =>
      group.perspectiveGroups.map((perspective) => ({
        id: perspective.id,
        name: perspective.name,
        weight: perspective.weight,
        departmentName: group.departmentName,
        objectiveCount: perspective.objectives.length,
        activityCount: perspective.objectives.reduce(
          (total, objective) => total + objective.rows.length,
          0,
        ),
        objectives: perspective.objectives.map((objective) => ({
          id: objective.id,
          name: objective.name,
          weight: objective.weight,
          activityCount: objective.rows.length,
        })),
      })),
    ),
  };
}

/**
 * Structural totals of the groups handed in — used to say "showing 12 of 40
 * activities" by comparing the filtered report against the untouched one.
 */
export function countStructure(groups: ReportDepartmentGroup[]): {
  perspectives: number;
  objectives: number;
  activities: number;
} {
  return {
    perspectives: groups.reduce(
      (total, group) => total + group.perspectiveGroups.length,
      0,
    ),
    objectives: countObjectives(groups),
    activities: countRows(groups),
  };
}
