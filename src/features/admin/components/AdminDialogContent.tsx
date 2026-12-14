import * as DialogPrimitive from "@radix-ui/react-dialog";
import type { ComponentProps } from "react";
import { DialogOverlay } from "../../../components/ui/Dialog";
import { cn } from "@/lib/utils";
import "./AdminDialogContent.css";

// Admin owns its portal geometry. Do not inherit the shared DialogContent's
// Tailwind translate utilities; those remain unchanged for other roles.
export function AdminDialogContent({ className, children, ...props }: ComponentProps<typeof DialogPrimitive.Content>) {
  return (
    <DialogPrimitive.Portal>
      <DialogOverlay />
      <DialogPrimitive.Content
        {...props}
        className={cn(
          "z-[201] overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-2xl outline-none",
          "admin-dialog-typography admin-dialog-centered",
          className,
        )}
      >
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
