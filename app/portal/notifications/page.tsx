import { portalContext } from "@/lib/portal";
import { NotificationList } from "@/components/Notifications";

export const dynamic = "force-dynamic";

export default async function PortalNotifications() {
  const { user } = await portalContext();
  return <NotificationList userId={user.id} />;
}
