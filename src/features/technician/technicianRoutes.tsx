import {
  Navigate,
  Outlet,
  type RouteObject,
} from "react-router-dom";

import { TechnicianQueryProvider } from "./query/TechnicianQueryProvider";

import { lazy, type ComponentType } from "react";

/** Mỗi trang chỉ được tải khi người dùng mở route đó (code splitting theo trang). */
const lazyPage = <TModule, TKey extends keyof TModule>(loader: () => Promise<TModule>, key: TKey) =>
  lazy(() => loader().then((module) => ({ default: module[key] as ComponentType })));

const TechnicianDashboardPage = lazyPage(() => import("./pages/TechnicianDashboardPage"), "TechnicianDashboardPage");
const FleetPage = lazyPage(() => import("./pages/FleetPage"), "FleetPage");
const TransitMissionsPage = lazyPage(() => import("./pages/TransitMissionsPage"), "TransitMissionsPage");
const BatteryManagementPage = lazyPage(() => import("./pages/BatteryManagementPage"), "BatteryManagementPage");
const BatteryDetailPage = lazyPage(() => import("./pages/BatteryDetailPage"), "BatteryDetailPage");
const DroneDetailPage = lazyPage(() => import("./pages/DroneDetailPage"), "DroneDetailPage");
const OutboundDeliveriesPage = lazyPage(() => import("./pages/OutboundDeliveriesPage"), "OutboundDeliveriesPage");
const DeliveryConfirmationsPage = lazyPage(() => import("./pages/DeliveryConfirmationsPage"), "DeliveryConfirmationsPage");
const MaintenancePage = lazyPage(() => import("./pages/MaintenancePage"), "MaintenancePage");
const HubSuppliesPage = lazyPage(() => import("./pages/HubSuppliesPage"), "HubSuppliesPage");
const MaintenanceAlertsPage = lazyPage(() => import("./pages/MaintenanceAlertsPage"), "MaintenanceAlertsPage");
const WorkOrdersPage = lazyPage(() => import("./pages/WorkOrdersPage"), "WorkOrdersPage");
const WorkOrderDetailPage = lazyPage(() => import("./pages/WorkOrderDetailPage"), "WorkOrderDetailPage");
const TechnicianNotificationsPage = lazyPage(() => import("./pages/TechnicianNotificationsPage"), "TechnicianNotificationsPage");
const TechnicianProfilePage = lazyPage(() => import("./pages/TechnicianProfilePage"), "TechnicianProfilePage");

function TechnicianQueryBoundary() {
  return (
    <TechnicianQueryProvider>
      <Outlet />
    </TechnicianQueryProvider>
  );
}

/**
 * One QueryClient boundary for all Technician route pages.
 *
 * Previously every page created its own QueryClientProvider wrapper. That was
 * redundant and made request behaviour harder to reason about while moving
 * between pages. The route boundary keeps a single Technician cache alive for
 * the active Technician workspace.
 */
export const technicianRoutes: RouteObject[] = [
  {
    element: <TechnicianQueryBoundary />,
    children: [
      {
        index: true,
        element: <Navigate to="dashboard" replace />,
      },
      {
        path: "dashboard",
        element: <TechnicianDashboardPage />,
      },

      /* Fleet */
      {
        path: "fleet",
        element: <FleetPage />,
      },
      {
        path: "fleet/transit",
        element: <TransitMissionsPage />,
      },
      {
        path: "fleet/batteries",
        element: <BatteryManagementPage />,
      },
      {
        path: "fleet/batteries/:batteryId",
        element: <BatteryDetailPage />,
      },
      {
        path: "fleet/:droneId",
        element: <DroneDetailPage />,
      },

      /* Deliveries */
      {
        path: "deliveries/outbound",
        element: <OutboundDeliveriesPage />,
      },
      {
        path: "deliveries/confirmations",
        element: <DeliveryConfirmationsPage />,
      },

      /* Maintenance */
      {
        path: "maintenance/supplies",
        element: <HubSuppliesPage />,
      },
      {
        path: "maintenance",
        element: <MaintenancePage />,
      },
      {
        path: "maintenance/alerts",
        element: <MaintenanceAlertsPage />,
      },
      {
        path: "maintenance/work-orders",
        element: <WorkOrdersPage />,
      },
      {
        path: "maintenance/work-orders/:workOrderId",
        element: <WorkOrderDetailPage />,
      },

      {
        path: "notifications",
        element: <TechnicianNotificationsPage />,
      },
      {
        path: "profile",
        element: <TechnicianProfilePage />,
      },

      {
        path: "*",
        element: (
          <Navigate
            to="/technician/dashboard"
            replace
          />
        ),
      },
    ],
  },
];
