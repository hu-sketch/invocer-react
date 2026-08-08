import { useApp } from '../context/AppContext.jsx';

const ICONS = { success: '✅', error: '❌', info: 'ℹ️' };

export default function ToastContainer() {
  const { toasts } = useApp();
  return (
    <div className="toast-container">
      {toasts.map(t => (
        <div key={t.id} className={`toast ${t.type}${t.out ? ' out' : ''}`}>
          <span style={{ fontSize: 15 }}>{ICONS[t.type]}</span>
          <span>{t.msg}</span>
        </div>
      ))}
    </div>
  );
}
