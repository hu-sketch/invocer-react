import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { LicenseProvider, useLicense } from './context/LicenseContext.jsx';
import { UIProvider } from './context/UIContext.jsx';
import AppLayout, { Forbidden, NotFound } from './layout/AppLayout.jsx';
import { Loading } from './components/ui/index.jsx';
import LandingPage from './pages/LandingPage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import LicenseLockPage from './pages/LicenseLockPage.jsx';
import { IS_DESKTOP } from './lib/runtime.js';

// Module pages are code-split so each role only downloads what it uses.
const DashboardPage        = lazy(() => import('./pages/DashboardPage.jsx'));
const ProfilePage          = lazy(() => import('./pages/ProfilePage.jsx'));
// Sales
const PosPage              = lazy(() => import('./modules/sales/PosPage.jsx'));
const InvoicesPage         = lazy(() => import('./modules/sales/InvoicesPage.jsx'));
const InvoiceDetailPage    = lazy(() => import('./modules/sales/InvoiceDetailPage.jsx'));
const CustomersPage        = lazy(() => import('./modules/sales/CustomersPage.jsx'));
const CustomerDetailPage   = lazy(() => import('./modules/sales/CustomerDetailPage.jsx'));
const SalesReportPage      = lazy(() => import('./modules/sales/SalesReportPage.jsx'));
// Inventory
const ProductsPage         = lazy(() => import('./modules/inventory/ProductsPage.jsx'));
const StockPage            = lazy(() => import('./modules/inventory/StockPage.jsx'));
const PurchaseOrdersPage   = lazy(() => import('./modules/inventory/PurchaseOrdersPage.jsx'));
const PurchaseOrderDetailPage = lazy(() => import('./modules/inventory/PurchaseOrderDetailPage.jsx'));
const SuppliersPage        = lazy(() => import('./modules/inventory/SuppliersPage.jsx'));
const InventoryReportPage  = lazy(() => import('./modules/inventory/InventoryReportPage.jsx'));
// Admin
const UsersPage            = lazy(() => import('./modules/admin/UsersPage.jsx'));
const SettingsPage         = lazy(() => import('./modules/admin/SettingsPage.jsx'));
const SubscriptionPage     = lazy(() => import('./modules/admin/SubscriptionPage.jsx'));
const AuditLogPage         = lazy(() => import('./modules/admin/AuditLogPage.jsx'));

const SALES = ['admin', 'sales'];
const STOCK = ['admin', 'inventory'];
const ADMIN = ['admin'];

function RequireAuth({ children }) {
  const { status } = useAuth();
  const { license, ready } = useLicense();
  const location = useLocation();
  if (status === 'checking') return <div className="loading-screen"><Loading label="Restoring your session…" /></div>;
  if (status !== 'signed-in') return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  // Wait for the first plan check, so a locked app never flashes its screens first.
  if (!ready) return <div className="loading-screen"><Loading /></div>;
  // Trial or plan has run out: the app waits here for a voucher. The data is untouched.
  if (license?.locked) return <LicenseLockPage />;
  return children;
}

function RequireRole({ roles, children }) {
  const { user } = useAuth();
  return roles.includes(user.role) ? children : <Forbidden />;
}

const guard = (roles, el) => <RequireRole roles={roles}>{el}</RequireRole>;

function PublicOnly({ children }) {
  const { status } = useAuth();
  if (status === 'signed-in') return <Navigate to="/app" replace />;
  return children;
}

function AppRoutes() {
  return (
    <Routes>
      {/* The installed desktop app has no marketing page: it opens on sign-in. */}
      <Route path="/"      element={IS_DESKTOP ? <Navigate to="/login" replace /> : <PublicOnly><LandingPage /></PublicOnly>} />
      <Route path="/login" element={<PublicOnly><LoginPage /></PublicOnly>} />

      <Route path="/app" element={<RequireAuth><AppLayout /></RequireAuth>}>
        <Route index element={<Suspense fallback={<Loading />}><DashboardPage /></Suspense>} />
        <Route path="profile" element={<Suspense fallback={<Loading />}><ProfilePage /></Suspense>} />

        <Route path="sales/new"            element={guard(SALES, <Lazy><PosPage /></Lazy>)} />
        <Route path="sales/invoices"       element={guard(SALES, <Lazy><InvoicesPage /></Lazy>)} />
        <Route path="sales/invoices/:id"   element={guard(SALES, <Lazy><InvoiceDetailPage /></Lazy>)} />
        <Route path="sales/customers"      element={guard(SALES, <Lazy><CustomersPage /></Lazy>)} />
        <Route path="sales/customers/:id"  element={guard(SALES, <Lazy><CustomerDetailPage /></Lazy>)} />
        <Route path="sales/reports"        element={guard(SALES, <Lazy><SalesReportPage /></Lazy>)} />

        <Route path="inventory/products"            element={guard(STOCK, <Lazy><ProductsPage /></Lazy>)} />
        <Route path="inventory/stock"               element={guard(STOCK, <Lazy><StockPage /></Lazy>)} />
        <Route path="inventory/purchase-orders"     element={guard(STOCK, <Lazy><PurchaseOrdersPage /></Lazy>)} />
        <Route path="inventory/purchase-orders/:id" element={guard(STOCK, <Lazy><PurchaseOrderDetailPage /></Lazy>)} />
        <Route path="inventory/suppliers"           element={guard(STOCK, <Lazy><SuppliersPage /></Lazy>)} />
        <Route path="inventory/reports"             element={guard(STOCK, <Lazy><InventoryReportPage /></Lazy>)} />

        <Route path="admin/users"    element={guard(ADMIN, <Lazy><UsersPage /></Lazy>)} />
        <Route path="admin/settings" element={guard(ADMIN, <Lazy><SettingsPage /></Lazy>)} />
        <Route path="admin/subscription" element={guard(ADMIN, <Lazy><SubscriptionPage /></Lazy>)} />
        <Route path="admin/audit"    element={guard(ADMIN, <Lazy><AuditLogPage /></Lazy>)} />

        <Route path="*" element={<NotFound />} />
      </Route>

      {/* Old v2 URLs */}
      <Route path="/dashboard/*" element={<Navigate to="/app" replace />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function Lazy({ children }) {
  return <Suspense fallback={<Loading />}>{children}</Suspense>;
}

export default function App() {
  return (
    <UIProvider>
      <AuthProvider>
        <LicenseProvider>
          <AppRoutes />
        </LicenseProvider>
      </AuthProvider>
    </UIProvider>
  );
}
