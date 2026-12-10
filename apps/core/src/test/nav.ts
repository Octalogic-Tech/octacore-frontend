import { within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

/** Opens every group in the sidebar that starts closed, so a test can find a link in any of them. */
export async function openAllNavGroups(nav: HTMLElement) {
  const user = userEvent.setup();
  for (const button of within(nav).queryAllByRole('button', {
    expanded: false,
  })) {
    await user.click(button);
  }
}
