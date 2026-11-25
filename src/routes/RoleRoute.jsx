/**
 * RoleRoute.jsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Wraps a page component and verifies the logged-in user's role against the
 * `allowedRoles` prop derived from routeConfig.
 *
 * Usage (generated automatically by AppRoutes.jsx):
 *   <RoleRoute allowedRoles={["admin","super-admin"]}>
 *     <SomePage />
 *   </RoleRoute>
 */
import { Navigate, useLocation } from "react-router-dom";
import { useSelector } from "react-redux";
import { selectAuth, selectUserPermissions } from "../redux/slices/authSlice";
import { canAccessSection, getHomePath, NO_ACCESS_PATH } from "./routeConfig";

/**
 * Denied. `/dashboard` is everyone's default destination (old bookmarks, the
 * "Go to Dashboard" links, impersonation), so a user who may not open it is
 * sent to their own landing page instead of the 403 page. Any other page a
 * user isn't allowed to open is a genuine 403.
 */
function Denied({ user }) {
  const { pathname } = useLocation();
  if (pathname === "/dashboard") {
    const home = getHomePath(user);
    if (home !== "/dashboard") return <Navigate to={home} replace />;
  }
  return <Navigate to={NO_ACCESS_PATH} replace />;
}

export default function RoleRoute({ allowedRoles = [], sectionKey, children }) {
  const { user } = useSelector(selectAuth);
  const permissions = useSelector(selectUserPermissions);

  // Role check (empty allowedRoles = any authenticated user).
  if (allowedRoles && allowedRoles.length > 0) {
    if (!user || !allowedRoles.includes(user.role)) return <Denied user={user} />;
  }

  // Designation-privilege check — blocks direct URL access to a section the
  // user's designation doesn't grant (admin roles & unmapped sections pass).
  if (sectionKey && !canAccessSection(sectionKey, permissions, user?.role)) {
    return <Denied user={user} />;
  }

  return children;
}
