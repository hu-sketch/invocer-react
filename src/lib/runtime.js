/**
 * Runtime environment flags.
 * The desktop app's server adds <meta name="invoicer-mode" content="desktop"> to the page.
 */
export const IS_DESKTOP =
  typeof document !== 'undefined' &&
  document.querySelector('meta[name="invoicer-mode"]')?.getAttribute('content') === 'desktop';

/**
 * A one-off message for the sign-in screen (e.g. after a backup is restored and
 * everyone has to sign in again). Kept in sessionStorage so it survives the redirect.
 */
const LOGIN_NOTICE_KEY = 'invoicer_login_notice';
export function setLoginNotice(message) {
  try { sessionStorage.setItem(LOGIN_NOTICE_KEY, message); } catch { /* ignore */ }
}
export function readLoginNotice() {
  try { return sessionStorage.getItem(LOGIN_NOTICE_KEY) || ''; } catch { return ''; }
}
export function clearLoginNotice() {
  try { sessionStorage.removeItem(LOGIN_NOTICE_KEY); } catch { /* ignore */ }
}

/** "Backup restored" sentence built from the server's answer to a restore. */
export function restoreSummary(result) {
  const c = result.counts || {};
  const count = (n, word) => `${n ?? 0} ${word}${n === 1 ? '' : 's'}`;
  const admins = (result.admins || []).join(', ');
  return `Backup restored${result.company_name ? ` for ${result.company_name}` : ''}: ` +
    `${count(c.invoices, 'invoice')}, ${count(c.products, 'product')}, ${count(c.customers, 'customer')}, ${count(c.users, 'user')}. ` +
    `Sign in with your existing username and password${admins ? ` (administrator: ${admins})` : ''}.`;
}
