"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, CheckCheck, CheckCircle2, Circle } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import type { NotificationDto } from "@/lib/services/review.service";
import {
  markAllNotificationsReadAction,
  markNotificationReadAction,
} from "@/app/actions/review";

function formatTimestamp(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeZone: "Africa/Nairobi",
    timeStyle: "short",
  });
}

export function NotificationList({
  notifications,
}: {
  notifications: NotificationDto[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [done, setDone] = useState<Set<string>>(new Set());

  const unread = notifications.filter(
    (notification) => !notification.read && !done.has(notification.id),
  ).length;

  function markRead(id: string) {
    startTransition(async () => {
      const result = await markNotificationReadAction(id);

      if (!result.success) {
        toast.error(result.message);
        return;
      }

      setDone((current) => new Set(current).add(id));
      window.dispatchEvent(new Event("notifications-updated"));
      router.refresh();
    });
  }

  function markAll() {
    startTransition(async () => {
      const result = await markAllNotificationsReadAction();

      if (!result.success) {
        toast.error(result.message);
        return;
      }

      toast.success("All notifications marked as read.");
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Notifications
          </h1>

          <p className="mt-1 text-sm text-slate-500">
            {unread > 0
              ? `${unread} unread notification${unread === 1 ? "" : "s"}.`
              : "You have no unread notifications."}
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={markAll}
          disabled={pending || unread === 0}>
          <CheckCheck />
          Mark all as read
        </Button>
      </div>

      {notifications.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-700 dark:bg-slate-950">
          <Bell className="mx-auto size-8 text-slate-400" />

          <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-300">
            Nothing here yet
          </p>

          <p className="mt-1 text-sm text-slate-500">
            Review requests, approvals and returned submissions will appear
            here.
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {notifications.map((notification) => {
            const read = notification.read || done.has(notification.id);

            return (
              <li
                key={notification.id}
                className={`rounded-2xl border p-4 ${
                  read
                    ? "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950"
                    : "border-sky-200 bg-sky-50/60 dark:border-sky-900 dark:bg-sky-950/30"
                }`}>
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 text-slate-400">
                    {read ? (
                      <CheckCircle2 className="size-4" />
                    ) : (
                      <Circle className="size-4 fill-sky-500 text-sky-500" />
                    )}
                  </span>

                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {notification.title}
                    </p>

                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                      {notification.body}
                    </p>

                    <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                      <span>{formatTimestamp(notification.createdAt)}</span>

                      {notification.link && (
                        <Link
                          href={notification.link}
                          onClick={() => markRead(notification.id)}
                          className="font-medium text-sky-700 hover:underline dark:text-sky-300">
                          Open
                        </Link>
                      )}

                      {!read && (
                        <button
                          type="button"
                          onClick={() => markRead(notification.id)}
                          className="font-medium text-slate-600 hover:underline dark:text-slate-300">
                          Mark as read
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
