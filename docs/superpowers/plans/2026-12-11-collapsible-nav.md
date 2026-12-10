# Collapsible Sidebar Sections Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each sidebar group heading toggles its links open and closed, so the sidebar fits a 768px-high screen without scrolling.

**Architecture:** A pure function says which group holds the current page. `SidebarNav` keeps a set of open group labels in React state, starts with the current page's group open, and opens a group when navigation enters it from another. The heading becomes a disclosure button; the closed list is `hidden`. Tests and Cypress specs that click a link in a closed group open its group first.

**Tech Stack:** React, react-router-dom (`matchPath`), Tailwind, Vitest + Testing Library, Cypress. pnpm, Node 24.

**Spec:** [2026-12-11-collapsible-nav-design.md](../specs/2026-12-11-collapsible-nav-design.md)

All paths are relative to the worktree root `/Users/glenn/Code/octalogic/octacore-frontend-nav` (branch `feature/collapsible-nav`, off `develop` at be8d519). Run unit tests from `apps/core`.

## Global Constraints

- No new dependency. The closed list uses the `hidden` attribute; the chevron is the drawn `ChevronDownMark` from `@/components/ui/marks`.
- Several groups can be open at once (not an accordion). Open/closed state is not saved across reloads.
- Which groups and links exist, and who sees them (`roles` on a group), does not change. `NAV_GROUPS` stays as it is.
- Every interactive target is at least 44px (`min-h-11`). Group names stay Small, uppercase, tracked, Mist (`text-on-navy-muted`).
- No motion beyond hover and focus ([DESIGN.md](../../../apps/core/DESIGN.md)): the chevron flips instantly, no transition on the open/close.
- Do not commit or push. The owner was told nothing is committed unless they ask. Each task ends on a green test run instead of a commit. Leave the owner's uncommitted `package.json` change in the main checkout alone (it is not in this worktree).
- The phone menu renders the same `SidebarNav` and gets the same behaviour. The desktop sidebar and the phone sheet can both be in the DOM, so ids come from `useId`, never fixed strings.

## Review Focus

1. A route that matches no link (`/nope`, or a viewer on `/users`): every group is closed, the nav still renders, nothing throws.
2. `/` must open only Work. `Overview` is `end: true`, so the root path must not match every group.
3. The legacy `/people` redirect lands on `/resources/people`: Resources opens after the redirect.
4. Two `SidebarNav` instances in one document (desktop and phone sheet) have distinct `aria-controls` ids.
5. Keyboard: a heading is a native button (Enter and Space toggle it); links in a closed group are not in the tab order.

---

### Task 1: Which group holds the current page

**Files:**
- Modify: `apps/core/src/app/nav.ts`
- Create: `apps/core/src/app/nav.test.ts`

**Interfaces:**
- Produces: `groupLabelForPath(groups: NavGroup[], pathname: string): string | undefined`, exported from `@/app/nav`. Returns the `label` of the first group with an item that matches the pathname, or `undefined`. An item matches the way `NavLink` decides it: `matchPath({ path: item.to, end: item.end ?? false }, pathname)` is not null (`matchPath` from `react-router-dom`).

- [ ] **Step 1: Write the failing tests** in `nav.test.ts`, using `NAV_GROUPS`:
  - `it.each` of `['/', 'Work']`, `['/projects', 'Work']`, `['/projects/1', 'Work']`, `['/quotes/new', 'Work']`, `['/resources/people', 'Resources']`, `['/resources/people/1', 'Resources']`, `['/resources/leave', 'Resources']`, `['/finance/invoices', 'Finance']`, `['/countries', 'Reference data']`, `['/config', 'Admin']`, `['/planned/cash-flow', 'Planned']`.
  - `/nope` and `/resources` give `undefined`; `/projectsx` gives `undefined` (a prefix must end at a path segment).
  - With the Admin and Planned groups filtered out of the list, `/users` gives `undefined`.
- [ ] **Step 2: Run** `pnpm exec vitest run src/app/nav.test.ts`. Expected: FAIL, `groupLabelForPath` is not exported.
- [ ] **Step 3: Implement `groupLabelForPath`** in `nav.ts` as specified above.
- [ ] **Step 4: Run** the same command. Expected: PASS.

---

### Task 2: Collapsible groups in `SidebarNav`

**Files:**
- Modify: `apps/core/src/app/sidebar-nav.tsx`
- Create: `apps/core/src/app/sidebar-nav.test.tsx`
- Create: `apps/core/src/test/nav.ts`
- Modify (existing tests, open the group a link is in before using it): `apps/core/src/app/app.test.tsx`, `apps/core/src/features/planned/planned.test.tsx`, `apps/core/src/app/error-boundary.test.tsx`
- Modify: `apps/core/DESIGN.md` (the Navigation section, one sentence)

**Interfaces:**
- Consumes: `groupLabelForPath` from Task 1; `useLocation` from `react-router-dom`; `ChevronDownMark` from `@/components/ui/marks`.
- Produces, in `apps/core/src/test/nav.ts`: `openAllNavGroups(nav: HTMLElement): Promise<void>`, which clicks every `button[aria-expanded="false"]` inside `nav` with `userEvent`.
- Produces, in the DOM, per group: `<button type="button" aria-expanded aria-controls={listId}>` holding the group label and the chevron, followed by `<ul id={listId} aria-labelledby={buttonId} hidden={!open}>`. The button's accessible name is the group label. `listId` and `buttonId` derive from one `useId()` call in `SidebarNav` plus the group index.

- [ ] **Step 1: Write the failing component tests** in `sidebar-nav.test.tsx`. Render `SidebarNav` inside `AuthTestProvider` (from `@/test/auth`) and `MemoryRouter`, with a `<Link>` rendered beside it to navigate. Tests, named and asserting:
  - `starts with only the current page's group open`: at `/projects`, the Work button has `aria-expanded="true"` and the other five (an admin sees six groups) are `"false"`; `getByRole('link', { name: 'Projects' })` is found and `queryByRole('link', { name: 'People' })` is null (hidden lists are not in the role tree).
  - `opens only Work at the root`: at `/`, exactly one button has `aria-expanded="true"`, and it is Work.
  - `opens a group when its heading is clicked, and closes it again`: click Resources, `People` is found; click Resources again, it is gone. Work stays open throughout (two open at once).
  - `works from the keyboard`: focus the Finance button (`.focus()`), `await user.keyboard('{Enter}')` opens it and `' '` (space) closes it; focus stays on the button. With Resources closed, `await user.tab()` from the Resources button moves focus to the Finance button, not to a `People`, `Allocation` or `Leave` link.
  - `opens the group navigation enters, and leaves the others alone`: start at `/projects`, click the beside-the-nav `<Link to="/finance/invoices">`; Finance becomes expanded and Work stays expanded.
  - `keeps a group closed while navigating inside it`: at `/projects`, close Work, click a beside-the-nav `<Link to="/clients">`; Work is still closed. Then navigate to `/finance/invoices` and back to `/projects`; Work is open again.
  - `has every group closed on a route that matches no link`: at `/nope`, no button has `aria-expanded="true"`, and `getByRole('navigation', { name: 'Main' })` is present.
  - `shows a viewer no Admin or Planned group`: at `/users` as `{ ...adminUser, role: 'viewer' }` (`adminUser` from `@/test/fixtures/users`), only Work, Resources, Finance and Reference data buttons exist and none is expanded.
  - `gives two instances different ids`: render two `SidebarNav` in one tree; the set of every `aria-controls` value has the size of the number of buttons.
- [ ] **Step 2: Run** `pnpm exec vitest run src/app/sidebar-nav.test.tsx`. Expected: FAIL (the headings are not buttons yet).
- [ ] **Step 3: Implement the toggles in `sidebar-nav.tsx`.**
  - State: `open: ReadonlySet<string>` of group labels, initialised with `groupLabelForPath(groups, pathname)` when that is defined. `pathname` comes from `useLocation()`; `groups` is the role-filtered list already computed there.
  - When the current group label changes to a defined value, add it to `open` (never remove anything). Keyed on the label, not the pathname, so moving around inside a group the person closed does not reopen it.
  - Replace the `<p>` heading with `<button type="button">` (same Small/uppercase/tracked/Mist classes, plus `flex min-h-11 w-full items-center justify-between text-left hover:text-on-navy`), the label first and `ChevronDownMark` last (`flex-none`, `rotate-180` when open, no transition). The list gets `hidden={!isOpen}`.
  - Spacing starting values, tuned in Task 4: the groups' column `gap-8` becomes `gap-1`, and the logo link gets `mb-6` so the logo keeps its air.
- [ ] **Step 4: Run** `pnpm exec vitest run src/app/sidebar-nav.test.tsx`. Expected: PASS.
- [ ] **Step 5: Add `openAllNavGroups`** in `apps/core/src/test/nav.ts`.
- [ ] **Step 6: Run the nav-related suites** `pnpm exec vitest run src/app src/features/planned`. Expected: FAIL only in the specs that look for a link inside a group that starts closed: in `app.test.tsx` the test that lists every page in five groups and the Resources-group test; in `planned.test.tsx` the "shows an admin one Planned link" test; in `error-boundary.test.tsx` the test that clicks Categories. If anything else fails, read it before changing it.
- [ ] **Step 7: Fix those specs.** Make each test `async` and open what it needs first: `openAllNavGroups(nav)` for the every-page test; a click on the `Resources` / `Planned` / `Reference data` button for the single-group tests. Keep every existing assertion. In the `/people` redirect test, nothing changes: it must keep passing because Resources opens after the redirect (Review Focus 3).
- [ ] **Step 8: Add one sentence to the Navigation section of `DESIGN.md`**: each group name is a 44px button with a drawn chevron that shows or hides its links; only the current page's group starts open, and entering another group opens it.
- [ ] **Step 9: Run the whole core suite** `pnpm exec vitest run` from `apps/core`, then `pnpm exec nx run core:typecheck` and `pnpm exec nx run core:lint` from the worktree root. Expected: all PASS. Then `pnpm exec prettier --check apps/core/src/app apps/core/src/test apps/core/src/features/planned apps/core/DESIGN.md docs/superpowers`; if it complains, run it with `--write` on those paths.

---

### Task 3: Cypress finds links in closed groups

**Files:**
- Modify: `apps/core-e2e/src/support/commands.ts`
- Modify: `apps/core-e2e/src/e2e/app.cy.ts`, `expenses.cy.ts`, `resources.cy.ts`, `quotes.cy.ts`, `auth.cy.ts`

**Interfaces:**
- Produces: `cy.navLink(label: string): Chainable<JQuery<HTMLElement>>`. It finds the `a` in `nav[aria-label="Main"]` whose text contains `label`; if that link is not visible, it clicks the heading button whose `aria-controls` equals the id of the link's enclosing `ul`; it yields the link after asserting `be.visible`.

- [ ] **Step 1: Add the `navLink` command** with its `Cypress.Chainable` type declaration, next to `signIn` in `commands.ts`, as specified above.
- [ ] **Step 2: Replace each `cy.get(nav).contains('a', X)` that is followed by `.click()`, `.should('be.visible')` or an `aria-current` assertion** with `cy.navLink(X)` (about 35 sites across the five specs). Leave `contains('a', X).should('not.exist')` alone: they assert a link that has no entry in the nav at all. Leave the `cy.get(nav).contains('Resources').should('be.visible')` heading check as it is. Remove a spec's `nav` constant only if nothing uses it afterwards.
- [ ] **Step 3: Run the specs against a dev server of this worktree** on its own port (check with `lsof -i :3020` that nothing owns it): `pnpm exec nx serve core --port=3020` in the background, then from the worktree root `env -u ELECTRON_RUN_AS_NODE pnpm exec cypress run --project apps/core-e2e --config-file cypress.config.ts --config baseUrl=http://localhost:3020 --spec apps/core-e2e/src/e2e/app.cy.ts,apps/core-e2e/src/e2e/expenses.cy.ts,apps/core-e2e/src/e2e/quotes.cy.ts`. Expected: PASS. `resources.cy.ts` and `auth.cy.ts` need a real backend and sign-in (the specs say so at their top): run them only if the owner has one running; otherwise say in the hand-over that they were edited but not run. The `stubApi` stubs keep these three specs off the dev database; check the Cypress output shows no unstubbed request.

---

### Task 4: Tune the spacing and check the height in a real browser

**Files:**
- Modify (values only): `apps/core/src/app/sidebar-nav.tsx`
- Create then delete: `apps/core-e2e/src/e2e/nav-height.tmp.cy.ts`

- [ ] **Step 1: Write the temporary spec.** `stubApi()`, `cy.viewport(1280, 768)`, `cy.visit('/')`. Assert that the sidebar's scroller (`aside > div`) has `scrollHeight <= clientHeight` with Work open (admin), take a screenshot, then `cy.navLink('Countries')` and `cy.navLink('Users')` to open two more groups and screenshot again. Log the three heights.
- [ ] **Step 2: Run it** with the Task 3 command and `--spec` set to the temporary file. Expected: the first assertion passes. If it fails, or the groups run into each other visually, change the `gap-1` and `mb-6` values from Task 2 and rerun. Read both screenshots (`dist/cypress/apps/core-e2e/screenshots/`) and confirm that the headings read as headings against the links and that the Octalogic arm and current-page colours are unchanged.
- [ ] **Step 3: Clean up.** Delete the temporary spec and its screenshots, stop the dev server, and rerun `pnpm exec vitest run` (from `apps/core`) once more.
