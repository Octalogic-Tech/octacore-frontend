import { matchPath } from 'react-router-dom';

export interface NavItem {
  label: string;
  to: string;
  end?: boolean;
}

export interface NavGroup {
  label: string;
  /** Only people with one of these roles see the group. Absent: everyone who is signed in. */
  roles?: string[];
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Work',
    items: [
      { label: 'Overview', to: '/', end: true },
      { label: 'Clients', to: '/clients' },
      { label: 'Projects', to: '/projects' },
      { label: 'Quotes', to: '/quotes' },
    ],
  },
  {
    label: 'Resources',
    items: [
      { label: 'People', to: '/resources/people' },
      { label: 'Allocation', to: '/resources/allocation' },
      { label: 'Leave', to: '/resources/leave' },
      { label: 'Calendar', to: '/resources/calendar' },
    ],
  },
  {
    label: 'Finance',
    items: [
      { label: 'Invoices', to: '/finance/invoices' },
      { label: 'Expenses', to: '/finance/expenses' },
    ],
  },
  {
    label: 'Reference data',
    items: [
      { label: 'Categories', to: '/categories' },
      { label: 'Technologies', to: '/technologies' },
      { label: 'Countries', to: '/countries' },
      { label: 'Expense types', to: '/expense-types' },
    ],
  },
  {
    label: 'Admin',
    roles: ['admin'],
    items: [
      { label: 'Users', to: '/users' },
      { label: 'Config', to: '/config' },
    ],
  },
  {
    label: 'Planned',
    roles: ['admin'],
    items: [{ label: 'Planned features', to: '/planned' }],
  },
];

/** The label of the first group with a link to the page at `pathname`, matched the way `NavLink` marks a link current. */
export function groupLabelForPath(
  groups: NavGroup[],
  pathname: string
): string | undefined {
  return groups.find((group) =>
    group.items.some(
      (item) =>
        matchPath({ path: item.to, end: item.end ?? false }, pathname) !== null
    )
  )?.label;
}
