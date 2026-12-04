# Invoicer Pro

Role-based billing, inventory and administration for small businesses.
React 18 + Vite on the front end, Express + SQLite (sql.js, no native build) on the back end.
Everything runs locally; your data lives in a single file, `backend/invocer.db`.

## Modules

| Module | Who | What |
|---|---|---|
| **Sales** | `admin`, `sales` | Point-of-sale invoicing with GST and discounts, part payments (cash / UPI / card / bank), customer ledger with outstanding balances, invoice PDFs, sales reports with CSV export. Sales staff see only their own figures in reports. |
| **Inventory** | `admin`, `inventory` | Products with SKU, category, cost and selling price, GST rate and reorder level; a full stock ledger; adjustments with reasons; suppliers; purchase orders that add stock when received; stock-value and reorder reports. |
| **Admin** | `admin` | Users and roles (create, deactivate, reset passwords), company and tax settings, discount limit for sales staff, session length, audit log of every action, backup and restore, subscription and vouchers. |

Every role gets its own dashboard.

The app is sold as a subscription: a **7-day free trial**, then prepaid **vouchers** (monthly, yearly, …) that you
create yourself. See [Selling Invoicer Pro](#selling-invoicer-pro-free-trial-and-vouchers).

### Business rules enforced by the server
- Prices, tax and totals are always calculated on the server. The client can't set prices.
- An invoice is atomic: if any line is out of stock, nothing is saved and no stock moves.
- Every stock change is written to the ledger (opening, sale, purchase, adjustment, void).
- Only admins can void invoices. Voiding returns the items to stock and keeps a record.
- Sales staff can't discount beyond the admin-set maximum (default 10%).
- Products with history are archived rather than deleted.
- The last active admin can't be demoted or deactivated.

### Security
- Passwords are hashed with scrypt. Sessions are random tokens stored hashed and expire (12h by default).
- Every API route checks the caller's role on the server.
- Login locks for 15 minutes after 5 failed attempts.
- Accounts are created by an admin (no public sign-up). Admin password resets sign the user out everywhere.

## Getting started

Requires **Node.js 18+**.

```bash
npm run setup      # install dependencies
npm run seed       # optional: load demo data (only runs on an empty database)
npm start          # API on :3001 + Vite dev server on :5173
```

Open http://localhost:5173 and sign in.

| Username | Password | Role |
|---|---|---|
| `admin` | `admin123` | Administrator (**change this after first login**) |
| `priya`, `arjun` | `demo1234` | Sales (demo data only) |
| `kavya` | `demo1234` | Inventory (demo data only) |

### Production-style run
```bash
npm run serve      # builds the frontend and serves it from the API on http://localhost:3001
```

## Desktop app (Windows) for customers

Customers don't need Node, npm or a terminal. They run one installer.

```bash
npm run dist:win     # → release/Invoicer-Pro-Setup-<version>.exe
```

This works on Windows natively, and on Linux/WSL/macOS without Wine (see `build/wine-shim/`).
Give customers the single `Invoicer-Pro-Setup-*.exe` file. You don't need `release/win-unpacked/` or the `.blockmap` file.

**What the customer gets**
- A normal installer with Start-menu and desktop shortcuts and an uninstaller in *Apps & features*.
- On first launch, a **"Welcome — set up your business"** screen where the owner creates the admin account. There is no default password.
- A **7-day free trial** that starts when the workspace is created. After it, the app asks for a voucher (see below).
- Data stored in `%APPDATA%\Invoicer Pro\invocer.db`. It survives upgrades; installing a newer `Setup.exe` over the old one keeps all data.
- A copy of the data is saved automatically once a day in `%APPDATA%\Invoicer Pro\backups` (the last 14 days are kept).
- **File → Save a backup copy…**, **File → Restore from a backup…** and **File → Open data folder**.
- **Help → Subscription and vouchers…**, and **Help → About** shows the plan and the App ID.
- **Help → Connect other devices**: phones and other PCs on the same Wi-Fi can use the app in a browser at the address shown (e.g. `http://192.168.1.20:3001`) while the app runs on the main PC. Windows asks once to allow network access; choose *Private networks*.

**If Windows blocks the installer (code signing)**
The installer is currently **unsigned**: it carries no proof of who made it. What Windows does with it depends on the PC.

| The PC | What happens with an unsigned installer |
|---|---|
| Windows 10, or Windows 11 with Smart App Control **off** | If the file came from the internet or a chat app, a blue "Windows protected your PC" box (SmartScreen). Click *More info → Run anyway*. Copied from a pen drive there is usually no warning. |
| Windows 11 with **Smart App Control on** (Windows turns it on by itself on many PCs that came with Windows 11) | Microsoft's online check decides file by file. If it does not recognise the file, the installer is **blocked and there is no "Run anyway" button**. It cannot be predicted: on the build PC the 3.0.0 installer was accepted and the 3.1.0 installer was blocked. |

To see which case a PC is in: Windows Security → App & browser control → Smart App Control.
The blocks are listed in Event Viewer → Applications and Services Logs → Microsoft → Windows → CodeIntegrity → Operational (event 3077).

Only a signature settles the second case. The choices (checked November 2026; prices and rules change):
- **A code-signing certificate** from a certificate company (Sectigo, DigiCert, SSL.com, Certum and others), issued to you as a person or to your business after an identity check. Resellers charge roughly US$70–230 a year, and the key lives on a USB token or a cloud service. Then add it to `build.win` in `package.json` (see the electron-builder "Code Signing" docs). No app code changes are needed.
- **Microsoft Store.** Registration is free and Microsoft signs the app for you. The app has to be packaged as MSIX (not set up in this project yet) and shops install it from the Store.
- **Azure Artifact Signing** (formerly Trusted Signing) is Microsoft's own signing service, but it has only taken individual developers from the USA and Canada, so check its current rules first.

Turning Smart App Control off on a PC also lets the installer run, but it removes that protection for every other program too, and switching it back on has not always been possible. That is the PC owner's decision, not something to do quietly during an installation.

**Trying a new build on a PC where the installer is blocked (your own PC only)**
- In the browser, with no Windows program involved: `npm run serve`, then open http://localhost:3001. It uses the development data in `backend/`.
- A copy of Invoicer Pro that is already installed keeps working, because Windows goes on trusting the program files it approved. `npm run update:this-pc` replaces only the app code inside that installed copy with the latest build (`npm run dist:win` first). It keeps the installer's version and a copy of the data, and `npm run update:this-pc -- --undo` goes back. This steps around Windows' check instead of satisfying it, so use it only for your own code on your own PC, never on a customer's.

**Bumping the version:** change `"version"` in `package.json` before each release, so customers can tell builds apart.

**QA snapshot mode (developers):** `INVOICER_DATA_DIR=<tmp> INVOICER_SNAPSHOT_DIR=<out> INVOICER_SNAPSHOT_LOGIN=user:pass INVOICER_SNAPSHOT_ROUTES=/app,/app/sales/new npx electron .` renders pages in a hidden window, saves PNG screenshots, and quits.

### Backup, restore and moving to a new computer
A backup is one `.db` file holding everything: users, products, invoices, settings and the subscription.

- **Backup:** Settings → Data & backup → *Download backup* (or File → Save a backup copy… in the desktop app).
  It also works from the lock screen, so a shop can always get its data out.
- **Automatic backups:** once a day a copy is written to the `backups` folder next to the database; the last 14 are kept.
- **Restore on the same computer:** Settings → Data & backup → *Restore from a backup file…*. The file is checked first,
  the data being replaced is saved as `backups/before-restore-<date>.db`, and everyone signs in again.
- **Move to a new computer:** download a backup on the old PC, install Invoicer Pro on the new PC, and on its first screen
  choose **Restore from a backup file**. Users and passwords stay the same and the remaining subscription comes along.
  The last four characters of the shop's App ID are different on the new PC, so the next voucher must be made for the new App ID.

Restoring never loses paid time: if the backup is older than the last renewal, the later expiry date is kept.

Run `npm run seed` only while the server is stopped. The running server keeps the database in memory.

## Selling Invoicer Pro: free trial and vouchers

### How it works for a shop
1. They install the app and create their workspace. A **7-day free trial** starts; no code is needed.
2. A reminder strip shows how many days are left. When the time is over the app shows a lock screen.
   **Nothing is deleted**: the data just waits, and a backup can still be downloaded.
3. The lock screen and the Subscription page show the shop's **App ID** (like `7K3M-9QXD-4T2B`) with a
   *Send on WhatsApp* button. They send it to you and pay you (cash or online).
4. You make a **voucher code** for that App ID and send it back. They paste it and press **Activate**.
   The time is added on top of whatever they have left, so renewing early never wastes days.

Plans run to the end of the day, so a shop is never locked in the middle of billing.

### One-time setup (you, the seller)
```bash
npm run vendor:keygen          # creates your secret signing key. Already done on this PC.
```
- `vendor/keys/license-private.pem` is your **secret key**. Whoever has it can make free vouchers.
  **Back it up** (pen drive, private cloud folder). If you lose it you cannot make vouchers for apps you already sold.
  It is git-ignored and is never included in the installer.
- Fill in `backend/vendor.config.js` with your name, phone, WhatsApp number, UPI ID and prices. Shops see these on the lock screen.
- Build the installer: `npm run dist:win`.

### Making vouchers
```bash
npm run voucher                                   # asks: App ID, plan, customer name, amount received
npm run voucher -- --id 7K3M-9QXD-4T2B --plan yearly --customer "Sharma Electronics" --paid 4999
npm run voucher -- list                           # your customers and when each plan runs out
npm run voucher -- check <code>                   # what a voucher contains
npm run voucher -- help                           # every option
```

| Plan | Gives |
|---|---|
| `monthly` | 1 month |
| `quarterly` | 3 months |
| `halfyear` | 6 months |
| `yearly` | 12 months |
| `trial` | 7 more free days (add `--days 14` for a longer one) |
| `--days N` / `--months N` | any length |
| `--until 2027-03-31` | sets the exact last day |

Every voucher is tied to one shop and one computer, works once, and must be entered within 30 days
(`--use-within N` to change). Each one is recorded in `vendor/ledger.json`, your private customer list
(git-ignored; back it up with the key).

### Special cases
| Situation | What to do |
|---|---|
| Shop moved to a new PC | Nothing: their plan moved with the backup. Their App ID has changed, so use the new one for the next voucher. |
| "This voucher was made for a different computer" | Ask for the App ID shown on that screen and make a new voucher, or add `--any-computer`. |
| Customer lost the code | It is in `vendor/ledger.json`; send it again (it still works only once). |
| Promo code for everybody | `npm run voucher -- --any-shop --plan trial --days 14 --use-within 30`. Works once in every shop until the use-by date, so share it with care. |
| Shop's PC date was wrong and the app locked early | `npm run voucher -- --id <App ID> --until <their correct last day> --plan monthly` repairs it. |
| Shop reinstalled or started again and sees "trial ended" | The free trial is given once per computer. Send a `--plan trial` voucher if you want to give more time. |
| Your own PC says "trial ended" while developing | Make yourself a voucher. The App ID is on the lock screen. |

### What protects you (and what does not)
- Vouchers are digitally signed. Only your secret key can create them; the app contains only the public half.
- A voucher for one shop does not work in another, and cannot be used twice.
- Changing the Windows date, editing the database file, or deleting the data to get a new trial does not give extra days.
- This stops ordinary sharing and tricks. It is an offline app, so a skilled programmer who modifies the program itself
  could still bypass it; that is true of every offline licence. Keep the GitHub repository **private**, and consider
  code signing (above).

Run `npm test` to check the subscription and backup logic (19 tests, uses a throw-away database).

## Upgrading from v2
On first start the server migrates the old database automatically. Plaintext passwords are hashed, `inventory` becomes `products` (with generated SKUs and opening-stock ledger entries), and old invoices are preserved.

## Project layout
```
electron/            desktop shell (embedded server, app window, menus, backup, LAN dialog)
build/               installer icon + wine-shim (build helper)
scripts/dist-win.cjs builds the Windows installer
scripts/update-installed.cjs  npm run update:this-pc (see "If Windows blocks the installer")
vendor/              SELLER ONLY, never shipped: keygen.cjs, voucher.cjs, keys/ (secret), ledger.json (customers)
tests/               npm test: subscription + backup tests
backend/
  server.js          Express app, subscription gate, mounts route modules, serves dist/ in production
  db.js              sql.js wrapper, schema, migrations, defaults
  lib.js             auth middleware, validation, audit log, stock ledger helper
  security.js        scrypt hashing, tokens, password policy
  license.js         free trial, voucher activation, clock and tamper protection
  voucher-codec.js   App ID and voucher formats (shared with vendor/voucher.cjs)
  license-public-key.js  public half of your signing key (generated)
  vendor.config.js   your contact details and prices, shown to shops
  backup.js          restore a backup, automatic daily backups
  seed.js            demo data
  routes/            auth · license · admin · sales · inventory · reports
src/
  App.jsx            routes + role guards + lock screen (code-split per page)
  layout/            app shell (sidebar, topbar, reminder strip)
  context/           AuthContext (session, settings), LicenseContext (plan), UIContext (theme, toasts, confirm)
  components/ui/     shared UI kit (cards, modals, badges, charts…)
  components/license/ App ID box, voucher form, reminder strip
  lib/               api client, formatting, invoice maths, PDF, CSV, nav/roles, licence wording
  pages/             landing, login (+ first-run setup / restore), lock screen, dashboard, profile
  modules/
    sales/           POS, invoices, customers, sales report
    inventory/       products, stock ledger, purchase orders, suppliers, stock report
    admin/           users & roles, settings (+ backup/restore), subscription, audit log
```

## Ideas for a next module
- **Accounts / Finance:** expenses, supplier payments (accounts payable), profit and loss, GSTR-1 export.
- **Returns and credit notes:** partial returns against an invoice instead of a full void.
- **Multi-branch:** stock per location, with transfers between branches.
