// Custom commands go here.
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Cypress {
    interface Chainable {
      /** Fills in the login page and submits it. */
      signIn(email: string, password: string): Chainable<void>;
      /** The sidebar link to a page: its group is opened first when it is closed, and the link is scrolled into view and checked to be visible. */
      navLink(label: string): Chainable<JQuery<HTMLElement>>;
    }
  }
}

Cypress.Commands.add('signIn', (email: string, password: string) => {
  cy.get('#login-email').type(email);
  cy.get('#login-password').type(password);
  cy.contains('button', 'Sign in').click();
});

const nav = 'nav[aria-label="Main"]';

Cypress.Commands.add('navLink', (label: string) => {
  cy.get(nav)
    .contains('a', label)
    .then(($link) => {
      // The list's own `hidden` says the group is closed; "not visible" is not enough, as a scrolled sidebar clips open groups too.
      const list = $link.closest('ul');
      if (list.is('[hidden]')) {
        cy.get(`${nav} button[aria-controls="${list.attr('id')}"]`).click();
      }
    });
  cy.get(nav).contains('a', label).scrollIntoView();
  // A new chain from `cy`: it is unsafe to chain assertions after scrollIntoView, and this re-queries the link.
  return cy.get(nav).contains('a', label).should('be.visible');
});

export {};
