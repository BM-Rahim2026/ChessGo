import { requireStaff } from "@/lib/auth";
import { NotificationList } from "@/components/Notifications";

export const dynamic = "force-dynamic";

export default async function AdminNotifications() {
  const { user } = await requireStaff();
  return <NotificationList userId={user.id} />;
}
