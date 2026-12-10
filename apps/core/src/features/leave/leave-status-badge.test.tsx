import { render, screen } from '@testing-library/react';
import { LeaveStatusBadge } from './leave-status-badge';

describe('LeaveStatusBadge', () => {
  it.each([
    ['pending', 'Pending'],
    ['approved', 'Approved'],
    ['rejected', 'Rejected'],
    ['cancelled', 'Cancelled'],
  ] as const)('says %s in words', (status, word) => {
    render(<LeaveStatusBadge status={status} />);
    expect(screen.getByText(word)).toBeInTheDocument();
  });

  it('fills only an approved leave, so the status is never carried by colour alone', () => {
    const { rerender } = render(<LeaveStatusBadge status="approved" />);
    expect(screen.getByText('Approved')).toHaveClass('bg-navy');
    for (const [status, word] of [
      ['pending', 'Pending'],
      ['rejected', 'Rejected'],
      ['cancelled', 'Cancelled'],
    ] as const) {
      rerender(<LeaveStatusBadge status={status} />);
      expect(screen.getByText(word)).toHaveClass('border');
      expect(screen.getByText(word)).not.toHaveClass('bg-navy');
    }
  });
});
