import { groupLabelForPath, NAV_GROUPS } from '@/app/nav';

describe('groupLabelForPath', () => {
  it.each([
    ['/', 'Work'],
    ['/projects', 'Work'],
    ['/projects/1', 'Work'],
    ['/quotes/new', 'Work'],
    ['/resources/people', 'Resources'],
    ['/resources/people/1', 'Resources'],
    ['/resources/leave', 'Resources'],
    ['/finance/invoices', 'Finance'],
    ['/countries', 'Reference data'],
    ['/config', 'Admin'],
    ['/planned/cash-flow', 'Planned'],
  ])('puts %s in the %s group', (pathname, label) => {
    expect(groupLabelForPath(NAV_GROUPS, pathname)).toBe(label);
  });

  it.each(['/nope', '/resources', '/projectsx'])(
    'finds no group for %s: a prefix has to end at a path segment',
    (pathname) => {
      expect(groupLabelForPath(NAV_GROUPS, pathname)).toBeUndefined();
    }
  );

  it('finds no group for a page whose group the person does not see', () => {
    const visible = NAV_GROUPS.filter(
      (group) => group.label !== 'Admin' && group.label !== 'Planned'
    );
    expect(groupLabelForPath(visible, '/users')).toBeUndefined();
  });
});
