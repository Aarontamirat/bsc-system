import "server-only";

import { prisma } from "@/lib/prisma";
import {
  FISCAL_MONTHS,
  getPerformanceStatus,
  type FiscalMonthIndex,
} from "@/lib/bsc-calculations";
import {
  describeMonthRange,
  parseFiscalMonthIndex,
  parseFiscalYear,
} from "@/lib/reporting";
import { resolveDepartmentScope } from "@/lib/department-scope";
import {
  ScorecardServiceError,
  type ScorecardActor,
} from "@/lib/services/scorecard-errors";
import {
  evaluateScorecard,
  loadScorecardsForEvaluation,
  type EvaluatedScorecard,
} from "@/lib/services/scorecard-evaluation";
import type {
  DashboardDto,
  DashboardPeriodKind,
  DashboardPlanVsActualSummary,
  DashboardWorkflowSummary,
} from "@/lib/dashboard-types";

export type DashboardQuery = {
  fiscalYear?: string | number | null;
  monthIndex?: string | number | null;
  departmentId?: string | null;
  perspectiveId?: string | null;
  periodKind?: string | null;
};

function workflowSummary(
  scorecard: EvaluatedScorecard | null,
): DashboardWorkflowSummary {
  const summary: DashboardWorkflowSummary = {
    scorecardCount: scorecard ? 1 : 0,
    structure: { DRAFT: 0, SUBMITTED: 0, APPROVED: 0, REJECTED: 0 },
    plans: { DRAFT: 0, SUBMITTED: 0, APPROVED: 0, REJECTED: 0 },
  };
  if (scorecard) {
    summary.structure[scorecard.status]++;
    summary.plans[scorecard.planStatus]++;
  }
  return summary;
}

export function summarizeDashboardActivities(
  activities: EvaluatedScorecard["perspectives"][number]["objectives"][number]["activities"],
): DashboardPlanVsActualSummary {
  const summary = {
    withPlan: 0,
    metOrBeat: 0,
    belowPlan: 0,
    notEntered: 0,
    noPlan: 0,
  };
  for (const activity of activities) {
    if (activity.annualPlan <= 0) {
      summary.noPlan++;
      continue;
    }
    summary.withPlan++;
    if (!activity.actualComplete) summary.notEntered++;
    else if (
      activity.achievementPercent !== null &&
      activity.achievementPercent >= 100
    )
      summary.metOrBeat++;
    else summary.belowPlan++;
  }
  return summary;
}

/** All numeric panels describe one authorized department and the same perspective filter. */
export async function getDepartmentDashboard(
  actor: ScorecardActor,
  query: DashboardQuery = {},
): Promise<DashboardDto> {
  const scope = await resolveDepartmentScope(actor);
  const [visible, yearRows] = await Promise.all([
    prisma.department.findMany({
      where: { id: { in: scope.viewableDepartmentIds }, isActive: true },
      select: { id: true, name: true, parentId: true },
      orderBy: { name: "asc" },
    }),
    prisma.scorecard.findMany({
      where: { departmentId: { in: scope.viewableDepartmentIds } },
      select: { year: true },
      distinct: ["year"],
    }),
  ]);

  // Fiscal defaults use the organization's timezone, including the July boundary.
  const localParts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "numeric",
  }).formatToParts(new Date());
  const calendarYear = Number(
    localParts.find((part) => part.type === "year")!.value,
  );
  const calendarMonth = Number(
    localParts.find((part) => part.type === "month")!.value,
  );
  const currentYear = calendarMonth >= 7 ? calendarYear : calendarYear - 1;
  const currentMonthIndex = ((calendarMonth + 5) % 12) as FiscalMonthIndex;
  const requestedYear = parseFiscalYear(query.fiscalYear);
  const fiscalYear = requestedYear ?? currentYear;
  const fiscalYearOptions = [
    ...new Set([
      currentYear,
      currentYear - 1,
      fiscalYear,
      ...yearRows.map((row) => row.year),
    ]),
  ].sort((a, b) => b - a);
  const kind: DashboardPeriodKind =
    query.periodKind === "QUARTER" ||
    query.periodKind === "YTD" ||
    query.periodKind === "YEAR"
      ? query.periodKind
      : "MONTH";
  const endMonth =
    parseFiscalMonthIndex(query.monthIndex) ??
    (fiscalYear === currentYear ? currentMonthIndex : 11);
  const start =
    kind === "YEAR" || kind === "YTD"
      ? 0
      : kind === "QUARTER"
        ? Math.floor(endMonth / 3) * 3
        : endMonth;
  const end = kind === "YEAR" ? 11 : kind === "QUARTER" ? start + 2 : endMonth;
  const monthIndexes = FISCAL_MONTHS.filter(
    (month) => month.index >= start && month.index <= end,
  ).map((month) => month.index);
  const label = describeMonthRange({
    fiscalYear,
    startMonthIndex: start as FiscalMonthIndex,
    endMonthIndex: end as FiscalMonthIndex,
  });

  if (
    query.departmentId &&
    !visible.some((department) => department.id === query.departmentId)
  ) {
    throw new ScorecardServiceError(
      "This department is outside your assigned access or is inactive.",
      "FORBIDDEN",
    );
  }
  const selectedDepartment =
    visible.find((department) => department.id === query.departmentId) ??
    visible.find((department) => department.id === actor.departmentId) ??
    visible[0] ??
    null;
  const departments = visible.map((department) => ({
    departmentId: department.id,
    departmentName: department.name,
    parentId: department.parentId,
    depth: 0,
    isOwnDepartment: department.id === actor.departmentId,
    isReadOnly: !scope.writableDepartmentIds.includes(department.id),
  }));
  // Load only the selected department. URL identifiers can narrow a grant, never widen it.
  const loaded = selectedDepartment
    ? ((
        await loadScorecardsForEvaluation({
          year: fiscalYear,
          departmentId: selectedDepartment.id,
        })
      )[0] ?? null)
    : null;
  const evaluated = loaded ? evaluateScorecard(loaded, monthIndexes) : null;
  const perspectiveOptions =
    evaluated?.perspectives.map(({ id, name }) => ({ id, name })) ?? [];
  const selectedPerspectiveId =
    query.perspectiveId &&
    perspectiveOptions.some(
      (perspective) => perspective.id === query.perspectiveId,
    )
      ? query.perspectiveId
      : null;
  const filterNotice =
    query.perspectiveId && !selectedPerspectiveId
      ? "The selected perspective is unavailable in this scorecard. Showing all perspectives."
      : null;
  const filterPerspectives = (card: EvaluatedScorecard) =>
    card.perspectives.filter(
      (perspective) =>
        !selectedPerspectiveId || perspective.id === selectedPerspectiveId,
    );
  const perspectives = evaluated ? filterPerspectives(evaluated) : [];
  const includedPerspectiveWeight = perspectives.reduce((total, perspective) => total + (perspective.score === null ? 0 : perspective.weight), 0);
  const activities = perspectives.flatMap((perspective) =>
    perspective.objectives.flatMap((objective) => objective.activities),
  );
  const scoreFor = (card: EvaluatedScorecard): number | null =>
    selectedPerspectiveId
      ? (filterPerspectives(card)[0]?.achievementPercent ?? null)
      : card.score;
  const score = evaluated ? scoreFor(evaluated) : null;

  // Trends show the fiscal year for context; each point uses the same department/perspective.
  const monthlyEvaluations = loaded
    ? FISCAL_MONTHS.map((month) => evaluateScorecard(loaded, [month.index]))
    : [];
  const trendPoints = FISCAL_MONTHS.map((month) => {
    const monthly = monthlyEvaluations[month.index];
    const reported = monthly && filterPerspectives(monthly).some((perspective) => perspective.objectives.some((objective) => objective.activities.some((activity) => activity.actualEntered[month.index])));
    const futureWithoutResults = (fiscalYear > currentYear || fiscalYear === currentYear && month.index > currentMonthIndex) && !reported;
    const pointScore = monthly && !futureWithoutResults ? scoreFor(monthly) : null;
    return {
      monthIndex: month.index,
      shortName: month.shortName,
      longName: month.longName,
      score: pointScore,
      scoredDepartmentCount: pointScore === null ? 0 : 1,
    };
  });
  const required = activities.flatMap((activity) =>
    activity.requiredActualMonthIndexes.map((index) => ({
      recorded: activity.actualEntered[index],
    })),
  );
  const dataCoverage = monthIndexes.map((index) => {
    // For delta metrics a reporting month depends on all earlier planned increments.
    const monthlyActivities = monthlyEvaluations[index]
      ? filterPerspectives(monthlyEvaluations[index]).flatMap((perspective) =>
          perspective.objectives.flatMap((objective) => objective.activities),
        )
      : [];
    const planned = monthlyActivities.filter(
      (activity) => activity.annualPlan > 0,
    );
    return {
      label: FISCAL_MONTHS[index].shortName,
      planned: planned.length,
      recorded: planned.filter((activity) => activity.actualComplete).length,
    };
  });
  const attention = activities
    .filter(
      (activity) =>
        activity.annualPlan > 0 &&
        activity.achievementPercent !== null &&
        activity.achievementPercent < 100,
    )
    .sort((a, b) => (a.achievementPercent ?? 0) - (b.achievementPercent ?? 0))
    .slice(0, 8)
    .map((activity) => ({
      id: activity.id,
      name: activity.name,
      departmentName: selectedDepartment!.name,
      scorecardId: loaded!.id,
      direction: activity.direction,
      achievement: activity.achievementPercent!,
      missingActuals: activity.missingActualMonthIndexes.length,
    }));
  const pendingReviews =
    loaded && scope.reviewableDepartmentIds.includes(loaded.departmentId)
      ? (["STRUCTURE", "PLANS"] as const).flatMap((reviewKind) => {
          const status =
            reviewKind === "STRUCTURE" ? loaded.status : loaded.planStatus;
          const submitter =
            reviewKind === "STRUCTURE"
              ? loaded.submittedByUserId
              : loaded.planSubmittedByUserId;
          if (
            status !== "SUBMITTED" ||
            (!scope.isGlobalAdministrator && submitter === actor.userId)
          )
            return [];
          return [
            {
              scorecardId: loaded.id,
              departmentName: loaded.department.name,
              kind: reviewKind,
              submittedAt:
                (reviewKind === "STRUCTURE"
                  ? loaded.submittedAt
                  : loaded.planSubmittedAt
                )?.toISOString() ?? null,
            },
          ];
        })
      : [];
  return {
    departments,
    selectedDepartmentId: selectedDepartment?.id ?? null,
    selectedPerspectiveId,
    perspectiveOptions,
    filterNotice,
    canViewAllDepartments: visible.length > 1,
    selected: selectedDepartment
      ? {
          ...departments.find(
            (department) => department.departmentId === selectedDepartment.id,
          )!,
          scorecardId: loaded?.id ?? null,
          scorecardValidated: evaluated?.isValidated ?? false,
          structureStatus: evaluated?.status ?? null,
          planStatus: evaluated?.planStatus ?? null,
          activityCount: activities.length,
          plannedActivityCount: activities.filter(
            (activity) => activity.annualPlan > 0,
          ).length,
          enteredActualCount: required.filter((entry) => entry.recorded).length,
          score,
          status: score === null ? null : getPerformanceStatus(score),
          unavailableReason: !loaded
            ? "No scorecard exists for this fiscal year."
            : score === null
              ? (evaluated?.scoreUnavailableReason ??
                "No planned activity in the selected perspective can be scored.")
              : null,
          perspectives: perspectives.map((perspective) => ({
            id: perspective.id,
            name: perspective.name,
            weight: perspective.weight,
            score: perspective.achievementPercent,
            weightedContribution: perspective.score === null || includedPerspectiveWeight === 0 ? null : perspective.score / includedPerspectiveWeight * 100,
            objectiveCount: perspective.objectives.length,
            activityCount: perspective.objectives.reduce(
              (total, objective) => total + objective.activities.length,
              0,
            ),
            plannedActivityCount: perspective.objectives.reduce(
              (total, objective) =>
                total +
                objective.activities.filter(
                  (activity) => activity.annualPlan > 0,
                ).length,
              0,
            ),
          })),
          planVsActual: summarizeDashboardActivities(activities),
        }
      : null,
    period: {
      fiscalYear,
      fiscalYearOptions,
      monthIndexes,
      selectedMonthIndex: kind === "YEAR" ? null : (end as FiscalMonthIndex),
      kind,
      label,
    },
    trend: {
      scope: "department",
      scopeLabel: [
        selectedDepartment?.name ?? "No department assigned",
        perspectiveOptions.find(
          (perspective) => perspective.id === selectedPerspectiveId,
        )?.name,
      ]
        .filter(Boolean)
        .join(" · "),
      points: trendPoints,
    },
    workflow: workflowSummary(evaluated),
    analytics: {
      activityCount: activities.length,
      higherCount: activities.filter(
        (activity) => activity.direction === "HIGHER_IS_BETTER",
      ).length,
      lowerCount: activities.filter(
        (activity) => activity.direction === "LOWER_IS_BETTER",
      ).length,
      cumulativeCount: activities.filter(
        (activity) => activity.targetMetricMode !== "PERIODIC",
      ).length,
      plannedCells: required.length,
      recordedCells: required.filter((entry) => entry.recorded).length,
      performanceMatrix: selectedDepartment
        ? [
            {
              departmentId: selectedDepartment.id,
              departmentName: selectedDepartment.name,
              months: trendPoints.map((point) => ({
                monthIndex: point.monthIndex,
                label: point.shortName,
                score: point.score,
              })),
            },
          ]
        : [],
      dataCoverage,
      attention,
      pendingReviews,
    },
  };
}
