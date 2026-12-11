import { lazy, Suspense, type ReactNode } from "react";
import { createBrowserRouter, createMemoryRouter, Navigate, RouterProvider, useLocation } from "react-router";
import { IS_DEMO } from "@/lib/api";
import { AppShell } from "@/components/layout/AppShell";
import { Spinner } from "@/components/ui/misc";
import { useAuth } from "@/hooks/useAuth";
import LoginPage from "@/pages/LoginPage";
import DashboardPage from "@/pages/DashboardPage";
import NotFoundPage from "@/pages/NotFoundPage";

const BookingWizardPage = lazy(() => import("@/pages/BookingWizardPage"));
const BookingConfirmationPage = lazy(() => import("@/pages/BookingConfirmationPage"));
const MyBookingsPage = lazy(() => import("@/pages/MyBookingsPage"));
const BookingDetailPage = lazy(() => import("@/pages/BookingDetailPage"));
const AdminDashboardPage = lazy(() => import("@/pages/admin/AdminDashboardPage"));
const AdminBookingsPage = lazy(() => import("@/pages/admin/AdminBookingsPage"));
const AdminBookingDetailPage = lazy(() => import("@/pages/admin/AdminBookingDetailPage"));
const AdminCalendarPage = lazy(() => import("@/pages/admin/AdminCalendarPage"));
const UsersPage = lazy(() => import("@/pages/admin/UsersPage"));
const SystemPage = lazy(() => import("@/pages/admin/SystemPage"));

function RequireAuth({ children, permission }: { children: ReactNode; permission?: string }) {
  const { user, isLoading, can } = useAuth();
  const location = useLocation();
  if (isLoading) return <Spinner className="min-h-dvh" />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (permission && !can(permission)) return <NotFoundPage forbidden />;
  return <>{children}</>;
}

const s = (el: ReactNode) => <Suspense fallback={<Spinner />}>{el}</Suspense>;

const routes = [
  { path: "/login", element: <LoginPage /> },
  {
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <DashboardPage /> },
      { path: "buchen", element: s(<BookingWizardPage />) },
      { path: "buchen/bestaetigung/:id", element: s(<BookingConfirmationPage />) },
      { path: "buchungen", element: s(<MyBookingsPage />) },
      { path: "buchungen/:id", element: s(<BookingDetailPage />) },
      { path: "buchungen/:id/bearbeiten", element: s(<BookingWizardPage />) },
      { path: "admin", element: <RequireAuth permission="booking:read:all">{s(<AdminDashboardPage />)}</RequireAuth> },
      { path: "admin/buchungen", element: <RequireAuth permission="booking:read:all">{s(<AdminBookingsPage />)}</RequireAuth> },
      { path: "admin/buchungen/:id", element: <RequireAuth permission="booking:read:all">{s(<AdminBookingDetailPage />)}</RequireAuth> },
      { path: "admin/kalender", element: <RequireAuth permission="calendar:configure">{s(<AdminCalendarPage />)}</RequireAuth> },
      { path: "admin/benutzer", element: <RequireAuth permission="user:manage">{s(<UsersPage />)}</RequireAuth> },
      { path: "admin/system", element: <RequireAuth permission="system:configure">{s(<SystemPage />)}</RequireAuth> },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
];

// Die Demo läuft eingebettet (z. B. als Vorschau-Seite); dort wird die Navigation im Speicher gehalten.
const router = IS_DEMO ? createMemoryRouter(routes, { initialEntries: ["/"] }) : createBrowserRouter(routes);

export function AppRouter() {
  return <RouterProvider router={router} />;
}
