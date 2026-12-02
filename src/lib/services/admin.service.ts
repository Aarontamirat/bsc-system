import "server-only";

import bcrypt from "bcrypt";

import { UserRole } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  ScorecardServiceError,
  type ScorecardActor,
} from "@/lib/services/scorecard.service";
import {
  assertValidDepartmentParent,
  resolveDepartmentScope,
} from "@/lib/department-scope";
import { isAdministrationDepartmentName } from "@/lib/administration";
import { defaultHomeGrant, DEPARTMENT_PERMISSIONS, type DepartmentAccessGrant } from "@/lib/department-permissions";

export type DepartmentInput = {
  name: string;
  description?: string;
  /**
   * Optional organisational parent, for supervision and visibility only.
   *
   * On update, `undefined` means "leave the current parent alone" — an actor
   * who is not allowed to re-parent must not accidentally detach a department
   * simply by not submitting the field.
   */
  parentId?: string | null;
};

export type UserInput = {
  username: string;
  role: UserRole;
  departmentId: string;
  isActive: boolean;
  password?: string;
};

function normalizeName(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function normalizeUsername(value: string): string {
  return value.trim().toLowerCase();
}

function assertAdministrator(actor: ScorecardActor): void {
  if (actor.role !== UserRole.ADMIN) {
    throw new ScorecardServiceError(
      "Administrator privileges are required for this operation.",
      "FORBIDDEN",
    );
  }
}

function assertDepartmentScope(
  actor: ScorecardActor,
  departmentId: string,
): void {
  assertAdministrator(actor);

  if (
    !actor.canAdministerAllDepartments &&
    actor.departmentId !== departmentId
  ) {
    throw new ScorecardServiceError(
      "Department administrators can manage only their own department.",
      "FORBIDDEN",
    );
  }
}

function assertGlobalAdministration(actor: ScorecardActor): void {
  assertAdministrator(actor);

  if (!actor.canAdministerAllDepartments) {
    throw new ScorecardServiceError(
      "Only Administration department administrators can create departments.",
      "FORBIDDEN",
    );
  }
}

function assertPassword(password: string): void {
  if (password.length < 12) {
    throw new ScorecardServiceError(
      "Passwords must contain at least 12 characters.",
      "VALIDATION_ERROR",
    );
  }
}

async function getActiveDepartment(departmentId: string) {
  const department = await prisma.department.findFirst({
    where: { id: departmentId, isActive: true },
    select: { id: true },
  });

  if (!department) {
    throw new ScorecardServiceError(
      "Select an active department.",
      "VALIDATION_ERROR",
    );
  }

  return department;
}

/**
 * Departments an administrator may see in the administration screens.
 *
 * A company-wide Administration administrator sees every department. Any other
 * administrator sees their own department plus its descendants, recursively —
 * the descendants are marked read-only because supervision is not ownership.
 */
export async function listDepartments(actor: ScorecardActor) {
  assertAdministrator(actor);

  const scope = await resolveDepartmentScope(actor);

  if (scope.viewableDepartmentIds.length === 0) {
    return [];
  }

  const departments = await prisma.department.findMany({
    where: { id: { in: scope.viewableDepartmentIds } },
    orderBy: { name: "asc" },
    include: {
      parent: { select: { id: true, name: true } },
      _count: {
        select: {
          users: true,
          scorecards: true,
          responsibleActivities: true,
          children: true,
        },
      },
    },
  });

  const writable = new Set(scope.writableDepartmentIds);

  return departments.map((department) => ({
    ...department,
    canManage: writable.has(department.id),
  }));
}

/** Every department, used to populate parent selectors. */
export async function listDepartmentOptions(actor: ScorecardActor) {
  assertAdministrator(actor);

  return prisma.department.findMany({
    where: actor.canAdministerAllDepartments ? undefined : { id: actor.departmentId },
    select: { id: true, name: true, isActive: true, parentId: true },
    orderBy: { name: "asc" },
  });
}

/**
 * Re-parenting and parent selection are company-wide operations: a department
 * administrator must not be able to reshape the organization chart, which
 * would silently change what other administrators can see.
 */
async function resolveParentId(
  actor: ScorecardActor,
  parentId: string | null | undefined,
): Promise<string | null> {
  const normalized = parentId?.trim() ? parentId.trim() : null;

  if (normalized === null) {
    return null;
  }

  if (!actor.canAdministerAllDepartments) {
    throw new ScorecardServiceError(
      "Only Administration department administrators can change where a department sits in the organization.",
      "FORBIDDEN",
    );
  }

  const parent = await prisma.department.findUnique({
    where: { id: normalized },
    select: { id: true, isActive: true },
  });

  if (!parent) {
    throw new ScorecardServiceError(
      "The selected parent department does not exist.",
      "VALIDATION_ERROR",
    );
  }

  return normalized;
}

export async function createDepartment(
  actor: ScorecardActor,
  input: DepartmentInput,
) {
  assertGlobalAdministration(actor);
  const name = normalizeName(input.name);

  if (!name) {
    throw new ScorecardServiceError(
      "Department name is required.",
      "VALIDATION_ERROR",
    );
  }

  const parentId = await resolveParentId(actor, input.parentId);

  const duplicate = await prisma.department.findFirst({
    where: { name: { equals: name, mode: "insensitive" } },
    select: { id: true },
  });

  if (duplicate) {
    throw new ScorecardServiceError(
      "A department with this name already exists.",
      "CONFLICT",
    );
  }

  return prisma.department.create({
    data: {
      name,
      description: input.description?.trim() || null,
      isActive: true,
      parentId,
      userAccess: { create: { userId: actor.userId, canView: true, canCreate: true, canEdit: true, canDelete: true, canReview: true } },
    },
  });
}

export async function updateDepartment(
  actor: ScorecardActor,
  departmentId: string,
  input: DepartmentInput & { isActive: boolean },
) {
  const department = await prisma.department.findUnique({
    where: { id: departmentId },
    select: { id: true, name: true, parentId: true },
  });

  if (!department) {
    throw new ScorecardServiceError("Department not found.", "NOT_FOUND");
  }

  assertDepartmentScope(actor, department.id);
  const name = normalizeName(input.name);

  if (!name) {
    throw new ScorecardServiceError(
      "Department name is required.",
      "VALIDATION_ERROR",
    );
  }

  if (isAdministrationDepartmentName(department.name)) {
    if (!isAdministrationDepartmentName(name) || !input.isActive) {
      throw new ScorecardServiceError(
        "The Administration department must remain active and keep its name.",
        "CONFLICT",
      );
    }
  }

  const duplicate = await prisma.department.findFirst({
    where: {
      name: { equals: name, mode: "insensitive" },
      NOT: { id: department.id },
    },
    select: { id: true },
  });

  if (duplicate) {
    throw new ScorecardServiceError(
      "Another department already uses this name.",
      "CONFLICT",
    );
  }

  // Deactivating a department that still has active children would leave them
  // reachable only through a hidden parent, so it is refused explicitly.
  if (!input.isActive) {
    const activeChildren = await prisma.department.count({
      where: { parentId: department.id, isActive: true },
    });

    if (activeChildren > 0) {
      throw new ScorecardServiceError(
        "This department still has active sub-departments. Move or deactivate them first.",
        "CONFLICT",
      );
    }
  }

  const parentChangeRequested = input.parentId !== undefined;
  let parentId: string | null = department.parentId;

  if (parentChangeRequested) {
    parentId = await resolveParentId(actor, input.parentId);
  }

  if (isAdministrationDepartmentName(name) && parentId !== null) {
    throw new ScorecardServiceError(
      "The Administration department is the top of the hierarchy and cannot report to another department.",
      "VALIDATION_ERROR",
    );
  }

  if (parentChangeRequested) {
    await assertValidDepartmentParent(department.id, parentId);
  }

  return prisma.department.update({
    where: { id: departmentId },
    data: {
      name,
      description: input.description?.trim() || null,
      isActive: input.isActive,
      ...(parentChangeRequested ? { parentId } : {}),
    },
  });
}

export async function deleteDepartment(
  actor: ScorecardActor,
  departmentId: string,
) {
  const department = await prisma.department.findUnique({
    where: { id: departmentId },
    include: {
      _count: {
        select: {
          users: true,
          scorecards: true,
          responsibleActivities: true,
          children: true,
        },
      },
    },
  });

  if (!department) {
    throw new ScorecardServiceError("Department not found.", "NOT_FOUND");
  }

  assertDepartmentScope(actor, department.id);

  if (isAdministrationDepartmentName(department.name)) {
    throw new ScorecardServiceError(
      "The Administration department cannot be deleted.",
      "CONFLICT",
    );
  }

  if (
    department._count.users > 0 ||
    department._count.scorecards > 0 ||
    department._count.responsibleActivities > 0
  ) {
    throw new ScorecardServiceError(
      "This department is referenced by users, scorecards, or activities. Deactivate it instead of deleting history.",
      "CONFLICT",
    );
  }

  if (department._count.children > 0) {
    throw new ScorecardServiceError(
      "This department still has sub-departments. Move them to another parent first.",
      "CONFLICT",
    );
  }

  await prisma.department.delete({ where: { id: departmentId } });
}

export async function listUsers(actor: ScorecardActor) {
  // Non-admins only get their own profile
  if (actor.role !== UserRole.ADMIN) {
    return prisma.user.findMany({
      where: { id: actor.userId },
      orderBy: { username: "asc" },
      select: {
        id: true,
        username: true,
        role: true,
        departmentId: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
        department: { select: { name: true } },
        departmentAccess: { include: { department: { select: { name: true } } }, orderBy: { department: { name: "asc" } } },
      },
    });
  }

  // Admins get department-scoped or global user list
  return prisma.user.findMany({
    where: actor.canAdministerAllDepartments
      ? undefined
      : { departmentId: actor.departmentId },
    orderBy: { username: "asc" },
    select: {
      id: true,
      username: true,
      role: true,
      departmentId: true,
      isActive: true,
      createdAt: true,
      updatedAt: true,
      department: { select: { name: true } },
      departmentAccess: { include: { department: { select: { name: true } } }, orderBy: { department: { name: "asc" } } },
    },
  });
}

async function assertCanChangeAdminState(
  existing: {
    id: string;
    departmentId: string;
    role: UserRole;
    isActive: boolean;
  },
  input: UserInput,
): Promise<void> {
  const remainsActiveAdminInDepartment =
    input.departmentId === existing.departmentId &&
    input.role === UserRole.ADMIN &&
    input.isActive;

  if (
    existing.role !== UserRole.ADMIN ||
    !existing.isActive ||
    remainsActiveAdminInDepartment
  ) {
    return;
  }

  const otherActiveAdminCount = await prisma.user.count({
    where: {
      departmentId: existing.departmentId,
      role: UserRole.ADMIN,
      isActive: true,
      NOT: { id: existing.id },
    },
  });

  if (otherActiveAdminCount === 0) {
    throw new ScorecardServiceError(
      "At least one active administrator must remain in this department.",
      "CONFLICT",
    );
  }
}

export async function createUser(actor: ScorecardActor, input: UserInput) {
  assertDepartmentScope(actor, input.departmentId);
  const username = normalizeUsername(input.username);
  const password = input.password ?? "";

  if (!username) {
    throw new ScorecardServiceError(
      "Username is required.",
      "VALIDATION_ERROR",
    );
  }

  assertPassword(password);
  await getActiveDepartment(input.departmentId);
  const passwordHash = await bcrypt.hash(password, 12);
  const homeGrant = defaultHomeGrant(input.departmentId);
  if (!actor.canAdministerAllDepartments) {
    const scope = await resolveDepartmentScope(actor);
    homeGrant.canView = scope.viewableDepartmentIds.includes(input.departmentId);
    homeGrant.canCreate = scope.creatableDepartmentIds.includes(input.departmentId);
    homeGrant.canEdit = scope.writableDepartmentIds.includes(input.departmentId);
  }

  return prisma.user.create({
    data: {
      username,
      passwordHash,
      role: input.role,
      departmentId: input.departmentId,
      isActive: input.isActive,
      departmentAccess: { create: homeGrant },
    },
    select: { id: true },
  });
}

/** Only global account administrators may assign data rights; grants never propagate. */
export async function setUserDepartmentAccess(actor: ScorecardActor, userId: string, grants: DepartmentAccessGrant[]) {
  assertGlobalAdministration(actor);
  if (!Array.isArray(grants) || grants.length > 1000) throw new ScorecardServiceError("Invalid department access settings.", "VALIDATION_ERROR");
  const departmentIds = new Set<string>();
  for (const grant of grants) {
    if (!grant.departmentId || departmentIds.has(grant.departmentId) || DEPARTMENT_PERMISSIONS.some((key) => typeof grant[key] !== "boolean")) throw new ScorecardServiceError("Invalid or duplicate department grant.", "VALIDATION_ERROR");
    if (!grant.canView && DEPARTMENT_PERMISSIONS.some((key) => key !== "canView" && grant[key])) throw new ScorecardServiceError("View access is required for create, edit, delete and review rights.", "VALIDATION_ERROR");
    departmentIds.add(grant.departmentId);
  }
  const departments = await prisma.department.count({ where: { id: { in: [...departmentIds] } } });
  if (departments !== departmentIds.size) throw new ScorecardServiceError("One or more departments no longer exist.", "VALIDATION_ERROR");
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true, departmentAccess: true } });
    if (!user) throw new ScorecardServiceError("User not found.", "NOT_FOUND");
    await tx.user.update({ where: { id: userId }, data: { updatedAt: new Date() } });
    await tx.userDepartmentAccess.deleteMany({ where: { userId } });
    const enabled = grants.filter((grant) => grant.canView).map(({ departmentId, canView, canCreate, canEdit, canDelete, canReview }) => ({ departmentId, canView, canCreate, canEdit, canDelete, canReview }));
    if (enabled.length) await tx.userDepartmentAccess.createMany({ data: enabled.map((grant) => ({ ...grant, userId })) });
    await tx.auditLog.create({ data: { actorId: actor.userId, action: "DEPARTMENT_ACCESS_UPDATED", entityType: "User", entityId: userId, details: { before: user.departmentAccess.map(({ departmentId, canView, canCreate, canEdit, canDelete, canReview }) => ({ departmentId, canView, canCreate, canEdit, canDelete, canReview })), after: enabled } } });
    return { id: userId };
  });
}

export async function updateUser(
  actor: ScorecardActor,
  userId: string,
  input: UserInput,
) {
  const existing = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      departmentId: true,
      role: true,
      isActive: true,
    },
  });

  if (!existing) {
    throw new ScorecardServiceError("User not found.", "NOT_FOUND");
  }

  const isAdmin = actor.role === UserRole.ADMIN;

  if (isAdmin) {
    // Admin checks
    assertDepartmentScope(actor, existing.departmentId);
    assertDepartmentScope(actor, input.departmentId);
    await getActiveDepartment(input.departmentId);
    await assertCanChangeAdminState(existing, input);
  } else {
    // Non-admin check: only update own account
    if (actor.userId !== userId) {
      throw new ScorecardServiceError(
        "You are only authorized to update your own account details.",
        "FORBIDDEN",
      );
    }
  }

  const username = normalizeUsername(input.username);
  if (!username) {
    throw new ScorecardServiceError(
      "Username is required.",
      "VALIDATION_ERROR",
    );
  }

  // Prevent non-admins from changing role, departmentId, or active state even if form payloads are tampered
  const finalRole = isAdmin ? input.role : existing.role;
  const finalDepartmentId = isAdmin
    ? input.departmentId
    : existing.departmentId;
  const finalIsActive = isAdmin ? input.isActive : existing.isActive;

  const data: {
    username: string;
    role: UserRole;
    departmentId: string;
    isActive: boolean;
    passwordHash?: string;
  } = {
    username,
    role: finalRole,
    departmentId: finalDepartmentId,
    isActive: finalIsActive,
  };

  if (input.password) {
    assertPassword(input.password);
    data.passwordHash = await bcrypt.hash(input.password, 12);
  }

  return prisma.user.update({
    where: { id: userId },
    data,
    select: { id: true },
  });
}
