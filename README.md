# MyFiWallet

A personal finance app built with React and Firebase. Track what comes in and goes out, the bills that recur, what you owe and are owed, and whether the month ahead works — in English or Greek, on a phone or a desktop, online or off.

🔗 **Live app:** [myfiwallet.netlify.app](https://myfiwallet.netlify.app)

---

## Features

- **Overview** — balance, will the money last until pay day, what needs doing today, the month and your position, at a glance
- **Transactions** — log and categorize income and expenses, transfers between your own accounts, saved payees, a ledger and a calendar view
- **Incomes** — salary and other expected income, with what arrived and what is late
- **Bills** — recurring payments you tick off when paid, with variable amounts, instalments, custom intervals, pauses, a clearing bill and paying ahead
- **Banks & cash** — each account's balance from your own readings, and what went missing without a record
- **Analytics** — where the money goes, from many angles: net worth, what changed, each category over time, pace of the month, savings rate, committed vs free, and where income comes from
- **Planner** — "Will I make it?": the months ahead from your pay day, bills, debts and the amounts you plan, with spending limits per category
- **Budgets** — this month's spending limits: how much is left in each, and per day
- **Goals & investments** — savings targets with deadlines, deposits and withdrawals
- **Debts & loans** — money between people and bank loans with interest, fixed or floating
- **Business** — for a small shop: a daily closing (turnover, expenses, profit), month figures and a calendar; switched on in Settings
- **Statement** — a statement for any period, as a PDF or on paper
- **Your data** — download everything as one Excel file, a sheet for each thing
- **Demo** — a visitor sees the whole app filled with invented data, with a guided tour; nothing is saved
- **Currencies** — EUR, USD, GBP or CHF, with live exchange rates
- **Languages** — English and Greek
- **Themes** — light and dark
- **PWA** — installable, opens offline and keeps new entries until you are back online; after a deploy it offers the new version, and waits while you fill in a form
- **Accounts** — email and password, or Google Sign-In

---

## Tech Stack

| Layer | Tools |
|-------|-------|
| Framework | React 19 + TypeScript |
| Build | Vite, vite-plugin-pwa (Workbox) |
| Server state | TanStack Query (React Query) |
| Forms | Formik + Yup |
| UI | Bootstrap 5 + Reactstrap + React Icons, CSS Modules |
| Charts | Recharts |
| Dates | date-fns, react-datepicker |
| Languages | i18next (English, Greek) |
| Backend | Firebase (Auth + Firestore, with an on-disk offline cache) |
| Testing | Vitest + Testing Library (6,800+ tests) |

---

## Getting Started

### Prerequisites

- Node.js 20.19+ or 22.12+ (what Vite needs)
- A [Firebase](https://firebase.google.com) project with Auth (email and Google) and Firestore enabled
- An [Exchange Rate API](https://www.exchangerate-api.com) key

### Installation

```bash
git clone https://github.com/IGiontis/financial-wallet.git
cd financial-wallet
npm install
```

### Environment Variables

Copy `.env.example` to `.env` in the root of the project and fill in the values from your Firebase project settings and Exchange Rate API dashboard.

| Variable | Needed | What it is |
|---|---|---|
| `VITE_FIREBASE_API_KEY`, `_AUTH_DOMAIN`, `_PROJECT_ID`, `_STORAGE_BUCKET`, `_MESSAGING_SENDER_ID`, `_APP_ID` | yes | the Firebase web app's settings |
| `VITE_EXCHANGE_RATE_API_KEY` | yes | live exchange rates |
| `VITE_FIREBASE_MEASUREMENT_ID` | no | Google Analytics, only after the visitor accepts it; without it analytics are off |
| `VITE_APPCHECK_SITE_KEY` | no | App Check (a score-based reCAPTCHA Enterprise key); without it App Check is off |
| `VITE_APPCHECK_DEBUG_TOKEN` | no | App Check on your own machine; never commit or share it |

### Firestore

The app uses these collections: `users`, `transactions`, `categories`, `budgets`, `investmentGoals`, `investmentContributions`, `bills`, `billPayments`, `debts`, `debtPayments` and `businessEntries`. Small per-user settings (incomes, planner lines, bank readings, businesses) live on the user document.

Security rules are set in the Firebase Console; `scripts/rules/` holds a copy for their tests (`npm run rules:test`). Every document carries a `userId`; restrict each collection so users can only read and write their own documents. A new collection does nothing until it has rules.

### Running Locally

```bash
npm run dev
```

The service worker is off in development. To try offline mode and the update prompt, build and preview:

### Building for Production

```bash
npm run build
```

### Preview Production Build

```bash
npm run preview
```

---

## Testing

```bash
npm run test        # run all tests
npm run test:watch  # re-run on save
npm run test:ui     # open Vitest UI
npm run coverage    # generate coverage report
npx tsc -b          # type-check the whole project
```

---

## Deployment

This project is deployed on [Netlify](https://netlify.com). To deploy your own instance:

1. Push the repo to GitHub
2. Connect the repo to Netlify, with **Production branch** `live`: GitHub moves it forward when every check has passed (`.github/workflows/checks.yml`)
3. Set the environment variables in **Netlify → Site Settings → Environment Variables**
4. Set the build command to `npm run build` and the publish directory to `dist`

After a deploy, open apps show a "New version" prompt.

### Going back to the previous version

When a deploy breaks something, bring the last good one back first and look for the cause after:

1. **Netlify → Deploys**: open the last deploy that worked and press **Publish deploy**. It is live at once, with no new build.
2. On the same list press **Lock to stop auto publishing**. Without it the next push goes live over it.
3. Fix the problem and push, then press **Unlock to start auto publishing** and publish the new deploy.

Open apps offer the older version like any other update. Netlify keeps old deploys for 30 days on the free plan. A rollback changes the app only, never the data in Firestore or the security rules.

---

## Project Structure

```
src/
├── features/       # One folder per area: overview, transactions, incomes, bills,
│   │               #   accounts (banks & cash), analytics, plannerPage, budgets,
│   │               #   budget (goals' and investments' logic), goals, debts, business, calendar,
│   │               #   names, categories, statement, settings, tour, auth,
│   │               #   legal, layout, errors
│   └── <feature>/  #   pages, components, React Query hooks and pure utils
├── firebase/       # Firebase config, auth, Firestore access, exchange rates
├── shared/         # Cross-feature components, hooks, types and utils
├── i18n/           # English and Greek translations
├── demo/           # The public demo: invented data and the guided tour
├── styles/         # Design tokens, type scale, theme
├── context/        # React context providers (auth, theme)
├── lib/            # Router, query client, update and offline recovery
└── test/           # Vitest setup
```

---

## License

MIT
