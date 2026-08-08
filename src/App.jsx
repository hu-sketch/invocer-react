import { Routes, Route, Navigate } from 'react-router-dom';
import { AppProvider, useApp } from './context/AppContext.jsx';
import Dashboard        from './components/Dashboard.jsx';
import LoginPage        from './components/LoginPage.jsx';
import LandingPage      from './components/LandingPage.jsx';
import ChangePasswordPage from './components/ChangePasswordPage.jsx';
import ToastContainer   from './components/ToastContainer.jsx';

function PrivateRoute({ children }) {
  const { user } = useApp();
  return user ? children : <Navigate to="/login" replace />;
}

function AppRoutes() {
  const { user } = useApp();
  return (
    <>
      <ToastContainer />
      <Routes>
        {/* Landing page — redirect to dashboard if already logged in */}
        <Route path="/"                element={user ? <Navigate to="/dashboard" replace /> : <LandingPage />} />
        <Route path="/login"           element={user ? <Navigate to="/dashboard" replace /> : <LoginPage />} />
        <Route path="/change-password" element={<PrivateRoute><ChangePasswordPage /></PrivateRoute>} />
        <Route path="/dashboard/*"     element={<PrivateRoute><Dashboard /></PrivateRoute>} />
        {/* Catch-all */}
        <Route path="*"                element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}

export default function App() {
  return (
    <AppProvider>
      <AppRoutes />
    </AppProvider>
  );
}
