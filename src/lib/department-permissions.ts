import type { UserRole } from "@/generated/prisma/client";

export const DEPARTMENT_PERMISSIONS = [
  "canView",
  "canCreate",
  "canEdit",
  "canDelete",
  "canReview",
] as const;
export type DepartmentPermission = (typeof DEPARTMENT_PERMISSIONS)[number];
export type DepartmentAccessGrant = {
  departmentId: string;
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canReview: boolean;
};

export type DepartmentScope = {
  /** Account administration privilege; data access still requires a grant. */
  isGlobalAdministrator: boolean;
  role: UserRole;
  homeDepartmentId: string;
  viewableDepartmentIds: string[];
  writableDepartmentIds: string[];
  creatableDepartmentIds: string[];
  deletableDepartmentIds: string[];
  reviewableDepartmentIds: string[];
};

export function scopeFromGrants(
  actor: {
    role: UserRole;
    departmentId: string;
    canAdministerAllDepartments: boolean;
  },
  grants: readonly DepartmentAccessGrant[],
): DepartmentScope {
  const ids = (permission: DepartmentPermission) => [
    ...new Set(
      grants
        .filter((grant) => grant.canView && grant[permission])
        .map((grant) => grant.departmentId),
    ),
  ];
  return {
    isGlobalAdministrator: actor.canAdministerAllDepartments,
    role: actor.role,
    homeDepartmentId: actor.departmentId,
    viewableDepartmentIds: ids("canView"),
    writableDepartmentIds: ids("canEdit"),
    creatableDepartmentIds: ids("canCreate"),
    deletableDepartmentIds: ids("canDelete"),
    reviewableDepartmentIds: ids("canReview"),
  };
}

export function defaultHomeGrant(departmentId: string): DepartmentAccessGrant {
  return {
    departmentId,
    canView: true,
    canCreate: true,
    canEdit: true,
    canDelete: false,
    canReview: false,
  };
}
