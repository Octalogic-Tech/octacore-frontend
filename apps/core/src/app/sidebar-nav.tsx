import { useEffect, useId, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { AccountBlock } from '@/app/account-block';
import { groupLabelForPath, NAV_GROUPS } from '@/app/nav';
import { Logo } from '@/components/logo';
import { Arm, ChevronDownMark } from '@/components/ui/marks';
import { useAuth } from '@/features/auth/auth-context';
import { cn } from '@/lib/utils';

/**
 * The one navigation: the logo, then groups of text links. Each group's name is a button that shows or hides its links;
 * only the group holding the current page starts open, and moving into another group opens it (it never closes
 * anything, and moving around inside a group the person closed leaves it closed). The current page carries a teal arm.
 * The account block sits under it.
 */
export function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  // The desktop sidebar and the phone menu can both be in the page, so the ids cannot be fixed strings.
  const baseId = useId();
  const groups = NAV_GROUPS.filter(
    (group) =>
      !group.roles || (user !== null && group.roles.includes(user.role))
  );
  const currentLabel = groupLabelForPath(groups, pathname);
  const [open, setOpen] = useState<ReadonlySet<string>>(
    () => new Set(currentLabel ? [currentLabel] : [])
  );

  // Keyed on the group, not the address: a page inside the same group does not reopen what the person closed.
  useEffect(() => {
    if (!currentLabel) return;
    setOpen((labels) =>
      labels.has(currentLabel) ? labels : new Set(labels).add(currentLabel)
    );
  }, [currentLabel]);

  const toggle = (label: string) =>
    setOpen((labels) => {
      const next = new Set(labels);
      if (!next.delete(label)) next.add(label);
      return next;
    });

  return (
    <div className="flex min-h-full flex-1 shrink-0 flex-col px-6 py-8">
      <nav aria-label="Main" className="flex flex-col gap-1">
        <Link
          to="/"
          onClick={onNavigate}
          aria-label="Octalogic Tech home"
          className="mb-6 inline-flex min-h-11 items-center"
        >
          <Logo height={30} />
        </Link>
        {groups.map((group, index) => {
          const headingId = `${baseId}-group-${index}`;
          const listId = `${headingId}-links`;
          const isOpen = open.has(group.label);
          return (
            <div key={group.label}>
              <button
                type="button"
                id={headingId}
                aria-expanded={isOpen}
                aria-controls={listId}
                onClick={() => toggle(group.label)}
                className="flex min-h-11 w-full items-center justify-between text-left text-small font-semibold uppercase tracking-[0.08em] text-on-navy-muted transition-colors hover:text-on-navy"
              >
                {group.label}
                <ChevronDownMark
                  className={cn('flex-none', isOpen && 'rotate-180')}
                />
              </button>
              <ul id={listId} aria-labelledby={headingId} hidden={!isOpen}>
                {group.items.map((item) => (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      end={item.end}
                      onClick={onNavigate}
                      className={({ isActive }) =>
                        cn(
                          'group/nav flex min-h-11 items-center gap-3 px-1 text-body font-medium transition-colors',
                          isActive
                            ? 'text-on-navy'
                            : 'text-on-navy-muted hover:text-on-navy'
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <Arm
                            className={
                              isActive
                                ? 'w-4 text-teal'
                                : 'w-3 text-on-navy-muted group-hover/nav:w-4 group-hover/nav:text-teal'
                            }
                          />
                          {item.label}
                        </>
                      )}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </nav>
      <div className="min-h-10 flex-1" />
      <AccountBlock />
    </div>
  );
}
