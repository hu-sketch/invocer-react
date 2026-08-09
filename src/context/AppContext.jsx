import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';

const AppContext = createContext(null);

const BASE = '/api';

// ── API helper ──────────────────────────────────────────
async function apiFetch(path, options = {}) {
  const res = await fetch(BASE + path, {
    headers: { 'Content-Type': 'application/json', ...options.headers },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export function AppProvider({ children }) {
  // ── Auth ──
  const [user, setUser]   = useState(() => {
    const saved = localStorage.getItem('invocer_user');
    return saved ? JSON.parse(saved) : null;
  });

  // ── Data ──
  const [inventory, setInventory] = useState([]);
  const [invoices,  setInvoices]  = useState([]);
  const [loading,   setLoading]   = useState(false);

  // ── Theme ──
  const [dark, setDark] = useState(() => localStorage.getItem('theme') === 'dark');

  useEffect(() => {
    document.body.classList.toggle('dark', dark);
    localStorage.setItem('theme', dark ? 'dark' : 'light');
  }, [dark]);

  // ── Toasts ──
  const [toasts, setToasts] = useState([]);
  const toastId = useRef(0);

  const toast = useCallback((msg, type = 'info') => {
    const id = ++toastId.current;
    setToasts(prev => [...prev, { id, msg, type }]);
    setTimeout(() => {
      setToasts(prev => prev.map(t => t.id === id ? { ...t, out: true } : t));
      setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 260);
    }, 3200);
  }, []);

  // ── Fetch inventory ──
  const fetchInventory = useCallback(async () => {
    try {
      const data = await apiFetch('/inventory');
      setInventory(data);
    } catch (e) {
      toast(e.message, 'error');
    }
  }, [toast]);

  // ── Fetch invoices ──
  const fetchInvoices = useCallback(async () => {
    try {
      const data = await apiFetch('/invoices');
      setInvoices(data);
    } catch (e) {
      toast(e.message, 'error');
    }
  }, [toast]);

  // Load data when logged in
  useEffect(() => {
    if (user) {
      fetchInventory();
      fetchInvoices();
    }
  }, [user, fetchInventory, fetchInvoices]);

  // ── Auth actions ──
  const login = async (username, password) => {
    const data = await apiFetch('/auth/login', { method: 'POST', body: { username, password } });
    setUser(data);
    localStorage.setItem('invocer_user', JSON.stringify(data));
    return data;
  };

  const logout = () => {
    setUser(null);
    localStorage.removeItem('invocer_user');
    setInventory([]);
    setInvoices([]);
  };

  const sendOtp = (phone) =>
    apiFetch('/auth/send-otp', { method: 'POST', body: { phone } });

  const verifyOtp = (phone, otp) =>
    apiFetch('/auth/verify-otp', { method: 'POST', body: { phone, otp } });

  const register = (username, password, name, phone, otpToken) =>
    apiFetch('/auth/register', { method: 'POST', body: { username, password, name, phone, otpToken } });

  const changePassword = (oldPassword, newPassword) =>
    apiFetch('/auth/change-password', {
      method: 'PUT',
      body: { username: user?.username, oldPassword, newPassword }
    });

  const forgotSendOtp = (username, phone) =>
    apiFetch('/auth/forgot-send-otp', { method: 'POST', body: { username, phone } });

  const resetPassword = (username, newPassword, phone, otpToken) =>
    apiFetch('/auth/reset-password', { method: 'PUT', body: { username, newPassword, phone, otpToken } });

  // ── Inventory actions ──
  const addInventoryItem = async (name, price, qty) => {
    const item = await apiFetch('/inventory', { method: 'POST', body: { name, price, qty } });
    await fetchInventory();
    return item;
  };

  const updateInventoryItem = async (id, fields) => {
    const item = await apiFetch(`/inventory/${id}`, { method: 'PUT', body: fields });
    await fetchInventory();
    return item;
  };

  const deleteInventoryItem = async (id) => {
    await apiFetch(`/inventory/${id}`, { method: 'DELETE' });
    await fetchInventory();
  };

  // ── Invoice actions ──
  const saveInvoice = async (customer, items) => {
    const inv = await apiFetch('/invoices', { method: 'POST', body: { customer, items } });
    await fetchInventory(); // stock deducted
    await fetchInvoices();
    return inv;
  };

  const deleteInvoice = async (id) => {
    await apiFetch(`/invoices/${id}`, { method: 'DELETE' });
    setInvoices(prev => prev.filter(i => i.id !== id));
  };

  // ── Report ──
  const fetchReport = async (from, to) => {
    const params = new URLSearchParams();
    if (from) params.set('from', from);
    if (to)   params.set('to', to);
    return apiFetch(`/invoices/report?${params}`);
  };

  return (
    <AppContext.Provider value={{
      user, login, logout, register, sendOtp, verifyOtp, changePassword, forgotSendOtp, resetPassword,
      inventory, fetchInventory, addInventoryItem, updateInventoryItem, deleteInventoryItem,
      invoices,  fetchInvoices, saveInvoice, deleteInvoice, fetchReport,
      loading, setLoading,
      dark, setDark,
      toast, toasts,
    }}>
      {children}
    </AppContext.Provider>
  );
}

export const useApp = () => useContext(AppContext);
