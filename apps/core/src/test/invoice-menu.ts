import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

/** Opens an invoice row's Actions menu and chooses one of its items, by the words the item shows. */
export async function chooseInvoiceAction(number: string, action: string) {
  await userEvent.click(
    await screen.findByRole('button', { name: `Actions for ${number}` })
  );
  await userEvent.click(await screen.findByRole('menuitem', { name: action }));
}
