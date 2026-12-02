import "server-only";

import { prisma } from "@/lib/prisma";
import {
  ScorecardServiceError,
  type ScorecardActor,
} from "@/lib/services/scorecard-errors";
import {
  scopeFromGrants,
  type DepartmentScope,
} from "@/lib/department-permissions";

export { isAdministrationDepartmentName } from "@/lib/administration";
export type { DepartmentScope } from "@/lib/department-permissions";

/** Resolve fresh grants on every request; hierarchy and roles never widen data access. */
export async function resolveDepartmentScope(
  actor: ScorecardActor,
): Promise<DepartmentScope> {
  const user = await prisma.user.findFirst({
    where: { id: actor.userId, isActive: true },
    select: { departmentAccess: true },
  });
  return scopeFromGrants(actor, user?.departmentAccess ?? []);
}

export function assertCanViewDepartment(
  scope: DepartmentScope,
  departmentId: string,
  message = "You do not have access to this department.",
): void {
  if (!scope.viewableDepartmentIds.includes(departmentId))
    throw new ScorecardServiceError(message, "FORBIDDEN");
}

export function canEditDepartment(
  scope: DepartmentScope,
  departmentId: string,
): boolean {
  return (
    scope.viewableDepartmentIds.includes(departmentId) &&
    scope.writableDepartmentIds.includes(departmentId)
  );
}

export function assertCanEditDepartment(
  scope: DepartmentScope,
  departmentId: string,
  message = "You do not have edit access to this department.",
): void {
  if (!canEditDepartment(scope, departmentId))
    throw new ScorecardServiceError(message, "FORBIDDEN");
}

export function assertCanCreateDepartmentScorecard(
  scope: DepartmentScope,
  departmentId: string,
): void {
  assertCanViewDepartment(scope, departmentId);
  if (!scope.creatableDepartmentIds.includes(departmentId))
    throw new ScorecardServiceError(
      "You do not have permission to create scorecards in this department.",
      "FORBIDDEN",
    );
}

export function assertCanDeleteDepartmentScorecard(
  scope: DepartmentScope,
  departmentId: string,
): void {
  assertCanViewDepartment(scope, departmentId);
  if (!scope.deletableDepartmentIds.includes(departmentId))
    throw new ScorecardServiceError(
      "You do not have permission to delete scorecards in this department.",
      "FORBIDDEN",
    );
}

export function canEditScorecardStructure(
  scope: DepartmentScope,
  scorecard: { departmentId: string; validatedAt: Date | null },
): boolean {
  return canEditDepartment(scope, scorecard.departmentId);
}

export function assertCanEditScorecardStructure(
  scope: DepartmentScope,
  scorecard: { departmentId: string; validatedAt: Date | null },
): void {
  if (!canEditScorecardStructure(scope, scorecard))
    throw new ScorecardServiceError(
      "You do not have permission to change this scorecard's structure.",
      "FORBIDDEN",
    );
}

/** Descendants are used only for hierarchy validation, never for user access. */
export async function getDescendantDepartmentIds(
  departmentId: string,
  includeSelf = true,
): Promise<string[]> {
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    WITH RECURSIVE department_tree AS (
      SELECT id, "parentId", ARRAY[id] AS path FROM departments WHERE id = ${departmentId}
      UNION ALL
      SELECT child.id, child."parentId", tree.path || child.id
      FROM departments child JOIN department_tree tree ON child."parentId" = tree.id
      WHERE NOT child.id = ANY(tree.path)
    ) SELECT id FROM department_tree
  `;
  const ids = rows.map((row) => row.id);
  return includeSelf
    ? ids.length
      ? ids
      : [departmentId]
    : ids.filter((id) => id !== departmentId);
}

export async function assertValidDepartmentParent(
  departmentId: string,
  parentId: string | null,
): Promise<void> {
  if (!parentId) return;
  if (parentId === departmentId)
    throw new ScorecardServiceError(
      "A department cannot be its own parent.",
      "VALIDATION_ERROR",
    );
  const parent = await prisma.department.findUnique({
    where: { id: parentId },
    select: { id: true },
  });
  if (!parent)
    throw new ScorecardServiceError(
      "Parent department not found.",
      "NOT_FOUND",
    );
  if ((await getDescendantDepartmentIds(departmentId)).includes(parentId))
    throw new ScorecardServiceError(
      "That parent would create a cycle in the department hierarchy.",
      "VALIDATION_ERROR",
    );
}
