import type { UserRole } from "@/generated/prisma/client";

/**
 * Shared domain error and actor types.
 *
 * These live outside any service module so that low-level helpers
 * (department scoping, calculations adapters, the Excel importer) can use them
 * without importing a service and creating an import cycle.
 */

export type ScorecardActor = {
  userId: string;
  role: UserRole;
  departmentId: string;
  canAdministerAllDepartments: boolean;
};

export type ScorecardServiceErrorCode =
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "VALIDATION_ERROR";

export class ScorecardServiceError extends Error {
  constructor(
    message: string,
    public readonly code: ScorecardServiceErrorCode,
  ) {
    super(message);
    this.name = "ScorecardServiceError";
  }
}
