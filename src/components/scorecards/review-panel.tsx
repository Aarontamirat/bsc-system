"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  History,
  RotateCcw,
  Send,
  Undo2,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  REVIEW_KIND_LABELS,
  REVIEW_STATUS_DEFINITIONS,
  type ReviewKind,
  type ReviewStatus,
} from "@/lib/review";
import {
  reopenReviewAction,
  reviewPlansAction,
  reviewStructureAction,
  submitPlansReviewAction,
  submitStructureReviewAction,
} from "@/app/actions/review";

export type ReviewTrack = {
  status: ReviewStatus;
  comment: string | null;
  submittedAt: string | null;
  submittedBy: string | null;
  reviewerDepartmentName: string | null;
  reviewedAt: string | null;
  /** Whether the signed-in user may submit this track now. */
  canSubmit: boolean;
  /** Whether the signed-in user is the routed reviewer (or global admin). */
  canReview: boolean;
  /** Why submission is unavailable, when it is. */
  submitBlockedReason: string | null;
};

export type ReviewHistoryItem = {
  id: string;
  kind: ReviewKind;
  fromStatus: ReviewStatus;
  toStatus: ReviewStatus;
  comment: string | null;
  actorName: string | null;
  createdAt: string;
};

type Props = {
  scorecardId: string;
  structure: ReviewTrack;
  plans: ReviewTrack;
  /** Company-wide administrator: may reopen a locked record. */
  canReopen: boolean;
  history: ReviewHistoryItem[];
};

function StatusBadge({ status }: { status: ReviewStatus }) {
  const definition = REVIEW_STATUS_DEFINITIONS[status];

  return (
    <Badge variant="outline" className={definition.badgeClassName}>
      {definition.label}
    </Badge>
  );
}

function formatTimestamp(value: string | null): string | null {
  if (!value) {
    return null;
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return date.toLocaleString("en-US", {
    dateStyle: "medium",
    timeZone: "Africa/Nairobi",
    timeStyle: "short",
  });
}

function TrackCard({
  kind,
  scorecardId,
  track,
  canReopen,
  onDone,
}: {
  kind: ReviewKind;
  scorecardId: string;
  track: ReviewTrack;
  canReopen: boolean;
  onDone: () => void;
}) {
  const [comment, setComment] = useState("");
  const [pending, startTransition] = useTransition();
  const definition = REVIEW_STATUS_DEFINITIONS[track.status];

  function run(
    action: () => Promise<{ success: boolean; message?: string }>,
    successMessage: string,
  ) {
    startTransition(async () => {
      const result = await action();

      if (!result.success) {
        toast.error(result.message ?? "The action could not be completed.");
        return;
      }

      toast.success(result.message ?? successMessage);
      setComment("");
      window.dispatchEvent(new Event("notifications-updated"));
      onDone();
    });
  }

  function submit() {
    run(
      () =>
        kind === "STRUCTURE"
          ? submitStructureReviewAction(scorecardId)
          : submitPlansReviewAction(scorecardId),
      "Submitted for review.",
    );
  }

  function decide(decision: "APPROVE" | "REJECT") {
    if (decision === "REJECT" && comment.trim() === "") {
      toast.error("Add a comment explaining what must change.");
      return;
    }

    run(
      () =>
        kind === "STRUCTURE"
          ? reviewStructureAction({ scorecardId, decision, comment })
          : reviewPlansAction({ scorecardId, decision, comment }),
      decision === "APPROVE" ? "Approved." : "Returned for revision.",
    );
  }

  function reopen() {
    if (
      !window.confirm(
        `Reopen the ${REVIEW_KIND_LABELS[kind].toLowerCase()}? The ${definition.label.toLowerCase()} state will be cleared so it can be edited and resubmitted. The action is recorded in the audit trail.`,
      )
    ) {
      return;
    }

    run(
      () => reopenReviewAction({ scorecardId, kind }),
      "Reopened for editing.",
    );
  }

  const submitted = formatTimestamp(track.submittedAt);
  const reviewed = formatTimestamp(track.reviewedAt);

  return (
    <div
      id={kind === "PLANS" ? "plan-review" : "structure-review"}
      className="scroll-mt-24 rounded-2xl border border-slate-200 bg-(--background) p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-semibold text-slate-900">
            {REVIEW_KIND_LABELS[kind]}
          </p>
          <StatusBadge status={track.status} />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {track.canSubmit && (
            <Button size="sm" onClick={submit} disabled={pending}>
              <Send />
              {pending ? "Submitting…" : "Submit for review"}
            </Button>
          )}

          {canReopen &&
            (track.status === "SUBMITTED" || track.status === "APPROVED") && (
              <Button
                size="sm"
                variant="outline"
                onClick={reopen}
                disabled={pending}>
                <RotateCcw />
                Reopen
              </Button>
            )}
        </div>
      </div>

      {kind === "PLANS" && (
        <a
          href={`/data-entry?scorecardId=${scorecardId}`}
          className="mt-3 inline-block text-xs font-semibold text-sky-700 hover:underline">
          Review plans, actuals and calculated scores →
        </a>
      )}
      <p className="mt-2 text-xs leading-5 text-slate-500">
        {definition.description}
      </p>

      <div className="mt-2 space-y-1 text-xs text-slate-500">
        {submitted && (
          <p>
            Submitted {submitted}
            {track.submittedBy ? ` by ${track.submittedBy}` : ""}.
          </p>
        )}

        {track.status === "SUBMITTED" && (
          <p>
            Waiting for an assigned department reviewer.
            {track.reviewerDepartmentName ? ` Reporting parent: ${track.reviewerDepartmentName}.` : ""}
          </p>
        )}

        {reviewed && <p>Decided {reviewed}.</p>}

        {track.comment && (
          <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-700">
            <span className="font-semibold">Reviewer comment:</span>{" "}
            {track.comment}
          </p>
        )}

        {!track.canSubmit && track.submitBlockedReason && (
          <p>{track.submitBlockedReason}</p>
        )}
      </div>

      {track.canReview && track.status === "SUBMITTED" && (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/60 p-3">
          <label
            htmlFor={`review-comment-${kind}`}
            className="text-xs font-semibold text-slate-700">
            Reviewer comment
          </label>

          <textarea
            id={`review-comment-${kind}`}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            rows={2}
            placeholder="Required when returning for revision."
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          />

          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={() => decide("APPROVE")}
              disabled={pending}>
              <CheckCircle2 />
              Approve
            </Button>

            <Button
              size="sm"
              variant="destructive"
              onClick={() => decide("REJECT")}
              disabled={pending}>
              <XCircle />
              Return for revision
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export function ReviewPanel({
  scorecardId,
  structure,
  plans,
  canReopen,
  history,
}: Props) {
  const router = useRouter();

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-950">
      <div className="mb-3 flex items-center gap-2">
        <Undo2 className="size-4 text-slate-500" />
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Review workflow
        </h2>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <TrackCard
          kind="STRUCTURE"
          scorecardId={scorecardId}
          track={structure}
          canReopen={canReopen}
          onDone={() => router.refresh()}
        />

        <TrackCard
          kind="PLANS"
          scorecardId={scorecardId}
          track={plans}
          canReopen={canReopen}
          onDone={() => router.refresh()}
        />
      </div>

      <details className="mt-3 rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/40">
        <summary className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
          <History className="size-3.5" />
          Review history ({history.length})
        </summary>

        {history.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500">No review activity yet.</p>
        ) : (
          <ol className="mt-2 space-y-2">
            {history.map((entry) => (
              <li
                key={entry.id}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {REVIEW_KIND_LABELS[entry.kind]}
                  </span>
                  <span>
                    {REVIEW_STATUS_DEFINITIONS[entry.fromStatus].label} →{" "}
                    {REVIEW_STATUS_DEFINITIONS[entry.toStatus].label}
                  </span>
                  <span className="text-slate-400">
                    {formatTimestamp(entry.createdAt)}
                    {entry.actorName ? ` · ${entry.actorName}` : ""}
                  </span>
                </div>

                {entry.comment && <p className="mt-1">{entry.comment}</p>}
              </li>
            ))}
          </ol>
        )}
      </details>
    </section>
  );
}
