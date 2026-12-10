import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter } from 'react-router-dom';
import { SidebarNav } from '@/app/sidebar-nav';
import { AuthTestProvider } from '@/test/auth';
import { adminUser } from '@/test/fixtures/users';

/** The sidebar at a route, with links beside it (not in it) that move around without opening anything in the sidebar. */
function renderNav(route: string, user = adminUser) {
  render(
    <AuthTestProvider value={{ user }}>
      <MemoryRouter initialEntries={[route]}>
        <div>
          <Link to="/projects">Beside: projects</Link>
          <Link to="/clients">Beside: clients</Link>
          <Link to="/finance/invoices">Beside: invoices</Link>
        </div>
        <SidebarNav />
      </MemoryRouter>
    </AuthTestProvider>
  );
  return screen.getByRole('navigation', { name: 'Main' });
}

const group = (nav: HTMLElement, name: string) =>
  within(nav).getByRole('button', { name });

describe('SidebarNav groups', () => {
  it("starts with only the current page's group open", () => {
    const nav = renderNav('/projects');
    expect(group(nav, 'Work')).toHaveAttribute('aria-expanded', 'true');
    for (const name of [
      'Resources',
      'Finance',
      'Reference data',
      'Admin',
      'Planned',
    ]) {
      expect(group(nav, name)).toHaveAttribute('aria-expanded', 'false');
    }
    expect(within(nav).getByRole('link', { name: 'Projects' })).toBeVisible();
    expect(
      within(nav).queryByRole('link', { name: 'People' })
    ).not.toBeInTheDocument();
  });

  it('opens only Work at the root', () => {
    const nav = renderNav('/');
    expect(
      within(nav)
        .getAllByRole('button', { expanded: true })
        .map((button) => button.textContent)
    ).toEqual(['Work']);
  });

  it('opens a group when its heading is clicked, and closes it again', async () => {
    const user = userEvent.setup();
    const nav = renderNav('/projects');
    await user.click(group(nav, 'Resources'));
    expect(group(nav, 'Resources')).toHaveAttribute('aria-expanded', 'true');
    expect(within(nav).getByRole('link', { name: 'People' })).toBeVisible();
    expect(group(nav, 'Work')).toHaveAttribute('aria-expanded', 'true');
    await user.click(group(nav, 'Resources'));
    expect(group(nav, 'Resources')).toHaveAttribute('aria-expanded', 'false');
    expect(
      within(nav).queryByRole('link', { name: 'People' })
    ).not.toBeInTheDocument();
    expect(group(nav, 'Work')).toHaveAttribute('aria-expanded', 'true');
  });

  it('works from the keyboard', async () => {
    const user = userEvent.setup();
    const nav = renderNav('/projects');
    const finance = group(nav, 'Finance');
    finance.focus();
    await user.keyboard('{Enter}');
    expect(finance).toHaveAttribute('aria-expanded', 'true');
    await user.keyboard(' ');
    expect(finance).toHaveAttribute('aria-expanded', 'false');
    expect(finance).toHaveFocus();

    group(nav, 'Resources').focus();
    await user.tab();
    expect(finance).toHaveFocus();
  });

  it('opens the group navigation enters, and leaves the others alone', async () => {
    const user = userEvent.setup();
    const nav = renderNav('/projects');
    await user.click(screen.getByRole('link', { name: 'Beside: invoices' }));
    expect(group(nav, 'Finance')).toHaveAttribute('aria-expanded', 'true');
    expect(group(nav, 'Work')).toHaveAttribute('aria-expanded', 'true');
  });

  it('keeps a group closed while navigating inside it', async () => {
    const user = userEvent.setup();
    const nav = renderNav('/projects');
    await user.click(group(nav, 'Work'));
    await user.click(screen.getByRole('link', { name: 'Beside: clients' }));
    expect(group(nav, 'Work')).toHaveAttribute('aria-expanded', 'false');

    await user.click(screen.getByRole('link', { name: 'Beside: invoices' }));
    expect(group(nav, 'Work')).toHaveAttribute('aria-expanded', 'false');
    await user.click(screen.getByRole('link', { name: 'Beside: projects' }));
    expect(group(nav, 'Work')).toHaveAttribute('aria-expanded', 'true');
  });

  it('has every group closed on a route that matches no link', () => {
    const nav = renderNav('/nope');
    const buttons = within(nav).getAllByRole('button');
    expect(buttons).toHaveLength(6);
    expect(
      buttons.filter(
        (button) => button.getAttribute('aria-expanded') === 'true'
      )
    ).toEqual([]);
  });

  it('shows a viewer no Admin or Planned group', () => {
    const nav = renderNav('/users', { ...adminUser, role: 'viewer' });
    const buttons = within(nav).getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual([
      'Work',
      'Resources',
      'Finance',
      'Reference data',
    ]);
    expect(
      buttons.filter(
        (button) => button.getAttribute('aria-expanded') === 'true'
      )
    ).toEqual([]);
  });

  it('gives two instances different ids', () => {
    render(
      <AuthTestProvider>
        <MemoryRouter>
          <SidebarNav />
          <SidebarNav />
        </MemoryRouter>
      </AuthTestProvider>
    );
    const buttons = screen
      .getAllByRole('navigation', { name: 'Main' })
      .flatMap((nav) => within(nav).getAllByRole('button'));
    expect(buttons).toHaveLength(12);
    const ids = buttons.map((button) => button.getAttribute('aria-controls'));
    expect(new Set(ids).size).toBe(12);
    for (const id of ids) {
      expect(document.getElementById(id ?? '')?.tagName).toBe('UL');
    }
  });
});
