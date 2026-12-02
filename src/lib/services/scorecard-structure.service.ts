import "server-only";

import { lockScorecard, scorecardDatabase, withScorecardWrite } from "./scorecard-write";
import {
  ScorecardServiceError,
  type ScorecardActor,
} from "./scorecard-errors";
import {
  UnitOfMeasure,
  type ReviewStatus,
} from "@/generated/prisma";
import {
  assertCanEditScorecardStructure,
  assertCanViewDepartment,
  canEditScorecardStructure,
  resolveDepartmentScope,
  type DepartmentScope,
} from "@/lib/department-scope";
import {
  DEFAULT_MEASUREMENT_DIRECTION,
  MEASUREMENT_DIRECTIONS,
  type MeasurementDirection,
} from "@/lib/measurement";
import { normalizeTargetMetricMode, type TargetMetricMode } from "@/lib/target-metric";
import { storedBscValue } from "@/lib/bsc-input";
import { sumDecimals, isDraftWeightTotalValid, type DecimalInput } from "@/lib/bsc-calculations";

function storedStructureValue(value: DecimalInput, label: string) {
  try { return storedBscValue(value, label).toString(); }
  catch (error) { throw new ScorecardServiceError(error instanceof Error ? error.message : `Invalid ${label}.`, "VALIDATION_ERROR"); }
}

function normalizeName(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

function assertValidName(value: string, field: string) {
  const normalized = normalizeName(value);

  if (!normalized) {
    throw new ScorecardServiceError(
      `${field} is required.`,
      "VALIDATION_ERROR",
    );
  }

  if (normalized.length > 200) {
    throw new ScorecardServiceError(
      `${field} must be 200 characters or fewer.`,
      "VALIDATION_ERROR",
    );
  }

  return normalized;
}

function assertPositiveWeight(weight: number) {
  storedStructureValue(weight, "Weight");
  if (!Number.isFinite(weight) || weight <= 0 || weight > 100) {
    throw new ScorecardServiceError(
      "Weight must be greater than 0 and no more than 100.",
      "VALIDATION_ERROR",
    );
  }
}

function assertWeightTotal(total: DecimalInput) {
  if (!isDraftWeightTotalValid(total)) {
    throw new ScorecardServiceError(
      "The total weight cannot exceed 100%.",
      "VALIDATION_ERROR",
    );
  }
}

/**
 * Direction defaults to higher-is-better so every pre-existing activity keeps
 * exactly the behaviour it had before direction existed. An unrecognised value
 * is rejected rather than silently coerced, because guessing the direction
 * would silently invert an indicator's score.
 */
function normalizeDirection(value: unknown): MeasurementDirection {
  if (value === undefined || value === null || value === "") {
    return DEFAULT_MEASUREMENT_DIRECTION;
  }

  if (
    typeof value === "string" &&
    (MEASUREMENT_DIRECTIONS as readonly string[]).includes(value)
  ) {
    return value as MeasurementDirection;
  }

  throw new ScorecardServiceError(
    "Measurement direction must be either 'Higher is better' or 'Lower is better'.",
    "VALIDATION_ERROR",
  );
}

/**
 * Department members may edit drafts or returned submissions. An edit clears
 * weight verification. Submitted and approved structures require an explicit
 * audited reopen by a global administrator before they can be changed.
 */
export function canEditStructureFor(
  scope: DepartmentScope,
  scorecard: {
    departmentId: string;
    validatedAt: Date | null;
    status?: ReviewStatus;
  },
): boolean {
  if (
    scorecard.status === "SUBMITTED" ||
    scorecard.status === "APPROVED"
  ) {
    return false;
  }

  return canEditScorecardStructure(scope, scorecard);
}

/**
 * A structure that is awaiting review or has been approved is frozen. Even the
 * company-wide administrator cannot edit it in place: the review must be
 * explicitly reopened first, so the correction is recorded with the history
 * rather than slipping into an approved record.
 */
function assertStructureUnlocked(scorecard: { status: ReviewStatus }): void {
  if (scorecard.status === "SUBMITTED") {
    throw new ScorecardServiceError(
      "This structure is awaiting review and cannot be changed. Wait for the reviewer's decision.",
      "CONFLICT",
    );
  }

  if (scorecard.status === "APPROVED") {
    throw new ScorecardServiceError(
      "This structure has been approved and is locked. A company-wide administrator must reopen it before it can change.",
      "CONFLICT",
    );
  }
}

async function getScorecardForWrite(actor: ScorecardActor, scorecardId: string) {
  await lockScorecard(scorecardDatabase(), scorecardId);
  const scorecard = await loadScorecardIdentity(scorecardId);
  const scope = await resolveDepartmentScope(actor);

  assertCanEditScorecardStructure(scope, scorecard);
  assertStructureUnlocked(scorecard);

  return { scorecard, scope };
}

/* ==========================================================================
   Serialization Helpers
   ========================================================================== */

/**
 * The minimal shape each serialization step needs from the tree it walks.
 * Constraining the generics to these (instead of `any`) keeps every extra
 * field on the caller's objects while still allowing the recursion.
 */
type ActivityNode = {
  weight?: unknown;
  annualTarget?: unknown;
  baseline?: unknown;
};

type ObjectiveNode = {
  weight?: unknown;
  activities?: ActivityNode[];
};

type PerspectiveNode = {
  weight?: unknown;
  objectives?: ObjectiveNode[];
};

function serializeActivity<
  T extends ActivityNode,
>(activity: T) {
  return {
    ...activity,
    ...(activity.weight !== undefined
      ? { weight: Number(activity.weight) }
      : {}),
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
    ...(objective.weight !== undefined
      ? { weight: Number(objective.weight) }
      : {}),
    ...(objective.activities
      ? { activities: objective.activities.map(serializeActivity) }
      : {}),
  };
}

function serializePerspective<
  T extends PerspectiveNode,
>(perspective: T) {
  return {
    ...perspective,
    ...(perspective.weight !== undefined
      ? { weight: Number(perspective.weight) }
      : {}),
    ...(perspective.objectives
      ? { objectives: perspective.objectives.map(serializeObjective) }
      : {}),
  };
}

export function serializeScorecardStructure<
  T extends {
    perspectives?: PerspectiveNode[];
  },
>(scorecard: T) {
  return {
    ...scorecard,
    ...(scorecard.perspectives
      ? { perspectives: scorecard.perspectives.map(serializePerspective) }
      : {}),
  };
}

/* ==========================================================================
   Internal Queries
   ========================================================================== */

async function getResponsibleDepartmentIds(
  departmentIds: readonly string[],
  labels: readonly string[] = [],
): Promise<string[]> {
  const uniqueIds = [...new Set(departmentIds.filter(Boolean))];

  if (uniqueIds.length === 0 && labels.length === 0) {
    throw new ScorecardServiceError(
      "Assign at least one responsible unit to each activity.",
      "VALIDATION_ERROR",
    );
  }

  const departments = await scorecardDatabase().department.findMany({
    where: {
      id: {
        in: uniqueIds,
      },
      isActive: true,
    },
    select: {
      id: true,
    },
  });

  if (departments.length !== uniqueIds.length) {
    throw new ScorecardServiceError(
      "Responsible units must be active departments.",
      "VALIDATION_ERROR",
    );
  }

  return uniqueIds;
}

async function loadScorecardIdentity(scorecardId: string) {
  if (!scorecardId) {
    throw new ScorecardServiceError(
      "Scorecard ID is required.",
      "VALIDATION_ERROR",
    );
  }

  const scorecard = await scorecardDatabase().scorecard.findUnique({
    where: { id: scorecardId },
    select: {
      id: true,
      departmentId: true,
      year: true,
      validatedAt: true,
      status: true,
    },
  });

  if (!scorecard) {
    throw new ScorecardServiceError("Scorecard not found.", "NOT_FOUND");
  }

  return scorecard;
}

async function getViewableScorecard(
  actor: ScorecardActor,
  scorecardId: string,
) {
  const scorecard = await loadScorecardIdentity(scorecardId);
  const scope = await resolveDepartmentScope(actor);

  assertCanViewDepartment(
    scope,
    scorecard.departmentId,
    "You do not have access to this scorecard.",
  );

  return scorecard;
}

/**
 * Clears the validated flag whenever a structural change lands on a scorecard
 * that had already passed validation. An administrator's correction must never
 * leave a structurally changed scorecard looking validated.
 */
async function invalidateValidationIfNeeded(scorecardId: string): Promise<void> {
  await scorecardDatabase().scorecard.updateMany({
    where: { id: scorecardId, validatedAt: { not: null } },
    data: { validatedAt: null, validatedByUserId: null },
  });
}

/* -------------------------------------------------------------------------- */
/* READ                                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Read a scorecard's structure. Requires *view* rights, so a parent-department
 * administrator can inspect a descendant scorecard they may not edit.
 */
export async function getScorecardStructure(
  actor: ScorecardActor,
  scorecardId: string,
) {
  await getViewableScorecard(actor, scorecardId);

  const scorecard = await scorecardDatabase().scorecard.findUnique({
    where: {
      id: scorecardId,
    },
    include: {
      department: true,
      perspectives: {
        include: {
          objectives: {
            include: {
              activities: {
                include: {
                  responsibleUnits: {
                    include: {
                      department: {
                        select: {
                          id: true,
                          name: true,
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });

  return scorecard ? serializeScorecardStructure(scorecard) : null;
}

/* -------------------------------------------------------------------------- */
/* PERSPECTIVES                                                               */
/* -------------------------------------------------------------------------- */

async function createPerspectiveInternal(
  actor: ScorecardActor,
  input: {
    scorecardId: string;
    name: string;
    weight: number;
  },
) {
  await getScorecardForWrite(actor, input.scorecardId);

  const name = assertValidName(input.name, "Perspective name");
  const weight = Number(input.weight);

  assertPositiveWeight(weight);

  const existing = await scorecardDatabase().perspective.findMany({
    where: {
      scorecardId: input.scorecardId,
    },
    select: {
      weight: true,
    },
  });

  assertWeightTotal(sumDecimals([...existing.map((item) => item.weight), weight]));

  const created = await scorecardDatabase().perspective.create({
    data: {
      scorecardId: input.scorecardId,
      name,
      weight,
    },
  });

  await invalidateValidationIfNeeded(input.scorecardId);

  return serializePerspective(created);
}

async function updatePerspectiveInternal(
  actor: ScorecardActor,
  input: {
    id: string;
    name: string;
    weight: number;
  },
) {
  const existingPerspective = await scorecardDatabase().perspective.findUnique({
    where: {
      id: input.id,
    },
    select: {
      id: true,
      scorecardId: true,
      weight: true,
    },
  });

  if (!existingPerspective) {
    throw new ScorecardServiceError("Perspective not found.", "NOT_FOUND");
  }

  await getScorecardForWrite(actor, existingPerspective.scorecardId);

  const name = assertValidName(input.name, "Perspective name");
  const weight = Number(input.weight);

  assertPositiveWeight(weight);

  const siblings = await scorecardDatabase().perspective.findMany({
    where: {
      scorecardId: existingPerspective.scorecardId,
      NOT: {
        id: existingPerspective.id,
      },
    },
    select: {
      weight: true,
    },
  });

  assertWeightTotal(sumDecimals([...siblings.map((item) => item.weight), weight]));

  const updated = await scorecardDatabase().perspective.update({
    where: {
      id: existingPerspective.id,
    },
    data: {
      name,
      weight,
    },
  });

  await invalidateValidationIfNeeded(existingPerspective.scorecardId);

  return serializePerspective(updated);
}

async function deletePerspectiveInternal(
  actor: ScorecardActor,
  perspectiveId: string,
) {
  const perspective = await scorecardDatabase().perspective.findUnique({
    where: {
      id: perspectiveId,
    },
    select: {
      id: true,
      scorecardId: true,
      _count: {
        select: {
          objectives: true,
        },
      },
    },
  });

  if (!perspective) {
    throw new ScorecardServiceError("Perspective not found.", "NOT_FOUND");
  }

  await getScorecardForWrite(actor, perspective.scorecardId);

  if (perspective._count.objectives > 0) {
    throw new ScorecardServiceError(
      "This perspective contains objectives. Remove its objectives before deleting the perspective.",
      "CONFLICT",
    );
  }

  await scorecardDatabase().perspective.delete({
    where: {
      id: perspectiveId,
    },
  });

  await invalidateValidationIfNeeded(perspective.scorecardId);

  return {
    success: true as const,
  };
}

/* -------------------------------------------------------------------------- */
/* OBJECTIVES                                                                 */
/* -------------------------------------------------------------------------- */

async function createObjectiveInternal(
  actor: ScorecardActor,
  input: {
    perspectiveId: string;
    name: string;
    weight: number;
  },
) {
  const perspective = await scorecardDatabase().perspective.findUnique({
    where: {
      id: input.perspectiveId,
    },
    select: {
      id: true,
      scorecardId: true,
    },
  });

  if (!perspective) {
    throw new ScorecardServiceError("Perspective not found.", "NOT_FOUND");
  }

  await getScorecardForWrite(actor, perspective.scorecardId);

  const name = assertValidName(input.name, "Objective name");
  const weight = Number(input.weight);

  assertPositiveWeight(weight);

  const existing = await scorecardDatabase().objective.findMany({
    where: {
      perspectiveId: input.perspectiveId,
    },
    select: {
      weight: true,
    },
  });

  assertWeightTotal(sumDecimals([...existing.map((item) => item.weight), weight]));

  const created = await scorecardDatabase().objective.create({
    data: {
      perspectiveId: input.perspectiveId,
      name,
      weight,
    },
  });

  await invalidateValidationIfNeeded(perspective.scorecardId);

  return serializeObjective(created);
}

async function updateObjectiveInternal(
  actor: ScorecardActor,
  input: {
    id: string;
    name: string;
    weight: number;
  },
) {
  const existingObjective = await scorecardDatabase().objective.findUnique({
    where: {
      id: input.id,
    },
    select: {
      id: true,
      perspectiveId: true,
      weight: true,
      perspective: {
        select: {
          scorecardId: true,
        },
      },
    },
  });

  if (!existingObjective) {
    throw new ScorecardServiceError("Objective not found.", "NOT_FOUND");
  }

  await getScorecardForWrite(
    actor,
    existingObjective.perspective.scorecardId,
  );

  const name = assertValidName(input.name, "Objective name");
  const weight = Number(input.weight);

  assertPositiveWeight(weight);

  const siblings = await scorecardDatabase().objective.findMany({
    where: {
      perspectiveId: existingObjective.perspectiveId,
      NOT: {
        id: existingObjective.id,
      },
    },
    select: {
      weight: true,
    },
  });

  assertWeightTotal(sumDecimals([...siblings.map((item) => item.weight), weight]));

  const updated = await scorecardDatabase().objective.update({
    where: {
      id: existingObjective.id,
    },
    data: {
      name,
      weight,
    },
  });

  await invalidateValidationIfNeeded(existingObjective.perspective.scorecardId);

  return serializeObjective(updated);
}

async function deleteObjectiveInternal(
  actor: ScorecardActor,
  objectiveId: string,
) {
  const objective = await scorecardDatabase().objective.findUnique({
    where: {
      id: objectiveId,
    },
    select: {
      id: true,
      perspective: {
        select: {
          scorecardId: true,
        },
      },
      _count: {
        select: {
          activities: true,
        },
      },
    },
  });

  if (!objective) {
    throw new ScorecardServiceError("Objective not found.", "NOT_FOUND");
  }

  await getScorecardForWrite(actor, objective.perspective.scorecardId);

  if (objective._count.activities > 0) {
    throw new ScorecardServiceError(
      "This objective contains activities. Remove its activities before deleting the objective.",
      "CONFLICT",
    );
  }

  await scorecardDatabase().objective.delete({
    where: {
      id: objectiveId,
    },
  });

  await invalidateValidationIfNeeded(objective.perspective.scorecardId);

  return {
    success: true as const,
  };
}

/* -------------------------------------------------------------------------- */
/* ACTIVITIES                                                                 */
/* -------------------------------------------------------------------------- */

async function createActivityInternal(
  actor: ScorecardActor,
  input: {
    objectiveId: string;
    name: string;
    weight: number;
    unitOfMeasure: UnitOfMeasure;
    annualTarget: number | string;
    baseline?: number | string;
    remark?: string;
    direction?: MeasurementDirection;
    targetMetricMode?: TargetMetricMode;
    responsibleDepartmentIds: string[];
    responsibleUnitLabels?: string[];
  },
) {
  const objective = await scorecardDatabase().objective.findUnique({
    where: {
      id: input.objectiveId,
    },
    select: {
      id: true,
      perspective: {
        select: {
          scorecardId: true,
        },
      },
    },
  });

  if (!objective) {
    throw new ScorecardServiceError("Objective not found.", "NOT_FOUND");
  }

  await getScorecardForWrite(actor, objective.perspective.scorecardId);

  const name = assertValidName(input.name, "Activity name");
  const weight = Number(input.weight);
  const annualTarget = storedStructureValue(input.annualTarget, "Annual target");
  const baseline = storedStructureValue(input.baseline ?? 0, "Baseline");
  const direction = normalizeDirection(input.direction);
  const targetMetricMode = normalizeTargetMetricMode(input.targetMetricMode);

  assertPositiveWeight(weight);

  const existing = await scorecardDatabase().activity.findMany({
    where: {
      objectiveId: input.objectiveId,
    },
    select: {
      weight: true,
    },
  });

  assertWeightTotal(sumDecimals([...existing.map((item) => item.weight), weight]));

  const lastActivity = await scorecardDatabase().activity.findFirst({
    where: {
      objectiveId: input.objectiveId,
    },
    orderBy: {
      sortOrder: "desc",
    },
    select: {
      sortOrder: true,
    },
  });

  const sortOrder = (lastActivity?.sortOrder ?? -1) + 1;
  const responsibleUnitLabels = [...new Set((input.responsibleUnitLabels ?? []).map(normalizeName).filter(Boolean))];
  if (responsibleUnitLabels.length > 50 || responsibleUnitLabels.some((name) => name.length > 150)) {
    throw new ScorecardServiceError("Responsible unit labels must be 150 characters or fewer, with at most 50 labels.", "VALIDATION_ERROR");
  }
  const responsibleDepartmentIds = await getResponsibleDepartmentIds(
    input.responsibleDepartmentIds, responsibleUnitLabels,
  );

  const created = await scorecardDatabase().activity.create({
    data: {
      objectiveId: input.objectiveId,
      name,
      weight,
      unitOfMeasure: input.unitOfMeasure,
      annualTarget,
      baseline,
      direction,
      targetMetricMode,
      remark: input.remark?.trim() || null,
      sortOrder,
      responsibleUnitLabels,
      responsibleUnits: {
        create: responsibleDepartmentIds.map((departmentId) => ({
          departmentId,
        })),
      },
    },
  });

  await invalidateValidationIfNeeded(objective.perspective.scorecardId);

  return serializeActivity(created);
}

async function updateActivityInternal(
  actor: ScorecardActor,
  input: {
    id: string;
    name: string;
    weight: number;
    unitOfMeasure: UnitOfMeasure;
    annualTarget: number | string;
    baseline?: number | string;
    remark?: string;
    direction?: MeasurementDirection;
    targetMetricMode?: TargetMetricMode;
    responsibleDepartmentIds: string[];
    responsibleUnitLabels?: string[];
  },
) {
  const existingActivity = await scorecardDatabase().activity.findUnique({
    where: {
      id: input.id,
    },
    select: {
      id: true,
      objectiveId: true,
      weight: true,
      responsibleUnitLabels: true,
      targetMetricMode: true,
      _count: { select: { monthlyPlans: true, monthlyActuals: true } },
      objective: {
        select: {
          perspective: {
            select: {
              scorecardId: true,
            },
          },
        },
      },
    },
  });

  if (!existingActivity) {
    throw new ScorecardServiceError("Activity not found.", "NOT_FOUND");
  }

  await getScorecardForWrite(
    actor,
    existingActivity.objective.perspective.scorecardId,
  );

  const name = assertValidName(input.name, "Activity name");
  const weight = Number(input.weight);
  const annualTarget = storedStructureValue(input.annualTarget, "Annual target");
  const baseline = storedStructureValue(input.baseline ?? 0, "Baseline");
  const direction = normalizeDirection(input.direction);
  const targetMetricMode = normalizeTargetMetricMode(input.targetMetricMode ?? existingActivity.targetMetricMode);
  if (targetMetricMode !== existingActivity.targetMetricMode && (existingActivity._count.monthlyPlans || existingActivity._count.monthlyActuals)) {
    throw new ScorecardServiceError("The target metric method cannot change after monthly data has been saved. Create a new activity with the required method to preserve existing results.", "CONFLICT");
  }

  assertPositiveWeight(weight);

  const siblings = await scorecardDatabase().activity.findMany({
    where: {
      objectiveId: existingActivity.objectiveId,
      NOT: {
        id: existingActivity.id,
      },
    },
    select: {
      weight: true,
    },
  });

  assertWeightTotal(sumDecimals([...siblings.map((item) => item.weight), weight]));
  const responsibleUnitLabels = [...new Set((input.responsibleUnitLabels ?? existingActivity.responsibleUnitLabels).map(normalizeName).filter(Boolean))];
  if (responsibleUnitLabels.length > 50 || responsibleUnitLabels.some((name) => name.length > 150)) {
    throw new ScorecardServiceError("Responsible unit labels must be 150 characters or fewer, with at most 50 labels.", "VALIDATION_ERROR");
  }
  const responsibleDepartmentIds = await getResponsibleDepartmentIds(
    input.responsibleDepartmentIds, responsibleUnitLabels,
  );

  const updated = await scorecardDatabase().activity.update({
    where: {
      id: existingActivity.id,
    },
    data: {
      name,
      weight,
      unitOfMeasure: input.unitOfMeasure,
      annualTarget,
      baseline,
      direction,
      targetMetricMode,
      remark: input.remark?.trim() || null,
      responsibleUnitLabels,
      responsibleUnits: {
        deleteMany: {},
        create: responsibleDepartmentIds.map((departmentId) => ({
          departmentId,
        })),
      },
    },
  });

  await invalidateValidationIfNeeded(
    existingActivity.objective.perspective.scorecardId,
  );

  return serializeActivity(updated);
}

async function deleteActivityInternal(
  actor: ScorecardActor,
  activityId: string,
) {
  const activity = await scorecardDatabase().activity.findUnique({
    where: {
      id: activityId,
    },
    select: {
      id: true,
      objective: {
        select: {
          perspective: {
            select: {
              scorecardId: true,
            },
          },
        },
      },
      _count: {
        select: {
          monthlyPlans: true,
          monthlyActuals: true,
        },
      },
    },
  });

  if (!activity) {
    throw new ScorecardServiceError("Activity not found.", "NOT_FOUND");
  }

  await getScorecardForWrite(
    actor,
    activity.objective.perspective.scorecardId,
  );

  if (activity._count.monthlyPlans > 0 || activity._count.monthlyActuals > 0) {
    throw new ScorecardServiceError(
      "This activity has monthly planning or actual data and cannot be deleted.",
      "CONFLICT",
    );
  }

  await scorecardDatabase().activity.delete({
    where: {
      id: activityId,
    },
  });

  await invalidateValidationIfNeeded(
    activity.objective.perspective.scorecardId,
  );

  return {
    success: true as const,
  };
}

export function createPerspective(...args: Parameters<typeof createPerspectiveInternal>) {
  return withScorecardWrite(() => createPerspectiveInternal(...args));
}

export function updatePerspective(...args: Parameters<typeof updatePerspectiveInternal>) {
  return withScorecardWrite(() => updatePerspectiveInternal(...args));
}

export function deletePerspective(...args: Parameters<typeof deletePerspectiveInternal>) {
  return withScorecardWrite(() => deletePerspectiveInternal(...args));
}

export function createObjective(...args: Parameters<typeof createObjectiveInternal>) {
  return withScorecardWrite(() => createObjectiveInternal(...args));
}

export function updateObjective(...args: Parameters<typeof updateObjectiveInternal>) {
  return withScorecardWrite(() => updateObjectiveInternal(...args));
}

export function deleteObjective(...args: Parameters<typeof deleteObjectiveInternal>) {
  return withScorecardWrite(() => deleteObjectiveInternal(...args));
}

export function createActivity(...args: Parameters<typeof createActivityInternal>) {
  return withScorecardWrite(() => createActivityInternal(...args));
}

export function updateActivity(...args: Parameters<typeof updateActivityInternal>) {
  return withScorecardWrite(() => updateActivityInternal(...args));
}

export function deleteActivity(...args: Parameters<typeof deleteActivityInternal>) {
  return withScorecardWrite(() => deleteActivityInternal(...args));
}
