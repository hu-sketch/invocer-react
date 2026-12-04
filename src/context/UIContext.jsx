import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import Modal from '../components/ui/Modal.jsx';

const UIContext = createContext(null);

/**
 * UI services: theme, toasts, and a promise-based confirm dialog
 * (replaces window.confirm):
 *   const ok = await confirm({ title, message, confirmText, danger: true });
 */
export function UIProvider({ children }) {
  // ── Theme ──
  const [dark, setDark] = useState(() => {
    try { return localStorage.getItem('theme') === 'dark'; } catch { return false; }
  });
  useEffect(() => {
    document.body.classList.toggle('dark', dark);
    try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch { /* ignore */ }
  }, [dark]);

  // ── Toasts ──
  const [toasts, setToasts] = useState([]);
  const toastId = useRef(0);
  const toast = useCallback((msg, type = 'info') => {
    const id = ++toastId.current;
    setToasts(prev => [...prev.slice(-4), { id, msg, type }]);
    setTimeout(() => {
      setToasts(prev => prev.map(t => (t.id === id ? { ...t, out: true } : t)));
      setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 240);
    }, type === 'error' ? 5000 : 3200);
  }, []);

  // ── Confirm dialog ──
  const [dialog, setDialog] = useState(null);
  const confirm = useCallback((opts) => new Promise(resolve => {
    setDialog({ ...opts, resolve });
  }), []);
  const closeDialog = (result) => {
    dialog?.resolve(result);
    setDialog(null);
  };

  const value = useMemo(() => ({ dark, setDark, toast, confirm }), [dark, toast, confirm]);

  return (
    <UIContext.Provider value={value}>
      {children}

      <div className="toast-container" role="status" aria-live="polite">
        {toasts.map(t => (
          <div key={t.id} className={`toast ${t.type}${t.out ? ' out' : ''}`}>
            <span className="toast-dot" />
            <span>{t.msg}</span>
          </div>
        ))}
      </div>

      {dialog && (
        <Modal
          title={dialog.title || 'Are you sure?'}
          size="sm"
          onClose={() => closeDialog(false)}
          footer={<>
            <button className="btn" onClick={() => closeDialog(false)}>{dialog.cancelText || 'Cancel'}</button>
            <button className={`btn ${dialog.danger ? 'btn-danger' : 'btn-primary'}`} onClick={() => closeDialog(true)} autoFocus>
              {dialog.confirmText || 'Confirm'}
            </button>
          </>}
        >
          <p className="small" style={{ lineHeight: 1.6 }}>{dialog.message}</p>
        </Modal>
      )}
    </UIContext.Provider>
  );
}

export const useUI = () => useContext(UIContext);
