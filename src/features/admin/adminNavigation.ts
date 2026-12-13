import { PackageCheck } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  CreditCard,
  BarChart3,
  Gauge,
  History,
  MapPinned,
  Radio,
  ScrollText,
  Settings,
  UserRound,
  Users,
} from "lucide-react";

export type AdminNavigationItem = {
  label: string;
  path: string;
  icon: LucideIcon;
  children?: Array<{ label: string; path: string }>;
};

export const adminNavigation: AdminNavigationItem[] = [
  { label: "Dashboard", path: "/admin/dashboard", icon: Gauge },
  {
    label: "Network & Assets",
    path: "/admin/network/hubs",
    icon: MapPinned,
    children: [
      { label: "Hubs", path: "/admin/network/hubs" },
      { label: "Drones", path: "/admin/network/drones" },

      { label: "Batteries", path: "/admin/network/batteries" },
    ],
  },

  {
    label: "Supply Management",
    path: "/admin/replacement/requests",
    icon: PackageCheck,
    children: [
      { label: "Supply Requests", path: "/admin/replacement/requests" },
      { label: "Spare Parts", path: "/admin/replacement/spare-parts" },
      { label: "New Batteries", path: "/admin/replacement/new-batteries" },
    ],
  },
  { label: "Live Telemetry", path: "/admin/iot/live", icon: Radio },
  { label: "Users", path: "/admin/users", icon: Users },
  {
    label: "Operations", path: "/admin/operations/missions", icon: History,
    children: [
      { label: "Flight Missions", path: "/admin/operations/missions" },
      // Package Handling is now accessible from View orders in Mission Details.
      // { label: "Package Handling", path: "/admin/operations/packages" },
      { label: "Maintenance", path: "/admin/operations/maintenance" },
    ],
  },
  {
    label: "Payments",
    path: "/admin/payments/transactions",
    icon: CreditCard,
    // Payments is now a direct link. Refund details are available in Transactions.
    // Keeping the old children commented also hides the shared section tabs.
    // children: [
    //   { label: "Transactions", path: "/admin/payments/transactions" },
    //   { label: "Refunds", path: "/admin/payments/refunds" },
    //   { label: "Financial Overview", path: "/admin/payments/financial" },
    // ],
  },
  { label: "Reports", path: "/admin/reports", icon: BarChart3 },
  { label: "Logs", path: "/admin/logs/activity", icon: ScrollText, children: [
    { label: "Activity Logs", path: "/admin/logs/activity" },
    { label: "System Logs", path: "/admin/logs/system" },
  ] },
  { label: "System Settings", path: "/admin/settings", icon: Settings },
  { label: "Profile", path: "/admin/profile", icon: UserRound },
];

/**
 * Resolve one active navigation child even when child paths are nested.
 * Example: /network/drones/spare-parts must select Spare Parts, not Drones.
 * Drone detail URLs still select the Drones child.
 */
export function getActiveAdminChildPath(
  pathname: string,
  children: NonNullable<AdminNavigationItem["children"]>,
): string | undefined {
  return children
    .filter(({ path }) => pathname === path || pathname.startsWith(`${path}/`))
    .sort((a, b) => b.path.length - a.path.length)[0]?.path;
}
