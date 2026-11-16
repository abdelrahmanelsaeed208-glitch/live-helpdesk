import { useEffect } from 'react';
import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { useAppDispatch, useAppSelector } from './hooks';
import { restoreSession } from './features/auth/auth-slice';
import { AccountPage } from './features/auth/account-page';
import { AuthPage } from './features/auth/auth-page';
import { UserManagementPage } from './features/auth/user-management-page';
import { DeskHome } from './features/desk/desk-home';

function ProtectedRoute() {
  const { user, status } = useAppSelector((state) => state.auth);
  if (status === 'checking') return <main className="session-check">Loading your desk...</main>;
  return user ? <Outlet /> : <Navigate to="/login" replace />;
}

function AdminRoute() {
  const user = useAppSelector((state) => state.auth.user);
  return user?.role === 'ADMIN' ? <Outlet /> : <Navigate to="/" replace />;
}

export function App() {
  const dispatch = useAppDispatch();

  useEffect(() => {
    void dispatch(restoreSession());
  }, [dispatch]);

  return (
    <Routes>
      <Route path="/login" element={<AuthPage mode="login" />} />
      <Route path="/register" element={<AuthPage mode="register" />} />
      <Route element={<ProtectedRoute />}>
        <Route path="/" element={<DeskHome />} />
        <Route path="/account" element={<AccountPage />} />
        <Route element={<AdminRoute />}>
          <Route path="/admin/users" element={<UserManagementPage />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
