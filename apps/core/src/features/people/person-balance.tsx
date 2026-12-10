import { Link } from 'react-router-dom';
import {
  balanceSetupMessage,
  useLeaveBalance,
  type LeaveFigures,
} from '@/features/leave/balance';
import { formatBalance, formatDays } from '@/features/leave/format';
import { formatDate, localToday } from '@/lib/format';

const configLink =
  'inline-flex min-h-11 items-center font-semibold decoration-teal decoration-2 underline-offset-[0.25em] hover:underline focus-visible:underline';

function Figures({ label, figures }: { label: string; figures: LeaveFigures }) {
  return (
    <div>
      <dt className="text-small text-navy-80">{label}</dt>
      <dd className="tabular font-semibold">
        <span>{formatBalance(figures.balance)} days</span>
        {figures.pending > 0 ? (
          <span className="text-small font-normal">
            {' '}
            ({formatDays(figures.pending)} pending,{' '}
            {formatBalance(figures.available)} available)
          </span>
        ) : null}
      </dd>
    </div>
  );
}

/** A person's casual and sick leave balance today, as the service computes it. */
export function PersonBalance({ personId }: { personId: number }) {
  // As of the browser's today, like the Balances tab: the service's own default is the UTC day, which near midnight is not
  // the day the person looking at the page is in.
  const balance = useLeaveBalance(personId, localToday());
  const setup = balanceSetupMessage(balance.error);

  return (
    <section aria-labelledby="person-balance-heading" className="mb-6">
      <h2 id="person-balance-heading" className="mb-2 text-small text-navy-80">
        Leave balance
        {balance.data ? ` as of ${formatDate(balance.data.asOf)}` : ''}
      </h2>
      {balance.data ? (
        <dl className="grid gap-x-12 gap-y-4 sm:grid-cols-3">
          <Figures label="Casual" figures={balance.data.casual} />
          <Figures label="Sick" figures={balance.data.sick} />
        </dl>
      ) : setup ? (
        <p className="text-body">
          Leave balances are not set up yet.{' '}
          <Link to="/config" className={configLink}>
            Open Config
          </Link>
        </p>
      ) : balance.isError ? (
        <p className="text-body">The balance could not be read.</p>
      ) : null}
    </section>
  );
}
