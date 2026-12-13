import type { ComponentProps } from "react";
import { DialogContent } from "../../../components/ui/Dialog";
import "./AdminDialogContent.css";

/**
 * Admin-only Radix dialog wrapper. Dialog portals do not inherit AdminLayout
 * typography, so scope typography and viewport centering on the portalled content.
 */
export function AdminDialogContent({ className, ...props }: ComponentProps<typeof DialogContent>) {
  return <DialogContent {...props} className={["admin-dialog-typography", "admin-dialog-centered", className].filter(Boolean).join(" ")} />;
}
