import { useState } from 'react';
import { Link } from 'react-router-dom';
import { QueryBoundary } from '@/components/query-boundary';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Panel } from '@/components/ui/panel';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { localToday } from '@/lib/format';
import {
  balanceSetupMessage,
  useLeaveBalances,
  type LeaveFigures,
} from './balance';
import { formatBalance, formatDays } from './format';

const personLink =
  'font-semibold decoration-teal decoration-2 underline-offset-[0.25em] hover:underline focus-visible:underline';

/** A balance: bold when it is below zero, which the minus sign already says, so colour is never the only sign. */
function Balance({ days }: { days: number }) {
  return (
    <span className={days < 0 ? 'font-semibold' : undefined}>
      {formatBalance(days)}
    </span>
  );
}

/** What is available of a type, and how much of it is still waiting for a decision. */
function Available({ figures }: { figures: LeaveFigures }) {
  return (
    <>
      <Balance days={figures.available} />
      {figures.pending > 0 ? ` · ${formatDays(figures.pending)} pending` : ''}
    </>
  );
}

/**
 * Everyone's casual and sick leave on a day: the balance (opening + what each month earned - approved days) and what
 * is available once the days still waiting for a decision are taken off. The service computes them; the day is today
 * until it is moved.
 */
export function LeaveBalances() {
  const [asOf, setAsOf] = useState(localToday);
  // A cleared date input asks for today, the service's own default.
  const balances = useLeaveBalances(asOf || undefined);
  const setup = balanceSetupMessage(balances.error);

  if (setup) {
    return (
      <Panel>
        <div className="grid justify-items-start gap-2 p-6">
          <p className="text-body">{setup}</p>
          <Link to="/config" className={personLink}>
            Open Config
          </Link>
        </div>
      </Panel>
    );
  }

  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <Field label="As of" htmlFor="balances-as-of">
          <Input
            id="balances-as-of"
            type="date"
            value={asOf}
            onChange={(event) => setAsOf(event.target.value)}
          />
        </Field>
        <p className="max-w-prose text-small">
          A balance below zero is days taken beyond what has been earned; the
          months to come pay it back.
        </p>
      </div>

      <Panel>
        <QueryBoundary
          isLoading={balances.isLoading}
          isError={balances.isError}
          onRetry={() => void balances.refetch()}
          isEmpty={!balances.data?.length}
          empty={<p className="text-body">No one is on staff on that day.</p>}
        >
          <Table aria-label="Leave balances">
            <TableHeader>
              <TableRow>
                <TableHead>Person</TableHead>
                <TableHead className="text-right">Casual balance</TableHead>
                <TableHead className="text-right">Casual available</TableHead>
                <TableHead className="text-right">Sick balance</TableHead>
                <TableHead className="text-right">Sick available</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(balances.data ?? []).map((row) => (
                <TableRow key={row.personId}>
                  <TableCell>
                    <Link
                      to={`/resources/people/${row.personId}`}
                      className={personLink}
                    >
                      {row.person.name}
                    </Link>
                  </TableCell>
                  <TableCell className="tabular text-right">
                    <Balance days={row.casual.balance} />
                  </TableCell>
                  <TableCell className="tabular text-right">
                    <Available figures={row.casual} />
                  </TableCell>
                  <TableCell className="tabular text-right">
                    <Balance days={row.sick.balance} />
                  </TableCell>
                  <TableCell className="tabular text-right">
                    <Available figures={row.sick} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </QueryBoundary>
      </Panel>
    </>
  );
}
