import { getAuthToken } from "@/lib/api";
import type { AuthUser } from "@/modules/auth/types";
import { isAdminRole, isStaffRole, useAuthStore } from "@/modules/auth/useAuthStore";
import { Loader2 } from "lucide-react";
import { Navigate, Outlet, useLocation } from "react-router-dom";

function GuardSpinner() {
  return (
    <div role="status" className="flex min-h-screen items-center justify-center bg-background">
      <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      <span className="sr-only">Loading</span>
    </div>
  );
}

function RequireSession({ isAllowed }: { isAllowed: (user: AuthUser) => boolean }) {
  const { pathname } = useLocation();
  const { hydrated, loading, token, user } = useAuthStore();

  if (!hydrated || loading) return <GuardSpinner />;
  if (!token && !getAuthToken()) {
    return <Navigate to={`/login?redirect=${encodeURIComponent(pathname)}`} replace />;
  }
  if (!user) return <GuardSpinner />;
  if (!isAllowed(user)) return <Navigate to="/dashboard" replace />;
  return <Outlet />;
}

const allowAnyUser = () => true;

export function RequireAuth() {
  return <RequireSession isAllowed={allowAnyUser} />;
}

export function RequireStaff() {
  return <RequireSession isAllowed={isStaffRole} />;
}

export function RequireAdmin() {
  return <RequireSession isAllowed={isAdminRole} />;
}
