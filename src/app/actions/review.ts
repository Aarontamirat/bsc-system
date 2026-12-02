"use server";

import { revalidatePath } from "next/cache";

import type { ReviewKind } from "@/generated/prisma/client";
import { getScorecardActor } from "@/lib/scorecard-actor";
import { isReviewDecision, type ReviewDecision } from "@/lib/review";
import { ScorecardServiceError } from "@/lib/services/scorecard.service";
import {
  getNotifications,
  getReviewHistory,
  getUnreadNotificationCount,
  markAllNotificationsRead,
  markNotificationRead,
  reopenReview,
  reviewPlans,
  reviewStructure,
  submitPlansForReview,
  submitStructureForReview,
} from "@/lib/services/review.service";

type ActionResult<T = unknown> =
  | { success: true; data?: T; message?: string }
  | { success: false; message: string };

function handleError(error: unknown): ActionResult {
  if (error instanceof ScorecardServiceError) {
    return { success: false, message: error.message };
  }

  console.error(error);

  return { success: false, message: "An unexpected error occurred." };
}

function revalidateReviewPaths(scorecardId: string): void {
  revalidatePath(`/scorecards/${scorecardId}`);
  revalidatePath("/scorecards");
  revalidatePath("/data-entry");
  revalidatePath("/dashboard");
  revalidatePath("/reports");
  revalidatePath("/notifications");
  revalidatePath("/");
}

function assertKind(value: unknown): ReviewKind {
  if (value !== "STRUCTURE" && value !== "PLANS") {
    throw new ScorecardServiceError(
      "Unknown review type.",
      "VALIDATION_ERROR",
    );
  }

  return value;
}

export async function submitStructureReviewAction(
  scorecardId: string,
): Promise<ActionResult> {
  try {
    const actor = await getScorecardActor();
    const data = await submitStructureForReview(actor, scorecardId);

    revalidateReviewPaths(scorecardId);

    return {
      success: true,
      data,
      message:
        data.notifiedReviewers > 0
          ? "Submitted for review."
          : "Submitted for review. No active reviewer could be notified; contact the system administrator.",
    };
  } catch (error) {
    return handleError(error);
  }
}

export async function reviewStructureAction(input: {
  scorecardId: string;
  decision: ReviewDecision;
  comment?: string;
}): Promise<ActionResult> {
  try {
    if (!isReviewDecision(input.decision)) {
      throw new ScorecardServiceError(
        "A review decision must be approve or reject.",
        "VALIDATION_ERROR",
      );
    }

    const actor = await getScorecardActor();
    const data = await reviewStructure(
      actor,
      input.scorecardId,
      input.decision,
      input.comment ?? null,
    );

    revalidateReviewPaths(input.scorecardId);

    return {
      success: true,
      data,
      message:
        input.decision === "APPROVE"
          ? "Structure approved."
          : "Structure returned for revision.",
    };
  } catch (error) {
    return handleError(error);
  }
}

export async function submitPlansReviewAction(
  scorecardId: string,
): Promise<ActionResult> {
  try {
    const actor = await getScorecardActor();
    const data = await submitPlansForReview(actor, scorecardId);

    revalidateReviewPaths(scorecardId);

    return {
      success: true,
      data,
      message:
        data.notifiedReviewers > 0
          ? "Monthly plans submitted for review."
          : "Monthly plans submitted for review. No active reviewer could be notified; contact the system administrator.",
    };
  } catch (error) {
    return handleError(error);
  }
}

export async function reviewPlansAction(input: {
  scorecardId: string;
  decision: ReviewDecision;
  comment?: string;
}): Promise<ActionResult> {
  try {
    if (!isReviewDecision(input.decision)) {
      throw new ScorecardServiceError(
        "A review decision must be approve or reject.",
        "VALIDATION_ERROR",
      );
    }

    const actor = await getScorecardActor();
    const data = await reviewPlans(
      actor,
      input.scorecardId,
      input.decision,
      input.comment ?? null,
    );

    revalidateReviewPaths(input.scorecardId);

    return {
      success: true,
      data,
      message:
        input.decision === "APPROVE"
          ? "Monthly plans approved."
          : "Monthly plans returned for revision.",
    };
  } catch (error) {
    return handleError(error);
  }
}

export async function reopenReviewAction(input: {
  scorecardId: string;
  kind: ReviewKind;
}): Promise<ActionResult> {
  try {
    const actor = await getScorecardActor();
    const data = await reopenReview(
      actor,
      input.scorecardId,
      assertKind(input.kind),
    );

    revalidateReviewPaths(input.scorecardId);

    return {
      success: true,
      data,
      message: "Reopened for editing. The action was recorded in the audit trail.",
    };
  } catch (error) {
    return handleError(error);
  }
}

export async function getReviewHistoryAction(
  scorecardId: string,
): Promise<ActionResult> {
  try {
    const actor = await getScorecardActor();
    const data = await getReviewHistory(actor, scorecardId);

    return { success: true, data };
  } catch (error) {
    return handleError(error);
  }
}

export async function getNotificationsAction(): Promise<ActionResult> {
  try {
    const actor = await getScorecardActor();
    const [data, unread] = await Promise.all([
      getNotifications(actor, { limit: 30 }),
      getUnreadNotificationCount(actor),
    ]);

    return { success: true, data: { notifications: data, unread } };
  } catch (error) {
    return handleError(error);
  }
}

export async function markNotificationReadAction(
  notificationId: string,
): Promise<ActionResult> {
  try {
    const actor = await getScorecardActor();
    await markNotificationRead(actor, notificationId);
    revalidatePath("/notifications");

    return { success: true };
  } catch (error) {
    return handleError(error);
  }
}

export async function markAllNotificationsReadAction(): Promise<ActionResult> {
  try {
    const actor = await getScorecardActor();
    const count = await markAllNotificationsRead(actor);
    revalidatePath("/notifications");

    return { success: true, data: { count } };
  } catch (error) {
    return handleError(error);
  }
}
