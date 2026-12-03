/** Small helpers shared by the specs. Roles, labels and visible text first; the one test id the
 * page carries is on a map's row (data-testid="map-row"), which has no accessible name of its own. */

declare global {
    // eslint-disable-next-line @typescript-eslint/no-namespace
    namespace Cypress {
        interface Chainable {
            /** The text field with this label (the label's text may carry a required marker). */
            fieldByLabel(label: string | RegExp): Chainable<JQuery<HTMLElement>>;
            /** The section of the board: "Unassigned maps", or an analysis by its key (a1). */
            list(where: 'unassigned' | string): Chainable<JQuery<HTMLElement>>;
            /** The row of a map (by file name) inside a list. */
            row(filename: string, where: 'unassigned' | string): Chainable<JQuery<HTMLElement>>;
            /** Open the page for a link: /share/#token. */
            visitShare(token?: string): Chainable<Cypress.AUTWindow>;
        }
    }
}

Cypress.Commands.add('visitShare', (token = 'tok') => cy.visit(`/share/#${token}`));

Cypress.Commands.add('fieldByLabel', (label) =>
    cy.contains('label', label).then(($label) => cy.get(`#${CSS.escape($label.attr('for') ?? '')}`))
);

Cypress.Commands.add('list', (where) =>
    where === 'unassigned' ? cy.get('section[aria-labelledby="unassigned-heading"]') : cy.get(`#analysis-${where}`)
);

Cypress.Commands.add('row', (filename, where) =>
    cy.list(where).contains('[data-testid="map-row"]', filename)
);

export {};
