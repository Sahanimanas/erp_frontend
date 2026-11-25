import { Link } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { logout, selectUser } from "../../redux/slices/authSlice";
import { getHomePath, NO_ACCESS_PATH } from "../../routes/routeConfig";
import apiClient from "../../services/axios";

export default function ForbiddenPage() {
  const user = useSelector(selectUser);
  const dispatch = useDispatch();
  // "Go back" goes to the first page this user may open — never a hard-coded
  // /dashboard, which would loop straight back here for staff without "Home".
  const home = getHomePath(user);
  const hasHome = Boolean(user) && home !== NO_ACCESS_PATH;

  const signOut = () => {
    let refreshToken;
    try { ({ refreshToken } = JSON.parse(localStorage.getItem("erp_auth") || "{}")); } catch { /* ignore */ }
    apiClient.post("/auth/logout", { refreshToken }).catch(() => {});
    dispatch(logout());
    window.location.assign("/login");
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50">
      <div className="text-center p-10">
        <div className="text-8xl font-black text-slate-200 mb-4">403</div>
        <h1 className="text-2xl font-bold text-slate-800 mb-2">Access Denied</h1>
        <p className="text-slate-500 mb-6">
          {user && !hasHome
            ? "Your account has no pages assigned yet. Ask your school admin to grant your designation access."
            : "You don't have permission to access this page."}
        </p>
        <div className="flex items-center justify-center gap-3">
          {hasHome && (
            <Link to={home} replace className="px-6 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-lg transition-colors">
              Go to Home
            </Link>
          )}
          {user ? (
            <button type="button" onClick={signOut} className="px-6 py-2 border border-slate-300 hover:bg-slate-100 text-slate-700 text-sm font-semibold rounded-lg transition-colors">
              Sign out
            </button>
          ) : (
            <Link to="/login" className="px-6 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-lg transition-colors">
              Sign in
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
