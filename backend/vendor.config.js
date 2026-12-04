/**
 * vendor.config.js – YOUR details as the seller. Fill these in before you build the installer.
 *
 * Shops see them on the Subscription page and on the lock screen, so they know who to
 * pay and where to send their App ID. Anything left empty is simply not shown.
 */
module.exports = {
  seller: {
    name: '',      // e.g. 'Hussain Software'
    phone: '',     // shown as written, e.g. '+91 98765 43210'
    whatsapp: '',  // digits only with country code, e.g. '919876543210'. Adds a "Send on WhatsApp" button.
    email: '',
    upi: '',       // e.g. 'yourname@okhdfcbank'. Shown next to the plan prices.
    note: '',      // one short line, e.g. 'Cash or UPI accepted. Voucher sent within 1 hour.'
  },

  // Prices are free text shown to the shop ('₹499', '₹4,999 – save 2 months'). Leave price '' to hide it.
  plans: [
    { name: 'Monthly', price: '' },
    { name: 'Yearly',  price: '' },
  ],
};
