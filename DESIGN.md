# Design rules

Every screen in this app uses one design system. New screens and new phases must use these
components and rules, not one-off styles. You can see all of it in the app at
**Settings > Style guide** (owner only, `src/app/admin/settings/style`).

## Where things live

| What | File |
|---|---|
| Colors, type sizes, weights, corners, shadows, motion | `src/app/globals.css` (the one theme file) |
| Font (Inter) | `src/app/layout.tsx` (`next/font/google`, variable `--font-inter`) |
| Buttons, inputs, fields, cards, badges, tabs, notices, empty states, skeletons | `src/components/ui/index.tsx` |
| Ask before money/deletes (`ask`, `askText`) | `src/components/confirm.tsx` |
| Short "saved" messages with Undo (`toast`) | `src/components/toast.tsx` |
| Bottom sheet on phones / dialog | `src/components/sheet.tsx`, `src/components/dialog.tsx` |
| The "⋯" menu for extra page actions | `src/components/more-menu.tsx` |
| Dashboard tiles with trend line | `src/components/stat-card.tsx` |
| Back-office sidebar, top bar, Ctrl K search, + New, notifications | `src/components/admin-shell.tsx`, `src/lib/nav.ts` |
| Member and coach app shell (bottom tabs) | `src/components/mobile-shell.tsx` |
| Date, time and money formats | `src/lib/utils.ts` (`fmtDate`, `fmtTime`, `fmtDateTime`, `money`, `relDays`) |

## Color

- White page (`bg-bg`), near-black text (`text-ink`), one gray scale: `subtle`, `line`, `line-strong`, `muted`.
- ONE brand color from Settings > Gym & branding (`--brand`). Use it sparingly: primary buttons,
  the active menu item, links, focus rings, the main chart line. Text on it (`text-brand-fg`)
  switches to white or black automatically, so any gym's color stays readable.
- Status colors mean status only, never decoration: green success, amber warning, red danger, blue info.
- Dark mode only on the kiosk and the TV board (`.theme-dark`, same tokens).

## Type

- Inter. Sizes: `text-xs` 13px (small notes only), `text-sm` 14px (tables, secondary text, buttons),
  `text-base` 16px (body and every input, so iPhones don't zoom), `text-lg` 20px (section titles),
  `text-2xl` 24px (page titles), `text-3xl`/`text-4xl` 32 to 40px (big numbers).
- Weights 400, 500, 600 only (`font-bold`/`font-black` are mapped to 600).
- Sentence case everywhere. No ALL CAPS labels, no `uppercase`, no letter-spacing on labels.
- Money, counts and times use tabular numbers (`tabular-nums`; tables get it automatically).
- No `text-[11px]` style one-off sizes.

## Shape and space

- 4px spacing grid (4, 8, 12, 16, 24, 32, 48).
- Corners: 8px (`rounded-lg`) for buttons, inputs and small things; 12px (`rounded-xl`) for cards.
- 1px light borders (`border-line`). No shadows on cards or buttons. Shadows only on things that
  float (menus, dialogs, bottom sheets, toasts): `shadow-[var(--shadow-float)]`.
- Icons: Lucide, 20px in navigation, always with a text label (icon-only buttons get `aria-label`).
- Motion: 150 to 200 ms, nothing bouncy; `prefers-reduced-motion` turns it off (in globals.css).

## Components

- **Buttons** (`Button`, `ButtonLink`, `buttonClass`): `primary`, `secondary` (outlined), `ghost`,
  `danger`. At most ONE primary per screen or dialog; other page actions go in `MoreMenu` ("⋯").
  Labels say exactly what happens ("Book class", "Save changes", "Charge $159.00"), never "Submit"/"OK".
  44px tall on phones and touch screens.
- **Forms**: one column, `Field` (label above, hint under, `error` inline in red saying how to fix it),
  mark optional fields "(optional)", right keyboard (`type="email"`, `type="tel"`, `inputMode="numeric"`),
  native date/time pickers. Every field has a label (visible, or `aria-label` for a search box).
- **Tables**: light header, numbers right-aligned, the whole row opens the record. On phones show
  stacked cards instead of the table (see People).
- **Status badges** (`StatusBadge`, `statusTone`): Active green, Trial blue, Frozen gray,
  Past due amber, Cancelled gray outline, Lead purple. `RiskDot` always shows its word.
- **Empty states** (`Empty`): simple icon, one sentence, one button.
- **Loading**: skeletons shaped like the content (`Skeleton`, `PageSkeleton`, `loading.tsx`), not spinners.
  A small spinner inside a button while it works is fine.
- **Feedback**: `toast("Saved")`, with `undo` where undoing is safe (6 seconds). A disabled `Button` with a
  `title` stays tappable and a tap shows the reason; `ActionButton` takes `disabledReason`.
- **Button states**: normal, pressed (slight shrink), working (`busy`: spinner + "Saving…"), done (`done`: tick +
  "Saved"), disabled (faded, says why). `SubmitButton` and `ActionButton` do this for you and ignore a second tap
  while working, so nothing is booked or charged twice.
- **Confirmations** only for money and deletes, stating the exact result:
  `ask({ title: "Charge Maria Lopez $159.00?", confirm: "Charge $159.00" })`. Never `window.confirm`.
- **Phones**: bottom sheets (`Sheet`, `Dialog` and `ask` become sheets under 640px). The phone Back button
  closes the open sheet, menu or search first (`useBackToClose`).
- **Long lists**: `ShowMore` shows the first few rows and "Show 10 more". **Long sections**: `PhoneFold` folds a
  card to one tappable row on phones (always open on bigger screens). Groups of the same kind (My tasks) use
  chips with counts on phones; the week schedule shows one day at a time with a day strip.
- **Main action on phones**: `FormActions` makes Save a sticky bar at the bottom (above the tab bar);
  editors with their own Save do the same (`data-actionbar`). Toasts sit above both.
- **Formats**: dates "Thu, Dec 10" (year only when it isn't this year), times "6:00 PM",
  money "$1,234.00", relative "2 days ago". Never show raw ids, "null", "undefined" or 2026-12-10.

## Layout and navigation

- Back office: left sidebar (Today, People, Leads, Schedule, Workouts, Messages, Billing, Reports |
  Marketing, Store, Staff, Settings), collapsible to icons. Top bar: search (Ctrl/Cmd K or /),
  "+ New" (N), notifications, profile. Esc closes menus.
- Every page: `PageHeader` with title, one line of context, ONE primary action, the rest in "⋯".
- Breadcrumbs on every screen (`src/components/breadcrumbs.tsx`).
- Member app: bottom tabs Home, Schedule, Workout, Store, Me. Booking a class is 2 taps.
- Coach app: big roster rows, one tap to check in. Kiosk: huge text, resets after 5 seconds.
  TV: high contrast. Public pages: one column, logo on top, one clear action.
- No sideways scrolling on a 360px phone, also at the largest text size. Tap targets at least 44px.
  Top bars and tab bars use fixed pixel sizes so big text can't push them off screen.
- Screen budgets on a 390x844 phone: member Home, kiosk check-in and its confirmation, booking confirmation,
  a coach roster of 12, and each step of a form fit one screen. Admin Today fits 1440x900. Every other
  screen is at most about 3 phone screens with its main action visible. Long reading pages (terms,
  privacy, the product page) are the exception.
- Slow connections: a tab tap shows the loading outline at once; offline shows a banner and retries.
  Check-in and booking give a short buzz.

## Words

Plain and the same everywhere: member, lead, class, plan, pack, freeze, check-in, waitlist.
No technical or database words on screen. Coaches never see dollar amounts.

## Checking

`/home/user/audit/audit.mjs` (in the build container) opens every screen at 390, 768, 1024 and 1440px
and reports sideways scroll, small tap targets, small inputs, ALL CAPS, odd dates and an axe
accessibility check. `measure2.mjs` measures every screen at 8 sizes (height in screens, main action visible,
sideways scroll, keyboards; `BIG=1` for largest text), `bigcheck.mjs` finds overlap at the largest text size,
`slow.mjs` times the loading outline on slow 3G, and `booktest.mjs` checks double taps and Undo.
