import { AdminPortalShell } from "@/components/admin/admin-portal-shell";
import { AdminApiMonitorClient } from "@/components/admin/admin-api-monitor-client";

export default function AdminApiMonitorPage() {
  return (
    <AdminPortalShell
      title="API Endpoint & Latency Monitor"
      description="Real-time diagnostic probe across 1HandIndia API services, health probes, response times, and payload verification."
    >
      <AdminApiMonitorClient />
    </AdminPortalShell>
  );
}
