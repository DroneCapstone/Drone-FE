import { useLocation } from "react-router-dom";
import { Navigate, type RouteObject } from "react-router-dom";

import { lazy, type ComponentType } from "react";

/** Mỗi trang chỉ được tải khi người dùng mở route đó (code splitting theo trang). */
const lazyPage = <TModule, TKey extends keyof TModule>(loader: () => Promise<TModule>, key: TKey) =>
  lazy(() => loader().then((module) => ({ default: module[key] as ComponentType })));

const AdminFlightHistoryPage = lazyPage(() => import("./pages/operations/HistoryPages"), "AdminFlightHistoryPage");
const AdminBatterySwapsPage = lazyPage(() => import("./pages/operations/HistoryPages"), "AdminBatterySwapsPage");
const AdminMissionDetailPage = lazyPage(() => import("./pages/operations/HistoryPages"), "AdminMissionDetailPage");
const AdminPackageHistoryPage = lazyPage(() => import("./pages/operations/HistoryPages"), "AdminPackageHistoryPage");
const AdminPackageDetailPage = lazyPage(() => import("./pages/operations/HistoryPages"), "AdminPackageDetailPage");
const AdminMaintenancePage = lazyPage(() => import("./pages/operations/HistoryPages"), "AdminMaintenancePage");
const AdminMaintenanceDuePage = lazyPage(() => import("./pages/operations/HistoryPages"), "AdminMaintenanceDuePage");
const AdminWorkOrderDetailPage = lazyPage(() => import("./pages/operations/HistoryPages"), "AdminWorkOrderDetailPage");
const AdminFlightReplayPage = lazyPage(() => import("./pages/operations/AdminFlightReplayPage"), "AdminFlightReplayPage");
const AdminReportsPage = lazyPage(() => import("./pages/reports/AdminReportsPage"), "AdminReportsPage");
const NewBatteriesPage = lazyPage(() => import("./pages/replacement/NewBatteriesPage"), "NewBatteriesPage");
const AdminDashboardPage = lazyPage(() => import("./pages/AdminDashboardPage"), "AdminDashboardPage");
const HubsPage = lazyPage(() => import("./pages/network/HubsPage"), "HubsPage");
const HubDetailPage = lazyPage(() => import("./pages/network/HubDetailPage"), "HubDetailPage");
const DronesPage = lazyPage(() => import("./pages/network/DronesPage"), "DronesPage");
const DroneDetailPage = lazyPage(() => import("./pages/network/DroneDetailPage"), "DroneDetailPage");
const BatteriesPage = lazyPage(() => import("./pages/network/BatteriesPage"), "BatteriesPage");
const BatteryDetailPage = lazyPage(() => import("./pages/network/BatteryDetailPage"), "BatteryDetailPage");
const AdminUsersPage = lazyPage(() => import("./pages/users/AdminUsersPage"), "AdminUsersPage");
const AdminUserDetailPage = lazyPage(() => import("./pages/users/AdminUserDetailPage"), "AdminUserDetailPage");
const TransactionsPage = lazyPage(() => import("./pages/payments/TransactionsPage"), "TransactionsPage");
// const RefundsPage = lazyPage(() => import("./pages/payments/RefundsPage"), "RefundsPage");
const ExpensesPage = lazyPage(() => import("./pages/payments/ExpensesPage"), "ExpensesPage");
const AdminSettingsPage = lazyPage(() => import("./pages/system/AdminSettingsPage"), "AdminSettingsPage");
const ApprovalsPage = lazyPage(() => import("./pages/approvals/ApprovalsPage"), "ApprovalsPage");
const SparePartsPage = lazyPage(() => import("./pages/network/SparePartsPage"), "SparePartsPage");
const SystemLogsPage = lazyPage(() => import("./pages/system/SystemLogsPage"), "SystemLogsPage");
const ActivityLogPage = lazyPage(() => import("./pages/system/ActivityLogPage"), "ActivityLogPage");
const AdminNotificationsPage = lazyPage(() => import("./pages/system/AdminNotificationsPage"), "AdminNotificationsPage");
const AdminProfilePage = lazyPage(() => import("./pages/profile/AdminProfilePage"), "AdminProfilePage");
const DroneLiveTelemetryPage = lazyPage(() => import("./pages/iot/DroneLiveTelemetryPage"), "DroneLiveTelemetryPage");

/** Old admin links keep their query parameters. */
function LegacyAdminRedirect({ to }: { to: string }) {
  const location = useLocation();
  return <Navigate to={`${to}${location.search}`} replace />;
}

export const adminRoutes: RouteObject[] = [
  { index: true, element: <Navigate to="dashboard" replace /> },
  { path: "replacement", element: <Navigate to="/admin/replacement/requests" replace /> },
  { path: "replacement/requests", element: <ApprovalsPage /> },
  { path: "replacement/spare-parts", element: <SparePartsPage /> },
  { path: "replacement/new-batteries", element: <NewBatteriesPage /> },

  { path: "operations", element: <Navigate to="/admin/operations/missions" replace /> },
  { path: "operations/missions", element: <AdminFlightHistoryPage /> },
  { path: "operations/missions/swaps", element: <AdminBatterySwapsPage /> },
  { path: "operations/missions/:missionId", element: <AdminMissionDetailPage /> },
  { path: "operations/missions/:missionId/replay", element: <AdminFlightReplayPage /> },
  { path: "operations/packages", element: <AdminPackageHistoryPage /> },
  { path: "operations/packages/:orderId", element: <AdminPackageDetailPage /> },
  { path: "operations/maintenance", element: <AdminMaintenancePage /> },
  { path: "operations/maintenance/alerts", element: <AdminMaintenanceDuePage /> },
  { path: "operations/maintenance/:workOrderId", element: <AdminWorkOrderDetailPage /> },
  { path: "dashboard", element: <AdminDashboardPage /> },
  { path: "network", element: <Navigate to="/admin/network/hubs" replace /> },
  { path: "network/hubs", element: <HubsPage /> },
  { path: "network/hubs/:hubId", element: <HubDetailPage /> },
  { path: "network/drones", element: <DronesPage /> },
  { path: "network/drones/:droneId", element: <DroneDetailPage /> },
  { path: "network/drones/spare-parts", element: <LegacyAdminRedirect to="/admin/replacement/spare-parts" /> },
  { path: "approvals", element: <LegacyAdminRedirect to="/admin/replacement/requests" /> },
  { path: "network/batteries", element: <BatteriesPage /> },
  { path: "network/batteries/:batteryId", element: <BatteryDetailPage /> },
  { path: "users", element: <AdminUsersPage /> },
  { path: "users/:userId", element: <AdminUserDetailPage /> },
  { path: "payments", element: <Navigate to="/admin/payments/transactions" replace /> },
  { path: "payments/transactions", element: <TransactionsPage /> },
  // { path: "payments/refunds", element: <RefundsPage /> },
  // Keep legacy refund links working without exposing the standalone page.
  { path: "payments/refunds", element: <LegacyAdminRedirect to="/admin/payments/transactions" /> },
  { path: "payments/financial", element: <ExpensesPage /> },
  { path: "reports", element: <AdminReportsPage /> },
  { path: "logs", element: <Navigate to="/admin/logs/activity" replace /> },
  { path: "logs/activity", element: <ActivityLogPage /> },
  { path: "logs/system", element: <SystemLogsPage /> },
  { path: "audit", element: <Navigate to="/admin/logs/activity" replace /> },
  { path: "audit/activity", element: <Navigate to="/admin/logs/activity" replace /> },
  { path: "audit/system", element: <Navigate to="/admin/logs/system" replace /> },
  { path: "notifications", element: <AdminNotificationsPage /> },
  { path: "settings", element: <AdminSettingsPage /> },
  { path: "profile", element: <AdminProfilePage /> },
  { path: "iot/live", element: <DroneLiveTelemetryPage /> },
  { path: "*", element: <Navigate to="/admin/dashboard" replace /> },
];
