import { useQuery } from "@tanstack/react-query";
import { getOperatorProfile, operatorProfileKey } from "../../../features/operator/api/profileApi";
import { NavLink, useNavigate } from "react-router-dom";

import { useAuth } from "../../../features/auth/hooks/useAuth";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../ui/DropdownMenu";
import { Icon } from "../../ui/Icon";
import { useOperatorUnreadCountQuery } from "../../../features/operator/hooks/useNotificationQueries";

interface OperatorHeaderProps {
  isDark: boolean;
  onToggleTheme: () => void;
  onOpenMobile: () => void;
}

function getInitials(name?: string) {
  if (!name) return "OP";

  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

export function OperatorHeader({
  isDark,
  onToggleTheme,
  onOpenMobile,
}: OperatorHeaderProps) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  // Observe verified profile data without issuing a new request on every screen.
  const { data: profile } = useQuery({
    queryKey: operatorProfileKey(user?.id ?? ""),
    queryFn: ({ signal }) => getOperatorProfile(user?.id ?? "", signal),
    enabled: false,
  });
  const displayName = profile?.name || user?.name;
  const displayEmail = profile?.email || user?.email;
  const { data: unreadCount = 0 } = useOperatorUnreadCountQuery();
  const unreadBadge = unreadCount > 99 ? "99+" : String(unreadCount);

  const handleLogout = () => {
    logout();
    navigate("/login", { replace: true });
  };

  return (
    <header className="topbar">
      <button
        type="button"
        className="icon-button mobile-menu"
        onClick={onOpenMobile}
        aria-label="Open navigation"
      >
        <Icon name="menu" />
      </button>

      <div className="topbar-actions">
        <button
          type="button"
          className="icon-button"
          onClick={onToggleTheme}
          aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
        >
          <Icon name={isDark ? "sun" : "moon"} />
        </button>

        <NavLink
          className="icon-button notification-button"
          to="/operator/notifications"
          aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}
        >
          <Icon name="bell" />
          {unreadCount > 0 && (
            <span className="notification-count" aria-hidden="true">{unreadBadge}</span>
          )}
        </NavLink>

        <DropdownMenu>
          <div className="profile-menu-wrap">
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="profile-chip profile-chip-button"
                aria-label="Open profile menu"
              >
                <span className="avatar">{getInitials(displayName)}</span>
                <span>
                  <strong>{displayName ?? "Operator"}</strong>
                  <small>{user?.role ?? "operator"}</small>
                </span>
                <Icon name="chevron" size={13} />
              </button>
            </DropdownMenuTrigger>

            <DropdownMenuContent align="end" className="profile-popover">
              <DropdownMenuLabel asChild>
                <div className="profile-popover-head">
                  <strong>{displayName ?? "Operator"}</strong>
                  <small>{displayEmail}</small>
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <NavLink to="/operator/profile">
                  <Icon name="user" size={16} />
                  Profile
                </NavLink>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <button type="button" onClick={handleLogout}>
                  <Icon name="logout" size={16} />
                  Log out
                </button>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </div>
        </DropdownMenu>
      </div>
    </header>
  );
}
