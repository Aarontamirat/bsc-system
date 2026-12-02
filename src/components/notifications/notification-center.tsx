"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Bell, CheckCheck, CheckCircle2, CircleAlert, RefreshCw, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { markAllNotificationsReadAction, markNotificationReadAction } from "@/app/actions/review";
import type { NotificationDto } from "@/lib/services/review.service";

export function NotificationCenter() {
  const [open, setOpen] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [notifications, setNotifications] = useState<NotificationDto[]>([]);
  const [unread, setUnread] = useState(0);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [pending, startTransition] = useTransition();
  const controller = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    if (document.visibilityState === "hidden") return;
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    setLoading(true);
    try {
      const response = await fetch(`/api/notifications${unreadOnly ? "?unread=true" : ""}`, { cache: "no-store", signal: request.signal });
      if (!response.ok) throw new Error("Notification request failed");
      const data = await response.json() as { notifications: NotificationDto[]; unread: number };
      if (controller.current !== request || request.signal.aborted) return;
      setNotifications(data.notifications);
      setUnread(data.unread);
      setError(false);
    } catch {
      if (!request.signal.aborted) setError(true);
    } finally {
      if (controller.current === request) setLoading(false);
    }
  }, [unreadOnly]);

  useEffect(() => {
    const timeout = window.setTimeout(() => void refresh(), 0);
    const interval = window.setInterval(() => void refresh(), 30000);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.clearTimeout(timeout);
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
      controller.current?.abort();
    };
  }, [refresh]);

  function read(id?: string) {
    startTransition(async () => {
      const result = id ? await markNotificationReadAction(id) : await markAllNotificationsReadAction();
      if (!result.success) {
        toast.error(result.message);
        return;
      }
      setUnread((count) => id ? Math.max(0, count - 1) : 0);
      setNotifications((items) => items.map((item) => !id || item.id === id ? { ...item, read: true } : item));
      await refresh();
      window.dispatchEvent(new Event("notifications-updated"));
    });
  }

  useEffect(() => {
    const update = () => void refresh();
    window.addEventListener("notifications-updated", update);
    return () => window.removeEventListener("notifications-updated", update);
  }, [refresh]);

  const visible = unreadOnly ? notifications.filter((item) => !item.read) : notifications;

  return (
    <Sheet open={open} onOpenChange={(value) => { setOpen(value); if (value) void refresh(); }}>
      <SheetTrigger render={<Button variant="ghost" size="icon" className="relative h-10 w-10 rounded-xl" aria-label={`Notifications, ${unread} unread`} />}>
        <Bell className="h-5 w-5" />
        {unread > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-5 rounded-full bg-rose-600 px-1 text-center text-[10px] font-bold leading-5 text-white">{unread > 99 ? "99+" : unread}</span>}
      </SheetTrigger>
      <SheetContent className="w-full sm:max-w-lg">
        <SheetHeader className="border-b p-6">
          <SheetTitle className="flex items-center gap-2 text-xl font-semibold"><Bell className="size-5 text-sky-600" />Notifications</SheetTitle>
          <SheetDescription aria-live="polite">{unread ? `${unread} unread updates` : "You're all caught up."}</SheetDescription>
        </SheetHeader>
        <div className="flex flex-wrap items-center justify-between gap-2 px-6">
          <div className="flex gap-1 rounded-lg bg-muted p-1">
            <Button size="sm" variant={unreadOnly ? "ghost" : "secondary"} onClick={() => setUnreadOnly(false)} aria-pressed={!unreadOnly}>All</Button>
            <Button size="sm" variant={unreadOnly ? "secondary" : "ghost"} onClick={() => setUnreadOnly(true)} aria-pressed={unreadOnly}>Unread</Button>
          </div>
          <Button size="sm" variant="ghost" disabled={pending || unread === 0} onClick={() => read()}><CheckCheck className="size-4" />Mark all read</Button>
        </div>
        {error && <div role="status" className="mx-6 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Updates are temporarily unavailable. <button className="underline" onClick={() => void refresh()}>Retry</button></div>}
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
          {!visible.length ? <div className="py-16 text-center text-muted-foreground"><Bell className="mx-auto mb-3 size-10 opacity-40" /><p>{loading ? "Loading updates…" : unreadOnly ? "No unread notifications." : "Review updates will appear here."}</p></div> :
            <ol className="space-y-3">{visible.map((item) => {
              const Icon = item.kind.includes("REJECTED") ? CircleAlert : item.kind.includes("APPROVED") ? CheckCircle2 : Send;
              return <li key={item.id} className={`rounded-xl border p-4 ${item.read ? "bg-background" : "border-sky-200 bg-sky-50/60 dark:border-sky-900 dark:bg-sky-950/30"}`}>
                <div className="flex gap-3">
                  <Icon className={`mt-1 size-5 shrink-0 ${item.kind.includes("REJECTED") ? "text-amber-600" : item.kind.includes("APPROVED") ? "text-emerald-600" : "text-sky-600"}`} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">{item.title}{!item.read && <span className="ml-2 inline-block size-2 rounded-full bg-sky-500" aria-label="Unread" />}</p>
                    <p className="mt-1 text-sm leading-6 text-muted-foreground">{item.body}</p>
                    <time className="mt-2 block text-xs text-muted-foreground" dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString("en-GB", { timeZone: "Africa/Nairobi", dateStyle: "medium", timeStyle: "short" })}</time>
                    <div className="mt-3 flex items-center gap-3">
                      {item.link && <Link href={item.link} className="text-xs font-semibold text-sky-700 dark:text-sky-400" onClick={() => { if (!item.read) read(item.id); setOpen(false); }}>Open scorecard →</Link>}
                      {!item.read && <button className="text-xs text-muted-foreground hover:underline" disabled={pending} onClick={() => read(item.id)}>Mark read</button>}
                    </div>
                  </div>
                </div>
              </li>;
            })}</ol>}
        </div>
        <div className="flex items-center justify-between border-t px-6 py-4 text-xs text-muted-foreground"><span>Latest 30 {unreadOnly ? "unread updates" : "updates"} · auto-refresh</span><button aria-label="Refresh notifications" onClick={() => void refresh()} disabled={loading}><RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} /></button></div>
      </SheetContent>
    </Sheet>
  );
}
