import "server-only";

import { lockScorecard, scorecardDatabase, withScorecardWrite } from "./scorecard-write";
import { isFinalWeightTotalValid } from "@/lib/bsc-calculations";
import {
  ScorecardServiceError,
  type ScorecardActor,
} from "@/lib/services/scorecard-errors";
import {
  assertCanEditDepartment,
  assertCanCreateDepartmentScorecard,
  assertCanDeleteDepartmentScorecard,
  assertCanViewDepartment,
  canEditScorecardStructure,
  resolveDepartmentScope,
} from "@/lib/department-scope";

export { ScorecardServiceError };
export type { ScorecardActor };

export type CreateScorecardInput = {
  departmentId: string;
  year: number;
};

export type UpdateScorecardInput = {
  departmentId?: string;
  year?: number;
};

const SCORECARD_INCLUDE = {
  department: true,
  perspectives: {
    orderBy: {
      name: "asc" as const,
    },
    include: {
      objectives: {
        orderBy: {
          name: "asc" as const,
        },
        include: {
          activities: {
            orderBy: {
              name: "asc" as const,
            },
          },
        },
      },
    },
  },
} as const;

function assertValidYear(year: number): void {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new ScorecardServiceError(
      "A valid fiscal year is required.",
      "VALIDATION_ERROR",
    );
  }
}

function calculateWeightTotal(items: Array<{ weight: unknown }>): number {
  return items.reduce((total, item) => total + Number(item.weight), 0);
}

function assertWeightTotal(
  items: Array<{ weight: unknown }>,
  label: string,
): void {
  const total = calculateWeightTotal(items);

  if (!Number.isFinite(total)) {
    throw new ScorecardServiceError(
      `${label} contains an invalid weight.`,
      "VALIDATION_ERROR",
    );
  }

  if (items.length === 0) {
    throw new ScorecardServiceError(
      `${label} must contain at least one item.`,
      "VALIDATION_ERROR",
    );
  }

  // Uses the shared decimal rule rather than a locally invented tolerance, so
  // anything this function locks as validated is guaranteed to satisfy the
  // scoring module's own weight check.
  if (!isFinalWeightTotalValid(total)) {
    throw new ScorecardServiceError(
      `${label} weights must total exactly 100%. Current total: ${total.toFixed(4)}%.`,
      "VALIDATION_ERROR",
    );
  }
}

/* ==========================================================================
   Serialization Helpers (Convert Decimal Instances to Standard JS Numbers)
   ========================================================================== */

/**
 * The minimal shape each serialization step needs from the tree it walks.
 * Constraining the generics to these (instead of `any`) keeps every extra
 * field on the caller's objects while still allowing the recursion.
 */
type ActivityNode = {
  weight: unknown;
  annualTarget?: unknown;
  baseline?: unknown;
};

type ObjectiveNode = {
  weight: unknown;
  activities?: ActivityNode[];
};

type PerspectiveNode = {
  weight: unknown;
  objectives?: ObjectiveNode[];
};

function serializeActivity<
  T extends ActivityNode,
>(activity: T) {
  return {
    ...activity,
    weight: Number(activity.weight),
    ...(activity.annualTarget !== undefined
      ? { annualTarget: Number(activity.annualTarget), annualTargetExact: String(activity.annualTarget) }
      : {}),
    ...(activity.baseline !== undefined
      ? { baseline: Number(activity.baseline), baselineExact: String(activity.baseline) }
      : {}),
  };
}

function serializeObjective<
  T extends ObjectiveNode,
>(objective: T) {
  return {
    ...objective,
    weight: Number(objective.weight),
    activities: objective.activities?.map(serializeActivity),
  };
}

function serializePerspective<
  T extends PerspectiveNode,
>(perspective: T) {
  return {
    ...perspective,
    weight: Number(perspective.weight),
    objectives: perspective.objectives?.map(serializeObjective),
  };
}

export function serializeScorecard<
  T extends {
    perspectives?: PerspectiveNode[];
  },
>(scorecard: T) {
  return {
    ...scorecard,
    perspectives: scorecard.perspectives?.map(serializePerspective),
  };
}

/* ==========================================================================
   Service Actions
   ========================================================================== */

/**
 * Return all scorecards visible to the current user.
 *
 * All actors, including global account administrators, need explicit View grants.
 * Hierarchy relationships never widen the result.
 */
export async function getScorecards(actor: ScorecardActor, year?: number) {
  if (year !== undefined) {
    assertValidYear(year);
  }

  const scope = await resolveDepartmentScope(actor);

  const where = {
    departmentId: { in: scope.viewableDepartmentIds },
    ...(year !== undefined ? { year } : {}),
  };

  const scorecards = await scorecardDatabase().scorecard.findMany({
    where,
    include: SCORECARD_INCLUDE,
    orderBy: [
      {
        year: "desc",
      },
      {
        department: {
          name: "asc",
        },
      },
    ],
  });

  return scorecards.map(serializeScorecard);
}

/**
 * Return one scorecard with its complete hierarchy.
 */
export async function getScorecardById(
  actor: ScorecardActor,
  scorecardId: string,
) {
  if (!scorecardId) {
    throw new ScorecardServiceError(
      "Scorecard ID is required.",
      "VALIDATION_ERROR",
    );
  }

  const scorecard = await scorecardDatabase().scorecard.findUnique({
    where: {
      id: scorecardId,
    },
    include: SCORECARD_INCLUDE,
  });

  if (!scorecard) {
    throw new ScorecardServiceError("Scorecard not found.", "NOT_FOUND");
  }

  const scope = await resolveDepartmentScope(actor);

  assertCanViewDepartment(
    scope,
    scorecard.departmentId,
    "You do not have access to this department's scorecard.",
  );

  return serializeScorecard(scorecard);
}

/**
 * Create a new yearly scorecard for a department.
 *
 * One scorecard per department/fiscal year. Department members may create
 * scorecards only where explicitly granted Create access.
 */
async function createScorecardInternal(
  actor: ScorecardActor,
  input: CreateScorecardInput,
) {
  if (!input.departmentId) {
    throw new ScorecardServiceError(
      "Department is required.",
      "VALIDATION_ERROR",
    );
  }

  assertValidYear(input.year);

  const department = await scorecardDatabase().department.findUnique({
    where: {
      id: input.departmentId,
    },
    select: {
      id: true,
      name: true,
    },
  });

  if (!department) {
    throw new ScorecardServiceError("Department not found.", "NOT_FOUND");
  }

  const scope = await resolveDepartmentScope(actor);

  assertCanCreateDepartmentScorecard(scope, department.id);

  const existingScorecard = await scorecardDatabase().scorecard.findUnique({
    where: {
      departmentId_year: {
        departmentId: input.departmentId,
        year: input.year,
      },
    },
    select: {
      id: true,
    },
  });

  if (existingScorecard) {
    throw new ScorecardServiceError(
      `A scorecard already exists for ${department.name} for FY${input.year}.`,
      "CONFLICT",
    );
  }

  const createdScorecard = await scorecardDatabase().scorecard.create({
    data: {
      departmentId: input.departmentId,
      year: input.year,
    },
    include: SCORECARD_INCLUDE,
  });

  return serializeScorecard(createdScorecard);
}

/**
 * Update the department/year identity of an existing scorecard.
 *
 * Hierarchy contents are intentionally not modified here.
 */
async function updateScorecardInternal(
  actor: ScorecardActor,
  scorecardId: string,
  input: UpdateScorecardInput,
) {
  await lockScorecard(scorecardDatabase(), scorecardId);
  const existing = await scorecardDatabase().scorecard.findUnique({
    where: {
      id: scorecardId,
    },
    select: {
      id: true,
      departmentId: true,
      year: true,
      status: true,
      _count: { select: { monthlyPlans: true, monthlyActuals: true } },
    },
  });

  if (!existing) {
    throw new ScorecardServiceError("Scorecard not found.", "NOT_FOUND");
  }

  const scope = await resolveDepartmentScope(actor);

  assertCanViewDepartment(scope, existing.departmentId);
  assertCanEditDepartment(scope, existing.departmentId);

  // Changing the owning department or year rewrites what the scorecard *is*.
  // A record that is under review or approved is frozen until it is reopened.
  if (existing.status === "SUBMITTED" || existing.status === "APPROVED") {
    throw new ScorecardServiceError(
      existing.status === "SUBMITTED"
        ? "This scorecard is awaiting review and its identity cannot be changed."
        : "This scorecard has been approved. A company-wide administrator must reopen it before its identity can change.",
      "CONFLICT",
    );
  }

  if ((input.departmentId && input.departmentId !== existing.departmentId || input.year && input.year !== existing.year) &&
      (existing._count.monthlyPlans > 0 || existing._count.monthlyActuals > 0)) {
    throw new ScorecardServiceError("A scorecard with monthly data cannot be moved to another department or fiscal year.", "CONFLICT");
  }
  const departmentId = input.departmentId ?? existing.departmentId;
  const year = input.year ?? existing.year;

  if (!departmentId) {
    throw new ScorecardServiceError(
      "Department is required.",
      "VALIDATION_ERROR",
    );
  }

  assertValidYear(year);

  const department = await scorecardDatabase().department.findUnique({
    where: {
      id: departmentId,
    },
    select: {
      id: true,
      name: true,
    },
  });

  if (!department) {
    throw new ScorecardServiceError("Department not found.", "NOT_FOUND");
  }

  assertCanEditDepartment(scope, department.id);

  const duplicate = await scorecardDatabase().scorecard.findFirst({
    where: {
      departmentId,
      year,
      NOT: {
        id: scorecardId,
      },
    },
    select: {
      id: true,
    },
  });

  if (duplicate) {
    throw new ScorecardServiceError(
      `A scorecard already exists for ${department.name} for FY${year}.`,
      "CONFLICT",
    );
  }

  const updatedScorecard = await scorecardDatabase().scorecard.update({
    where: {
      id: scorecardId,
    },
    data: {
      departmentId,
      year,
    },
    include: SCORECARD_INCLUDE,
  });

  return serializeScorecard(updatedScorecard);
}

/**
 * Verify the complete BSC weight hierarchy before explicit review submission.
 *
 * Rules:
 *   Perspectives inside a scorecard = 100%
 *   Objectives inside every perspective = 100%
 *   Activities inside every objective = 100%
 *
 * A successful run stamps `validatedAt`; the draft remains editable until
 * submitted. A structural edit clears verification. Failed verification must
 * never mark a draft ready or lock it.
 */
async function validateScorecardWeightsInternal(
  actor: ScorecardActor,
  scorecardId: string,
): Promise<{ valid: true; validatedAt: string }> {
  await lockScorecard(scorecardDatabase(), scorecardId);
  const scorecard = await getScorecardById(actor, scorecardId);

  const scope = await resolveDepartmentScope(actor);

  // Verification requires owning-department edit rights, not mere visibility.
  if (
    !canEditScorecardStructure(scope, {
      departmentId: scorecard.departmentId,
      validatedAt: scorecard.validatedAt,
    })
  ) {
    throw new ScorecardServiceError(
      "You do not have permission to validate this scorecard.",
      "FORBIDDEN",
    );
  }

  if (scorecard.perspectives.length === 0) {
    throw new ScorecardServiceError(
      "Scorecard must contain at least one perspective.",
      "VALIDATION_ERROR",
    );
  }

  if (scorecard.status === "SUBMITTED" || scorecard.status === "APPROVED") {
    throw new ScorecardServiceError(
      "This scorecard is locked by the review workflow and cannot be re-validated. Reopen the review first if a correction is required.",
      "CONFLICT",
    );
  }

  assertWeightTotal(scorecard.perspectives, "Perspective");

  for (const perspective of scorecard.perspectives) {
    if (perspective.objectives.length === 0) {
      throw new ScorecardServiceError(
        `Perspective "${perspective.name}" must contain at least one objective.`,
        "VALIDATION_ERROR",
      );
    }

    assertWeightTotal(
      perspective.objectives,
      `Objectives under "${perspective.name}"`,
    );

    for (const objective of perspective.objectives) {
      if (objective.activities.length === 0) {
        throw new ScorecardServiceError(
          `Objective "${objective.name}" must contain at least one activity.`,
          "VALIDATION_ERROR",
        );
      }

      assertWeightTotal(
        objective.activities,
        `Activities under "${objective.name}"`,
      );
    }
  }

  const validatedAt = new Date();

  await scorecardDatabase().scorecard.update({
    where: { id: scorecardId },
    data: {
      validatedAt,
      validatedByUserId: actor.userId,
    },
  });

  return {
    valid: true,
    validatedAt: validatedAt.toISOString(),
  };
}

/**
 * Clear the validated flag after an administrator changes a locked structure.
 * The structure must be re-validated before it is trusted again.
 */
async function reopenScorecardStructureInternal(
  actor: ScorecardActor,
  scorecardId: string,
): Promise<void> {
  const scope = await resolveDepartmentScope(actor);

  await lockScorecard(scorecardDatabase(), scorecardId);
  const scorecard = await scorecardDatabase().scorecard.findUnique({
    where: { id: scorecardId },
    select: { id: true, departmentId: true, validatedAt: true, status: true },
  });

  if (!scorecard) {
    throw new ScorecardServiceError("Scorecard not found.", "NOT_FOUND");
  }

  if (!canEditScorecardStructure(scope, scorecard)) {
    throw new ScorecardServiceError(
      "You do not have permission to reopen this scorecard.",
      "FORBIDDEN",
    );
  }

  // Clearing the validated flag is a structural change. Once the record is with
  // a reviewer it may only be unlocked through the review workflow, which keeps
  // the decision and the actor in the history.
  if (scorecard.status === "SUBMITTED" || scorecard.status === "APPROVED") {
    throw new ScorecardServiceError(
      "This scorecard is locked by the review workflow. Use the review controls to reopen it.",
      "CONFLICT",
    );
  }

  if (scorecard.validatedAt === null) {
    return;
  }

  await scorecardDatabase().scorecard.update({
    where: { id: scorecardId },
    data: { validatedAt: null, validatedByUserId: null },
  });
}

/**
 * Delete a draft scorecard only when it has no operational data attached.
 *
 * We deliberately protect this operation instead of blindly cascading
 * through monthly plans/actuals and potentially destroying performance
 * history.
 */
async function deleteScorecardInternal(
  actor: ScorecardActor,
  scorecardId: string,
) {
  await lockScorecard(scorecardDatabase(), scorecardId);

  const scorecard = await scorecardDatabase().scorecard.findUnique({
    where: {
      id: scorecardId,
    },
    select: {
      id: true,
      departmentId: true,
      year: true,
      status: true,
      monthlyPlans: {
        select: {
          id: true,
        },
        take: 1,
      },
      monthlyActuals: {
        select: {
          id: true,
        },
        take: 1,
      },
    },
  });

  if (!scorecard) {
    throw new ScorecardServiceError("Scorecard not found.", "NOT_FOUND");
  }

  const scope = await resolveDepartmentScope(actor);

  assertCanViewDepartment(scope, scorecard.departmentId);
  assertCanDeleteDepartmentScorecard(scope, scorecard.departmentId);

  if (
    scorecard.monthlyPlans.length > 0 ||
    scorecard.monthlyActuals.length > 0
  ) {
    throw new ScorecardServiceError(
      "This scorecard contains monthly operational data and cannot be deleted.",
      "CONFLICT",
    );
  }

  if (scorecard.status !== "DRAFT" && scorecard.status !== "REJECTED") {
    throw new ScorecardServiceError(
      "A scorecard under review or approved cannot be deleted. Reopen it first.",
      "CONFLICT",
    );
  }

  await scorecardDatabase().scorecard.delete({
    where: {
      id: scorecardId,
    },
  });

  return {
    success: true as const,
  };
}

export function createScorecard(...args: Parameters<typeof createScorecardInternal>) {
  return withScorecardWrite(() => createScorecardInternal(...args));
}

export function updateScorecard(...args: Parameters<typeof updateScorecardInternal>) {
  return withScorecardWrite(() => updateScorecardInternal(...args));
}

export function validateScorecardWeights(...args: Parameters<typeof validateScorecardWeightsInternal>) {
  return withScorecardWrite(() => validateScorecardWeightsInternal(...args));
}

export function reopenScorecardStructure(...args: Parameters<typeof reopenScorecardStructureInternal>) {
  return withScorecardWrite(() => reopenScorecardStructureInternal(...args));
}

export function deleteScorecard(...args: Parameters<typeof deleteScorecardInternal>) {
  return withScorecardWrite(() => deleteScorecardInternal(...args));
}
