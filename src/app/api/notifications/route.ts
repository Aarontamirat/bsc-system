import { getScorecardActor } from "@/lib/scorecard-actor";
import { getNotifications, getUnreadNotificationCount } from "@/lib/services/review.service";
import { ScorecardServiceError } from "@/lib/services/scorecard-errors";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await getScorecardActor();
    const unreadOnly = new URL(request.url).searchParams.get("unread") === "true";
    const [notifications, unread] = await Promise.all([
      getNotifications(actor, { limit: 30, unreadOnly }), getUnreadNotificationCount(actor),
    ]);
    return Response.json({ notifications, unread }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const status = error instanceof ScorecardServiceError && error.code === "UNAUTHORIZED" ? 401 : 500;
    return Response.json({ message: "Notifications are temporarily unavailable." }, { status, headers: { "Cache-Control": "private, no-store" } });
  }
}
