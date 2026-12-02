import { getScorecardActorOrRedirect } from "@/lib/scorecard-actor";
import { getNotifications } from "@/lib/services/review.service";

import { NotificationList } from "@/components/notifications/notification-list";

export default async function NotificationsPage() {
  const actor = await getScorecardActorOrRedirect();
  const notifications = await getNotifications(actor, { limit: 100 });

  return <NotificationList notifications={notifications} />;
}
