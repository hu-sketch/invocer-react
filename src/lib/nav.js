/**
 * Navigation + role access map. Single source of truth for which role sees
 * which module; route guards in App.jsx use the same `roles` arrays.
 */
export const ROLE_LABELS = { admin: 'Administrator', sales: 'Sales', inventory: 'Inventory' };

export const ROLE_DESCRIPTIONS = {
  admin:     'Full access: users, settings, audit log, and every module.',
  sales:     'Point of sale, invoices, payments, customers, and their own sales reports.',
  inventory: 'Products, stock adjustments, suppliers, purchase orders, and stock reports.',
};

export const NAV = [
  {
    title: 'Overview',
    items: [{ to: '/app', label: 'Dashboard', icon: '◧', roles: ['admin', 'sales', 'inventory'], end: true }],
  },
  {
    title: 'Sales',
    items: [
      { to: '/app/sales/new',       label: 'New Invoice', icon: '＋', roles: ['admin', 'sales'] },
      { to: '/app/sales/invoices',  label: 'Invoices',    icon: '🧾', roles: ['admin', 'sales'] },
      { to: '/app/sales/customers', label: 'Customers',   icon: '👥', roles: ['admin', 'sales'] },
      { to: '/app/sales/reports',   label: 'Sales Report', icon: '📈', roles: ['admin', 'sales'] },
    ],
  },
  {
    title: 'Inventory',
    items: [
      { to: '/app/inventory/products',        label: 'Products',        icon: '📦', roles: ['admin', 'inventory'] },
      { to: '/app/inventory/stock',           label: 'Stock Ledger',    icon: '⇅',  roles: ['admin', 'inventory'] },
      { to: '/app/inventory/purchase-orders', label: 'Purchase Orders', icon: '🚚', roles: ['admin', 'inventory'] },
      { to: '/app/inventory/suppliers',       label: 'Suppliers',       icon: '🏭', roles: ['admin', 'inventory'] },
      { to: '/app/inventory/reports',         label: 'Stock Report',    icon: '📊', roles: ['admin', 'inventory'] },
    ],
  },
  {
    title: 'Administration',
    items: [
      { to: '/app/admin/users',    label: 'Users & Roles', icon: '🛡', roles: ['admin'] },
      { to: '/app/admin/settings', label: 'Settings',      icon: '⚙', roles: ['admin'] },
      { to: '/app/admin/subscription', label: 'Subscription', icon: '🎟', roles: ['admin'] },
      { to: '/app/admin/audit',    label: 'Audit Log',     icon: '🕑', roles: ['admin'] },
    ],
  },
];

/** NAV filtered to what a role can see (empty sections dropped). */
export const navFor = (role) =>
  NAV.map(s => ({ ...s, items: s.items.filter(i => i.roles.includes(role)) })).filter(s => s.items.length);
