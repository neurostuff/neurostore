import { installFake } from '../../support/fakeShare';
import { playgroundScenarios, type PlaygroundName } from '../index';

/** A sandbox, not a test: opens the share page on a scenario and leaves it for you to click around in.
 * The mocked server keeps state, so moves, approvals and removals work until you rerun. It lives outside
 * cypress/e2e, so the normal runs never list it: start it with `npm run cy:play`. Do not close the browser. */
export function playground(name: PlaygroundName) {
    describe(`playground: ${name}`, () => {
        const test = Cypress.config('isInteractive') ? it : it.skip;
        test('opens the page and waits', () => {
            installFake(playgroundScenarios[name]);
            cy.viewport(1280, 900);
            cy.visitShare();
            cy.pause();
        });
    });
}
