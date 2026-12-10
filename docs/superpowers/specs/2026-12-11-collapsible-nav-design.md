# Collapsible sidebar sections

## Intent

The sidebar ([sidebar-nav.tsx](../../../apps/core/src/app/sidebar-nav.tsx)) is about 1,300px tall for an admin: six groups, 16 links in 44px rows, 32px between groups. On a laptop it scrolls inside the sidebar. It needs to be shorter. The phone menu renders the same component and gets the same change.

## Goals

- Each group heading is a toggle that hides or shows that group's links.
- With one group open the sidebar is about 700px tall, so it fits a 768px-high screen without scrolling.

## Non-goals

- No icon-only rail, no collapsing the whole sidebar.
- No saving of open/closed state across reloads.
- No change to which groups or links exist, or to who sees them (`roles` on a group still decides).

## Design

- The group heading becomes a full-width button (min 44px high, like the links) with a `ChevronDownMark` on the right, `aria-expanded` and `aria-controls` pointing at the link list. No new dependency; the closed list is `hidden`.
- Initial state: only the group that holds the current page is open.
- Navigating into a different group (the group holding the current page changes) opens it. Navigating never closes anything. A person can close the group they are in; it stays closed while they move around inside it, and opens again the next time navigation enters it from another group.
- Several groups can be open at once (not a strict accordion).
- The gap between groups shrinks from `gap-8` to something small, since the headings are now rows. The exact value is tuned in the browser.
- State lives in `SidebarNav` (React state, a set of open group labels). The desktop sidebar stays mounted so it keeps its state; the phone sheet remounts each time it opens and so resets to the current group.

## Approaches considered

1. **Independent toggles per group (chosen).** Hop between areas without losing your place; no hidden coupling.
2. **Strict accordion.** Always the shortest, but opening a second group closes the first, which gets in the way when moving between two areas.
3. **Collapse the whole sidebar to an icon rail.** Needs an icon for every link (the nav has none) and rewrites the layout. Not what was asked.

## Tests

- Unit: heading toggles `aria-expanded` and hides/shows its links; the current page's group starts open and the others closed; navigating into a closed group opens it; a group the person closed stays closed while they navigate within it, and opens when navigation enters it from another group.
- Existing app tests and the Cypress specs that click a nav link in a group that starts closed open that group first.

## Left to the builder

The chevron's rotation and transition, the final gap between groups, and whether the heading styling needs a hover state beyond a colour change.
