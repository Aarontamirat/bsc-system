import "server-only";
import type { Prisma } from "@/generated/prisma/client";

import { prisma } from "@/lib/prisma";
import { lockScorecard, scorecardDatabase, withScorecardWrite } from "./scorecard-write";
import { type ReviewKind, type ReviewStatus } from "@/generated/prisma/client";
import {
  assertCanEditDepartment,
  assertCanViewDepartment,
  canEditScorecardStructure,
  resolveDepartmentScope,
} from "@/lib/department-scope";
import {
  ScorecardServiceError,
  type ScorecardActor,
} from "@/lib/services/scorecard-errors";
import type { ReviewDecision } from "@/lib/review";

/**
 * Review workflow.
 *
 * A scorecard has two independently reviewed artefacts: its structure and its
 * monthly plans. Each moves DRAFT -> SUBMITTED -> APPROVED | REJECTED. The
 * submitted version is frozen until a decision is recorded, and every
 * transition is appended to `ReviewEvent` so a rejection can never be erased by
 * a later edit.
 *
 * The immediate parent remains recorded as reporting context. Active accounts
 * with explicit View and Review grants receive notifications and may decide
 * submissions, independently of home department or account role.
 */

type Tx = import("@/generated/prisma/client").Prisma.TransactionClient;

async function loadActorName(actor: ScorecardActor): Promise<string | null> {
  const user = await scorecardDatabase().user.findUnique({
    where: { id: actor.userId },
    select: { username: true },
  });

  return user?.username ?? null;
}

/**
 * Audit helper shared with the monthly-data service. Writes are best-effort in
 * the sense that they must never be skipped: a privileged correction without a
 * trail is a defect, so the caller awaits this inside its own transaction.
 */
export async function recordAudit(
  client: Tx | typeof prisma,
  entry: {
    actor: ScorecardActor;
    actorName?: string | null;
    action: string;
    entityType: string;
    entityId: string;
    details?: unknown;
  },
): Promise<void> {
  await client.auditLog.create({
    data: {
      actorId: entry.actor.userId,
      actorName: entry.actorName ?? null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      details:
        entry.details === undefined
          ? undefined
          : JSON.parse(JSON.stringify(entry.details)),
    },
  });
}

/**
 * The immediate parent department. Root departments route to global admins;
 * a parent without active reviewers is never skipped.
 */
export async function resolveReviewerDepartmentId(
  departmentId: string,
): Promise<string | null> {
  const department = await scorecardDatabase().department.findUnique({
    where: { id: departmentId },
    select: { parentId: true },
  });
  return department?.parentId ?? null;
}

/**
 * Resolves where a submission for this department goes, and who is notified.
 * Returned explicitly so the scorecard can record the routed department and the
 * UI can explain who is reviewing it.
 */
export async function resolveReviewRecipients(departmentId: string): Promise<{
  reviewerDepartmentId: string | null;
  recipientIds: string[];
}> {
  const reviewerDepartmentId = await resolveReviewerDepartmentId(departmentId);

  const admins = await scorecardDatabase().user.findMany({
    where: {
      isActive: true,
      department: { isActive: true },
      departmentAccess: { some: { departmentId, canView: true, canReview: true } },
    },
    select: { id: true },
  });

  return {
    reviewerDepartmentId,
    recipientIds: admins.map((admin) => admin.id),
  };
}

/**
 * Whether an actor may decide a submission routed to a particular reviewer.
 *
 * Exported so the permission suite can prove the rules without a database: a
 * client cannot choose its reviewer, a department administrator cannot decide a
 * submission routed elsewhere, and separation of duties prevents self-approval
 * except for the company-wide administrator who has no one above them.
 */
export function assertCanReviewSubmission(
  actor: ScorecardActor,
  scope: Awaited<ReturnType<typeof resolveDepartmentScope>>,
  scorecard: { departmentId: string; reviewerDepartmentId: string | null; submittedByUserId: string | null },
  kind: ReviewKind,
): void {
  assertCanViewDepartment(scope, scorecard.departmentId);
  if (!scope.reviewableDepartmentIds.includes(scorecard.departmentId)) {
    throw new ScorecardServiceError(
      `You do not have permission to review ${kind === "STRUCTURE" ? "structures" : "plans"} for this department.`,
      "FORBIDDEN",
    );
  }

  // Separation of duties: a departmental reviewer cannot approve their own
  // submission. A global administrator is exempt (otherwise a single-admin
  // installation could never complete a review), and that exception is
  // recorded in the audit trail like every other privileged action.
  if (!scope.isGlobalAdministrator && scorecard.submittedByUserId === actor.userId) {
    throw new ScorecardServiceError(
      "You cannot review your own submission. A different reviewer must decide it.",
      "FORBIDDEN",
    );
  }
}

async function appendEvent(
  tx: Tx,
  input: {
    scorecardId: string;
    kind: ReviewKind;
    fromStatus: ReviewStatus;
    toStatus: ReviewStatus;
    comment: string | null;
    actor: ScorecardActor;
    actorName: string | null;
  },
): Promise<void> {
  await tx.reviewEvent.create({
    data: {
      scorecardId: input.scorecardId,
      kind: input.kind,
      fromStatus: input.fromStatus,
      toStatus: input.toStatus,
      comment: input.comment,
      actorId: input.actor.userId,
      actorName: input.actorName,
    },
  });
}

async function notifyUsers(
  tx: Tx,
  input: {
    userIds: readonly string[];
    kind:
      | "STRUCTURE_REVIEW_REQUESTED"
      | "STRUCTURE_APPROVED"
      | "STRUCTURE_REJECTED"
      | "PLANS_REVIEW_REQUESTED"
      | "PLANS_APPROVED"
      | "PLANS_REJECTED";
    title: string;
    body: string;
    link: string;
    dedupeKey: string;
  },
): Promise<void> {
  if (input.userIds.length === 0) {
    return;
  }

  await tx.notification.createMany({
    data: input.userIds.map((userId) => ({
      userId,
      kind: input.kind,
      title: input.title,
      body: input.body,
      link: input.link,
      dedupeKey: `${input.dedupeKey}:${userId}`,
    })),
    skipDuplicates: true,
  });
}

function structureLink(scorecardId: string): string {
  return `/scorecards/${scorecardId}`;
}

function plansLink(scorecardId: string): string {
  return `/scorecards/${scorecardId}#plan-review`;
}

export type SubmissionResult = {
  status: ReviewStatus;
  reviewerDepartmentId: string | null;
  notifiedReviewers: number;
};

async function submitStructureForReviewInternal(
  actor: ScorecardActor,
  scorecardId: string,
): Promise<SubmissionResult> {
  const scope = await resolveDepartmentScope(actor);

  await lockScorecard(scorecardDatabase(), scorecardId);
  const scorecard = await scorecardDatabase().scorecard.findUnique({
    where: { id: scorecardId },
    select: {
      id: true,
      departmentId: true,
      year: true,
      status: true,
      validatedAt: true,
      department: { select: { name: true } },
      _count: { select: { perspectives: true } },
    },
  });

  if (!scorecard) {
    throw new ScorecardServiceError("Scorecard not found.", "NOT_FOUND");
  }

  if (!canEditScorecardStructure(scope, scorecard)) {
    throw new ScorecardServiceError(
      "You do not have permission to submit this scorecard for review.",
      "FORBIDDEN",
    );
  }

  if (scorecard.status === "SUBMITTED") {
    throw new ScorecardServiceError(
      "This structure is already awaiting review.",
      "CONFLICT",
    );
  }

  if (scorecard.status === "APPROVED") {
    throw new ScorecardServiceError(
      "This structure has already been approved. A global administrator must reopen it before it can be submitted again.",
      "CONFLICT",
    );
  }

  if (scorecard.validatedAt === null) {
    throw new ScorecardServiceError(
      "Validate the scorecard's weights before submitting it for review.",
      "VALIDATION_ERROR",
    );
  }

  if (scorecard._count.perspectives === 0) {
    throw new ScorecardServiceError(
      "The scorecard must contain at least one perspective before it can be submitted.",
      "VALIDATION_ERROR",
    );
  }

  const { reviewerDepartmentId, recipientIds } = await resolveReviewRecipients(
    scorecard.departmentId,
  );

  const actorName = await loadActorName(actor);
  const submittedAt = new Date();

  await withScorecardWrite(async () => {
    const tx = scorecardDatabase();
    const updated = await tx.scorecard.updateMany({
      where: {
        id: scorecard.id,
        validatedAt: { not: null },
        status: { in: ["DRAFT", "REJECTED"] },
      },
      data: {
        status: "SUBMITTED",
        submittedAt,
        submittedByUserId: actor.userId,
        reviewerDepartmentId,
        reviewedAt: null,
        reviewedByUserId: null,
        reviewComment: null,
      },
    });

    if (updated.count === 0) {
      throw new ScorecardServiceError(
        "This structure was submitted or decided by someone else moments ago. Reload the page.",
        "CONFLICT",
      );
    }

    await appendEvent(tx, {
      scorecardId: scorecard.id,
      kind: "STRUCTURE",
      fromStatus: scorecard.status,
      toStatus: "SUBMITTED",
      comment: null,
      actor,
      actorName,
    });

    await notifyUsers(tx, {
      userIds: recipientIds,
      kind: "STRUCTURE_REVIEW_REQUESTED",
      title: "Scorecard structure awaiting review",
      body: `${scorecard.department.name} submitted its FY${scorecard.year}/${scorecard.year + 1} scorecard structure for review.`,
      link: structureLink(scorecard.id),
      dedupeKey: `structure-submitted:${scorecard.id}:${submittedAt.getTime()}`,
    });

    await recordAudit(tx, {
      actor,
      actorName,
      action: "STRUCTURE_SUBMITTED",
      entityType: "Scorecard",
      entityId: scorecard.id,
      details: { reviewerDepartmentId, notified: recipientIds.length },
    });
  });

  return {
    status: "SUBMITTED",
    reviewerDepartmentId,
    notifiedReviewers: recipientIds.length,
  };
}

async function reviewStructureInternal(
  actor: ScorecardActor,
  scorecardId: string,
  decision: ReviewDecision,
  comment: string | null,
): Promise<{ status: ReviewStatus }> {
  const scope = await resolveDepartmentScope(actor);

  await lockScorecard(scorecardDatabase(), scorecardId);
  const scorecard = await scorecardDatabase().scorecard.findUnique({
    where: { id: scorecardId },
    select: {
      id: true,
      departmentId: true,
      year: true,
      status: true,
      reviewerDepartmentId: true,
      submittedByUserId: true,
      department: { select: { name: true } },
    },
  });

  if (!scorecard) {
    throw new ScorecardServiceError("Scorecard not found.", "NOT_FOUND");
  }

  assertCanViewDepartment(scope, scorecard.departmentId);
  assertCanReviewSubmission(actor, scope, scorecard, "STRUCTURE");

  if (scorecard.status !== "SUBMITTED") {
    throw new ScorecardServiceError(
      "There is no submitted structure to review.",
      "CONFLICT",
    );
  }

  const trimmedComment = comment?.trim() ?? "";
  if (trimmedComment.length > 4000) throw new ScorecardServiceError("Review comments must be 4,000 characters or fewer.", "VALIDATION_ERROR");

  if (decision === "REJECT" && trimmedComment === "") {
    throw new ScorecardServiceError(
      "A comment is required when returning a submission for revision.",
      "VALIDATION_ERROR",
    );
  }

  const nextStatus: ReviewStatus =
    decision === "APPROVE" ? "APPROVED" : "REJECTED";
  const reviewedAt = new Date();
  const actorName = await loadActorName(actor);

  const ownerUsers = await scorecardDatabase().user.findMany({
    where: { isActive: true, departmentAccess: { some: { departmentId: scorecard.departmentId, canView: true } }, OR: [{ departmentId: scorecard.departmentId }, { id: scorecard.submittedByUserId ?? "" }, { departmentAccess: { some: { departmentId: scorecard.departmentId, canEdit: true } } }] },
    select: { id: true },
  });

  await withScorecardWrite(async () => {
    const tx = scorecardDatabase();
    // Conditional on the status the decision was based on. Two reviewers
    // clicking approve at once must not both record an approval.
    const updated = await tx.scorecard.updateMany({
      where: { id: scorecard.id, status: "SUBMITTED" },
      data: {
        status: nextStatus,
        reviewedAt,
        reviewedByUserId: actor.userId,
        reviewComment: trimmedComment === "" ? null : trimmedComment,
      },
    });

    if (updated.count === 0) {
      throw new ScorecardServiceError(
        "This structure was already decided by someone else. Reload the page to see the current decision.",
        "CONFLICT",
      );
    }

    await appendEvent(tx, {
      scorecardId: scorecard.id,
      kind: "STRUCTURE",
      fromStatus: "SUBMITTED",
      toStatus: nextStatus,
      comment: trimmedComment === "" ? null : trimmedComment,
      actor,
      actorName,
    });

    if (ownerUsers.length > 0) {
      await notifyUsers(tx, {
        userIds: ownerUsers.map((user) => user.id),
        kind:
          decision === "APPROVE"
            ? "STRUCTURE_APPROVED"
            : "STRUCTURE_REJECTED",
        title:
          decision === "APPROVE"
            ? "Scorecard structure approved"
            : "Scorecard structure returned for revision",
        body:
          decision === "APPROVE"
            ? `${scorecard.department.name}'s FY${scorecard.year}/${scorecard.year + 1} structure was approved.`
            : `${scorecard.department.name}'s FY${scorecard.year}/${scorecard.year + 1} structure was returned.${trimmedComment ? ` Reviewer comment: ${trimmedComment}` : ""}`,
        link: structureLink(scorecard.id),
        dedupeKey: `structure-${decision.toLowerCase()}:${scorecard.id}:${reviewedAt.getTime()}`,
      });
    }

    await recordAudit(tx, {
      actor,
      actorName,
      action:
        decision === "APPROVE"
          ? "STRUCTURE_APPROVED"
          : "STRUCTURE_REJECTED",
      entityType: "Scorecard",
      entityId: scorecard.id,
      details: { comment: trimmedComment || null },
    });
  });

  return { status: nextStatus };
}

async function submitPlansForReviewInternal(
  actor: ScorecardActor,
  scorecardId: string,
): Promise<SubmissionResult> {
  const scope = await resolveDepartmentScope(actor);

  await lockScorecard(scorecardDatabase(), scorecardId);
  const scorecard = await scorecardDatabase().scorecard.findUnique({
    where: { id: scorecardId },
    select: {
      id: true,
      departmentId: true,
      year: true,
      status: true,
      planStatus: true,
      validatedAt: true,
      department: { select: { name: true } },
      _count: { select: { monthlyPlans: { where: { plannedValue: { gt: 0 } } } } },
    },
  });

  if (!scorecard) {
    throw new ScorecardServiceError("Scorecard not found.", "NOT_FOUND");
  }

  assertCanEditDepartment(scope, scorecard.departmentId);

  if (scorecard.status !== "APPROVED") {
    throw new ScorecardServiceError(
      "The scorecard structure must be approved before its plans can be submitted for review.",
      "CONFLICT",
    );
  }

  if (scorecard.planStatus === "SUBMITTED") {
    throw new ScorecardServiceError(
      "These plans are already awaiting review.",
      "CONFLICT",
    );
  }

  if (scorecard.planStatus === "APPROVED") {
    throw new ScorecardServiceError(
      "These plans have already been approved. A global administrator must reopen them before they can be submitted again.",
      "CONFLICT",
    );
  }

  if (scorecard._count.monthlyPlans === 0) {
    throw new ScorecardServiceError(
      "There are no monthly plans to submit.",
      "VALIDATION_ERROR",
    );
  }

  const { reviewerDepartmentId, recipientIds } = await resolveReviewRecipients(
    scorecard.departmentId,
  );

  const actorName = await loadActorName(actor);
  const submittedAt = new Date();

  await withScorecardWrite(async () => {
    const tx = scorecardDatabase();
    const updated = await tx.scorecard.updateMany({
      where: {
        id: scorecard.id,
        status: "APPROVED",
        planStatus: { in: ["DRAFT", "REJECTED"] },
      },
      data: {
        planStatus: "SUBMITTED",
        planSubmittedAt: submittedAt,
        planSubmittedByUserId: actor.userId,
        planReviewerDepartmentId: reviewerDepartmentId,
        planReviewedAt: null,
        planReviewedByUserId: null,
        planReviewComment: null,
      },
    });

    if (updated.count === 0) {
      throw new ScorecardServiceError(
        "These plans were submitted or decided by someone else moments ago. Reload the page.",
        "CONFLICT",
      );
    }

    await appendEvent(tx, {
      scorecardId: scorecard.id,
      kind: "PLANS",
      fromStatus: scorecard.planStatus,
      toStatus: "SUBMITTED",
      comment: null,
      actor,
      actorName,
    });

    await notifyUsers(tx, {
      userIds: recipientIds,
      kind: "PLANS_REVIEW_REQUESTED",
      title: "Monthly plans awaiting review",
      body: `${scorecard.department.name} submitted its FY${scorecard.year}/${scorecard.year + 1} monthly plans for review.`,
      link: plansLink(scorecard.id),
      dedupeKey: `plans-submitted:${scorecard.id}:${submittedAt.getTime()}`,
    });

    await recordAudit(tx, {
      actor,
      actorName,
      action: "PLANS_SUBMITTED",
      entityType: "Scorecard",
      entityId: scorecard.id,
      details: { reviewerDepartmentId, notified: recipientIds.length },
    });
  });

  return {
    status: "SUBMITTED",
    reviewerDepartmentId,
    notifiedReviewers: recipientIds.length,
  };
}

async function reviewPlansInternal(
  actor: ScorecardActor,
  scorecardId: string,
  decision: ReviewDecision,
  comment: string | null,
): Promise<{ status: ReviewStatus }> {
  const scope = await resolveDepartmentScope(actor);

  await lockScorecard(scorecardDatabase(), scorecardId);
  const scorecard = await scorecardDatabase().scorecard.findUnique({
    where: { id: scorecardId },
    select: {
      id: true,
      departmentId: true,
      year: true,
      status: true,
      planStatus: true,
      planReviewerDepartmentId: true,
      planSubmittedByUserId: true,
      department: { select: { name: true } },
    },
  });

  if (!scorecard) {
    throw new ScorecardServiceError("Scorecard not found.", "NOT_FOUND");
  }

  assertCanViewDepartment(scope, scorecard.departmentId);

  assertCanReviewSubmission(
    actor,
    scope,
    {
      departmentId: scorecard.departmentId,
      reviewerDepartmentId: scorecard.planReviewerDepartmentId,
      submittedByUserId: scorecard.planSubmittedByUserId,
    },
    "PLANS",
  );

  if (scorecard.status !== "APPROVED") throw new ScorecardServiceError("The structure must remain approved before plans can be reviewed.", "CONFLICT");

  if (scorecard.planStatus !== "SUBMITTED") {
    throw new ScorecardServiceError(
      "There are no submitted plans to review.",
      "CONFLICT",
    );
  }

  const trimmedComment = comment?.trim() ?? "";

  if (decision === "REJECT" && trimmedComment === "") {
    throw new ScorecardServiceError(
      "A comment is required when returning a submission for revision.",
      "VALIDATION_ERROR",
    );
  }

  const nextStatus: ReviewStatus =
    decision === "APPROVE" ? "APPROVED" : "REJECTED";
  const reviewedAt = new Date();
  const actorName = await loadActorName(actor);

  const ownerUsers = await scorecardDatabase().user.findMany({
    where: { isActive: true, departmentAccess: { some: { departmentId: scorecard.departmentId, canView: true } }, OR: [{ departmentId: scorecard.departmentId }, { id: scorecard.planSubmittedByUserId ?? "" }, { departmentAccess: { some: { departmentId: scorecard.departmentId, canEdit: true } } }] },
    select: { id: true },
  });

  await withScorecardWrite(async () => {
    const tx = scorecardDatabase();
    const updated = await tx.scorecard.updateMany({
      where: { id: scorecard.id, planStatus: "SUBMITTED" },
      data: {
        planStatus: nextStatus,
        planReviewedAt: reviewedAt,
        planReviewedByUserId: actor.userId,
        planReviewComment: trimmedComment === "" ? null : trimmedComment,
      },
    });

    if (updated.count === 0) {
      throw new ScorecardServiceError(
        "These plans were already decided by someone else. Reload the page to see the current decision.",
        "CONFLICT",
      );
    }

    await appendEvent(tx, {
      scorecardId: scorecard.id,
      kind: "PLANS",
      fromStatus: "SUBMITTED",
      toStatus: nextStatus,
      comment: trimmedComment === "" ? null : trimmedComment,
      actor,
      actorName,
    });

    if (ownerUsers.length > 0) {
      await notifyUsers(tx, {
        userIds: ownerUsers.map((user) => user.id),
        kind:
          decision === "APPROVE" ? "PLANS_APPROVED" : "PLANS_REJECTED",
        title:
          decision === "APPROVE"
            ? "Monthly plans approved"
            : "Monthly plans returned for revision",
        body:
          decision === "APPROVE"
            ? `${scorecard.department.name}'s FY${scorecard.year}/${scorecard.year + 1} monthly plans were approved.`
            : `${scorecard.department.name}'s FY${scorecard.year}/${scorecard.year + 1} monthly plans were returned.${trimmedComment ? ` Reviewer comment: ${trimmedComment}` : ""}`,
        link: plansLink(scorecard.id),
        dedupeKey: `plans-${decision.toLowerCase()}:${scorecard.id}:${reviewedAt.getTime()}`,
      });
    }

    await recordAudit(tx, {
      actor,
      actorName,
      action:
        decision === "APPROVE" ? "PLANS_APPROVED" : "PLANS_REJECTED",
      entityType: "Scorecard",
      entityId: scorecard.id,
      details: { comment: trimmedComment || null },
    });
  });

  return { status: nextStatus };
}

/**
 * Privileged unlock. A global administrator may reopen a submitted or approved
 * record so a correction can be made; the decision, the previous state and the
 * acting account remain in the audit trail and the review history.
 */
async function reopenReviewInternal(
  actor: ScorecardActor,
  scorecardId: string,
  kind: ReviewKind,
): Promise<{ status: ReviewStatus }> {
  const scope = await resolveDepartmentScope(actor);

  if (!scope.isGlobalAdministrator) {
    throw new ScorecardServiceError(
      "Only the company-wide administrator can reopen a locked record.",
      "FORBIDDEN",
    );
  }

  await lockScorecard(scorecardDatabase(), scorecardId);
  const scorecard = await scorecardDatabase().scorecard.findUnique({
    where: { id: scorecardId },
    select: {
      id: true,
      departmentId: true,
      status: true,
      planStatus: true,
    },
  });

  if (!scorecard) {
    throw new ScorecardServiceError("Scorecard not found.", "NOT_FOUND");
  }

  assertCanEditDepartment(scope, scorecard.departmentId);
  const current = kind === "STRUCTURE" ? scorecard.status : scorecard.planStatus;

  if (current === "DRAFT" || current === "REJECTED") {
    throw new ScorecardServiceError(
      "This record is already editable.",
      "CONFLICT",
    );
  }

  const actorName = await loadActorName(actor);
  const comment = "Reopened by the company-wide administrator.";

  await withScorecardWrite(async () => {
    const tx = scorecardDatabase();
    const updated = await tx.scorecard.updateMany({
      where:
        kind === "STRUCTURE"
          ? { id: scorecard.id, status: { in: ["SUBMITTED", "APPROVED"] } }
          : {
              id: scorecard.id,
              planStatus: { in: ["SUBMITTED", "APPROVED"] },
            },
      data:
        kind === "STRUCTURE"
          ? {
              status: "DRAFT",
              validatedAt: null,
              validatedByUserId: null,
              planStatus: "DRAFT",
              planSubmittedAt: null,
              planSubmittedByUserId: null,
              planReviewerDepartmentId: null,
              planReviewedAt: null,
              planReviewedByUserId: null,
              planReviewComment: null,
              submittedAt: null,
              submittedByUserId: null,
              reviewerDepartmentId: null,
              reviewedAt: null,
              reviewedByUserId: null,
              reviewComment: null,
            }
          : {
              planStatus: "DRAFT",
              planSubmittedAt: null,
              planSubmittedByUserId: null,
              planReviewerDepartmentId: null,
              planReviewedAt: null,
              planReviewedByUserId: null,
              planReviewComment: null,
            },
    });

    if (updated.count === 0) {
      throw new ScorecardServiceError(
        "This record changed while you were reopening it. Reload the page and try again.",
        "CONFLICT",
      );
    }

    await appendEvent(tx, {
      scorecardId: scorecard.id,
      kind,
      fromStatus: current,
      toStatus: "DRAFT",
      comment,
      actor,
      actorName,
    });

    if (kind === "STRUCTURE" && scorecard.planStatus !== "DRAFT") {
      await appendEvent(tx, {
        scorecardId: scorecard.id, kind: "PLANS",
        fromStatus: scorecard.planStatus, toStatus: "DRAFT",
        comment: "Plans require a new review because the structure was reopened.",
        actor, actorName,
      });
    }

    await recordAudit(tx, {
      actor,
      actorName,
      action: `${kind}_REOPENED`,
      entityType: "Scorecard",
      entityId: scorecard.id,
      details: { previousStatus: current },
    });
  });

  return { status: "DRAFT" };
}

export type ReviewHistoryEntry = {
  id: string;
  kind: ReviewKind;
  fromStatus: ReviewStatus;
  toStatus: ReviewStatus;
  comment: string | null;
  actorName: string | null;
  createdAt: string;
};

export async function getReviewHistory(
  actor: ScorecardActor,
  scorecardId: string,
): Promise<ReviewHistoryEntry[]> {
  const scope = await resolveDepartmentScope(actor);

  const scorecard = await scorecardDatabase().scorecard.findUnique({
    where: { id: scorecardId },
    select: { departmentId: true },
  });

  if (!scorecard) {
    throw new ScorecardServiceError("Scorecard not found.", "NOT_FOUND");
  }

  assertCanViewDepartment(scope, scorecard.departmentId);

  const events = await scorecardDatabase().reviewEvent.findMany({
    where: { scorecardId },
    orderBy: { createdAt: "asc" },
  });

  return events.map((event) => ({
    id: event.id,
    kind: event.kind,
    fromStatus: event.fromStatus,
    toStatus: event.toStatus,
    comment: event.comment,
    actorName: event.actorName,
    createdAt: event.createdAt.toISOString(),
  }));
}

/* -------------------------------------------------------------------------- */
/* NOTIFICATIONS                                                              */
/* -------------------------------------------------------------------------- */

export type NotificationDto = {
  id: string;
  kind: string;
  title: string;
  body: string;
  link: string | null;
  read: boolean;
  createdAt: string;
};

/** Previously delivered scorecard notifications follow current department grants too. */
async function visibleNotificationWhere(actor: ScorecardActor): Promise<Prisma.NotificationWhereInput> {
  const scope = await resolveDepartmentScope(actor);
  const scorecards = await scorecardDatabase().scorecard.findMany({ where: { departmentId: { in: scope.viewableDepartmentIds } }, select: { id: true } });
  return {
    userId: actor.userId,
    OR: [
      { link: null },
      { link: { not: { startsWith: "/scorecards/" } } },
      ...scorecards.map((scorecard) => ({ link: { startsWith: `/scorecards/${scorecard.id}` } })),
    ],
  };
}

export async function getNotifications(
  actor: ScorecardActor,
  options: { unreadOnly?: boolean; limit?: number } = {},
): Promise<NotificationDto[]> {
  const notifications = await scorecardDatabase().notification.findMany({
    where: {
      ...await visibleNotificationWhere(actor),
      ...(options.unreadOnly ? { readAt: null } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(options.limit ?? 30, 1), 100),
  });

  return notifications.map((notification) => ({
    id: notification.id,
    kind: notification.kind,
    title: notification.title,
    body: notification.body,
    link: notification.link,
    read: notification.readAt !== null,
    createdAt: notification.createdAt.toISOString(),
  }));
}

export async function getUnreadNotificationCount(
  actor: ScorecardActor,
): Promise<number> {
  return scorecardDatabase().notification.count({
    where: { ...await visibleNotificationWhere(actor), readAt: null },
  });
}

export async function markNotificationRead(
  actor: ScorecardActor,
  notificationId: string,
): Promise<void> {
  await scorecardDatabase().notification.updateMany({
    where: { id: notificationId, userId: actor.userId, readAt: null },
    data: { readAt: new Date() },
  });
}

export async function markAllNotificationsRead(
  actor: ScorecardActor,
): Promise<number> {
  const result = await scorecardDatabase().notification.updateMany({
    where: { ...await visibleNotificationWhere(actor), readAt: null },
    data: { readAt: new Date() },
  });

  return result.count;
}

export function submitStructureForReview(...args: Parameters<typeof submitStructureForReviewInternal>) {
  return withScorecardWrite(() => submitStructureForReviewInternal(...args));
}

export function reviewStructure(...args: Parameters<typeof reviewStructureInternal>) {
  return withScorecardWrite(() => reviewStructureInternal(...args));
}

export function submitPlansForReview(...args: Parameters<typeof submitPlansForReviewInternal>) {
  return withScorecardWrite(() => submitPlansForReviewInternal(...args));
}

export function reviewPlans(...args: Parameters<typeof reviewPlansInternal>) {
  return withScorecardWrite(() => reviewPlansInternal(...args));
}

export function reopenReview(...args: Parameters<typeof reopenReviewInternal>) {
  return withScorecardWrite(() => reopenReviewInternal(...args));
}
