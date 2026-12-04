import { useEffect, useState } from 'react';
import {
  PageHeader, Card, Badge, SearchInput, AsyncBlock, EmptyState, Pagination,
} from '../../components/ui/index.jsx';
import { useApi, useDebounced } from '../../hooks/useApi.js';
import { fmtDateTime, fmtRelative, titleCase } from '../../lib/format.js';
import { downloadCSV } from '../../lib/csv.js';
import { useUI } from '../../context/UIContext.jsx';

const LIMIT = 50;

function actionColor(action = '') {
  const verb = action.split('_')[0];
  if (verb === 'create' || action === 'receive_po' || action === 'record_payment') return 'green';
  if (verb === 'update' || verb === 'adjust' || verb === 'change' || verb === 'reset') return 'blue';
  if (['delete', 'void', 'deactivate', 'cancel', 'archive'].includes(verb)) return 'red';
  if (verb === 'login' || verb === 'logout') return 'gray';
  return 'purple';
}

function parseDetails(details) {
  if (!details) return null;
  try {
    const v = JSON.parse(details);
    if (v && typeof v === 'object') return v;
  } catch { /* plain text */ }
  return details;
}

const show = (v) => (Array.isArray(v) ? v.join(', ') : v && typeof v === 'object' ? JSON.stringify(v) : String(v));

function Details({ details }) {
  const d = parseDetails(details);
  if (d === null) return <span className="muted">—</span>;
  if (typeof d === 'string') return <span className="small">{d}</span>;
  const entries = Object.entries(d);
  if (!entries.length) return <span className="muted">—</span>;
  return (
    <div className="row" style={{ flexWrap: 'wrap', gap: 4 }}>
      {entries.map(([k, v]) => (
        <span key={k} className="badge badge-gray" style={{ fontWeight: 500, whiteSpace: 'normal' }}>
          <span className="muted">{titleCase(k)}:</span>&nbsp;{show(v)}
        </span>
      ))}
    </div>
  );
}

const detailsText = (details) => {
  const d = parseDetails(details);
  if (d === null) return '';
  if (typeof d === 'string') return d;
  return Object.entries(d).map(([k, v]) => `${k}: ${show(v)}`).join('; ');
};

export default function AuditLogPage() {
  const { toast } = useUI();
  const [q, setQ] = useState('');
  const [userId, setUserId] = useState('');
  const [offset, setOffset] = useState(0);
  const dq = useDebounced(q, 300);

  // Back to page 1 whenever the filters change.
  useEffect(() => { setOffset(0); }, [dq, userId]);

  const users = useApi('/users');
  const { data, loading, error, reload } = useApi('/audit', { q: dq, user_id: userId, limit: LIMIT, offset });
  const rows = data?.rows || [];

  function exportCSV() {
    if (!rows.length) { toast('Nothing to export.', 'info'); return; }
    downloadCSV(`audit-log-${new Date().toISOString().slice(0, 10)}.csv`, [
      { label: 'Time', value: r => fmtDateTime(r.created_at) },
      { label: 'User', key: 'username' },
      { label: 'Action', value: r => titleCase(r.action) },
      { label: 'Entity', key: 'entity' },
      { label: 'Entity ID', key: 'entity_id' },
      { label: 'Details', value: r => detailsText(r.details) },
      { label: 'IP', key: 'ip' },
    ], rows);
  }

  return (
    <>
      <PageHeader
        title="Audit Log"
        subtitle="Who did what, and when. Every change made in the app is recorded here."
        actions={<button className="btn" onClick={exportCSV} disabled={!rows.length}>⬇ Export CSV</button>}
      />

      <Card flush>
        <div className="toolbar" style={{ padding: '14px 14px 0' }}>
          <SearchInput value={q} onChange={setQ} placeholder="Search user, action, entity, details…" className="grow" />
          <select value={userId} onChange={e => setUserId(e.target.value)} aria-label="Filter by user">
            <option value="">All users</option>
            {(users.data || []).map(u => <option key={u.id} value={u.id}>{u.name || u.username} (@{u.username})</option>)}
          </select>
          {data && <span className="small muted nowrap">{data.total.toLocaleString('en-IN')} entries</span>}
        </div>

        <AsyncBlock loading={loading && !data} error={error} onRetry={reload}>
          {rows.length === 0 ? (
            <EmptyState icon="🕑" title="No activity found" message={dq || userId ? 'Try a different search or user.' : 'Actions will appear here as your team uses the app.'} />
          ) : (
            <>
              <div className="table-wrap" style={{ opacity: loading ? 0.6 : 1, transition: 'opacity .15s' }}>
                <table>
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>User</th>
                      <th>Action</th>
                      <th>Entity</th>
                      <th>Details</th>
                      <th>IP</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(r => (
                      <tr key={r.id}>
                        <td className="nowrap small" title={fmtDateTime(r.created_at)}>
                          <div>{fmtRelative(r.created_at)}</div>
                          <div className="cell-sub">{fmtDateTime(r.created_at)}</div>
                        </td>
                        <td className="nowrap">{r.username ? `@${r.username}` : <span className="muted">system</span>}</td>
                        <td><Badge color={actionColor(r.action)}>{titleCase(r.action)}</Badge></td>
                        <td className="nowrap small">
                          {r.entity ? <>{titleCase(r.entity)}{r.entity_id && <span className="muted mono"> #{r.entity_id}</span>}</> : <span className="muted">—</span>}
                        </td>
                        <td style={{ minWidth: 220 }}><Details details={r.details} /></td>
                        <td className="mono small muted nowrap">{r.ip || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination total={data.total} limit={LIMIT} offset={offset} onChange={setOffset} />
            </>
          )}
        </AsyncBlock>
      </Card>
    </>
  );
}
