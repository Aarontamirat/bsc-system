import type { ReviewKind, ReviewStatus } from "@/generated/prisma/client";

/**
 * Review workflow vocabulary.
 *
 * Dependency-free (the Prisma imports are type-only and erased) so the
 * scorecard page, the data-entry workspace and the dashboard can describe a
 * review state without pulling a database client into the browser bundle.
 */

export const REVIEW_STATUSES = [
  "DRAFT",
  "SUBMITTED",
  "APPROVED",
  "REJECTED",
] as const satisfies readonly ReviewStatus[];

export type { ReviewStatus, ReviewKind };

export type ReviewStatusDefinition = {
  value: ReviewStatus;
  label: string;
  description: string;
  /** True when the record may still be edited in this state. */
  editable: boolean;
  /** Tailwind classes for a consistent badge. */
  badgeClassName: string;
};

export const REVIEW_STATUS_DEFINITIONS: Record<
  ReviewStatus,
  ReviewStatusDefinition
> = {
  DRAFT: {
    value: "DRAFT",
    label: "Draft",
    description:
      "Editable. Submit it when it is ready for review by the parent department.",
    editable: true,
    badgeClassName:
      "border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300",
  },
  SUBMITTED: {
    value: "SUBMITTED",
    label: "Awaiting review",
    description:
      "Locked while the reviewer examines the submitted version. It cannot change until it is approved or returned.",
    editable: false,
    badgeClassName:
      "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200",
  },
  APPROVED: {
    value: "APPROVED",
    label: "Approved",
    description:
      "Reviewed and approved. Locked for ordinary editing; a global administrator can reopen it, with an audit record.",
    editable: false,
    badgeClassName:
      "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  },
  REJECTED: {
    value: "REJECTED",
    label: "Returned",
    description:
      "Returned for revision. The reviewer's comment explains what must change; the record is editable again.",
    editable: true,
    badgeClassName:
      "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-200",
  },
};

export function isReviewStatus(value: unknown): value is ReviewStatus {
  return (
    typeof value === "string" &&
    (REVIEW_STATUSES as readonly string[]).includes(value)
  );
}

export function reviewStatusLabel(status: ReviewStatus): string {
  return REVIEW_STATUS_DEFINITIONS[status].label;
}

export function isEditableReviewStatus(status: ReviewStatus): boolean {
  return REVIEW_STATUS_DEFINITIONS[status].editable;
}

/** True while a submitted version is frozen and awaiting a decision. */
export function isAwaitingReview(status: ReviewStatus): boolean {
  return status === "SUBMITTED";
}

export const REVIEW_KINDS = ["STRUCTURE", "PLANS"] as const satisfies
  readonly ReviewKind[];

export const REVIEW_KIND_LABELS: Record<ReviewKind, string> = {
  STRUCTURE: "Scorecard structure",
  PLANS: "Monthly plans",
};

/** The status a decision would move a submission to. */
export type ReviewDecision = "APPROVE" | "REJECT";

export const REVIEW_DECISIONS = ["APPROVE", "REJECT"] as const;

export function isReviewDecision(value: unknown): value is ReviewDecision {
  return (
    typeof value === "string" &&
    (REVIEW_DECISIONS as readonly string[]).includes(value)
  );
}
