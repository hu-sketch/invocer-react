/**
 * Wording and small helpers for the subscription screens.
 * `license` is the object from GET /api/license/status.
 */
import { fmtDate } from './format.js';

/** "ends today" / "1 day left" / "23 days left" (days_left counts whole days after today). */
export const daysLeftText = (n) => (n <= 0 ? 'ends today' : n === 1 ? '1 day left' : `${n} days left`);

/**
 * One description of the current plan, used by the banner, the sidebar and the pages.
 * tone: 'blue' (trial) | 'green' (paid) | 'amber' (ending soon) | 'red' (ended)
 */
export function describeLicense(license) {
  if (!license || license.state === 'setup') return null;
  const until = fmtDate(license.expires_at);
  if (license.locked) {
    if (license.tampered) return { tone: 'red', badge: 'Activation needed', title: 'This app needs to be activated again', short: 'Activation needed' };
    return license.paid
      ? { tone: 'red', badge: 'Expired', title: 'Your subscription has ended', short: 'Subscription ended' }
      : { tone: 'red', badge: 'Trial ended', title: 'Your free trial has ended', short: 'Trial ended' };
  }
  const left = daysLeftText(license.days_left);
  if (license.state === 'trial') {
    return { tone: license.days_left <= 2 ? 'amber' : 'blue', badge: 'Free trial', title: `Free trial: ${left}`, short: `Free trial · ${left}`, until };
  }
  const soon = license.days_left <= 7;
  return {
    tone: soon ? 'amber' : 'green',
    badge: soon ? 'Ending soon' : 'Active',
    title: soon ? `${license.plan_label} plan: ${left}` : `${license.plan_label} plan is active`,
    short: soon ? `${license.plan_label} · ${left}` : `Valid until ${until}`,
    until,
  };
}

/** The text a shop sends to the seller to ask for a voucher. */
export function requestMessage(license, companyName) {
  return [
    `Hello${license?.vendor?.name ? ` ${license.vendor.name}` : ''}, I would like a voucher for Invoicer Pro.`,
    companyName ? `Shop: ${companyName}` : null,
    `App ID: ${license?.app_id || ''}`,
  ].filter(Boolean).join('\n');
}

/** wa.me link with the request filled in, or null if the seller gave no WhatsApp number. */
export function whatsappLink(license, companyName) {
  const number = license?.vendor?.whatsapp;
  return number ? `https://wa.me/${number}?text=${encodeURIComponent(requestMessage(license, companyName))}` : null;
}

/** Copy text to the clipboard. Works on plain http too (phones on the shop Wi-Fi). */
export async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall through to the old way */ }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    el.remove();
    return ok;
  } catch {
    return false;
  }
}
