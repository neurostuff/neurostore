import { playgroundScenarios } from '../scenarios';
import { ALERTS_SHOWN, PROBLEM_SHOWN } from '../scenarios/every-alert/view';
import { installFake } from '../support/fakeShare';

// The playground scenarios are for people to try by hand, so this keeps them honest: each still opens, and
// the every-alert one still shows every alert it claims to.
describe('playground scenarios', () => {
    for (const [name, scenario] of Object.entries(playgroundScenarios)) {
        it(`${name} opens on the paper with its analyses and maps`, () => {
            installFake(scenario);
            cy.visitShare();
            cy.contains('h2', scenario.view!.paper.title!).should('be.visible');
            for (const analysis of scenario.view!.analyses) cy.contains(analysis.name).should('exist');
        });
    }

    it('every-alert shows each alert it lists', () => {
        installFake(playgroundScenarios['every-alert']);
        cy.visitShare();
        for (const label of ALERTS_SHOWN) cy.contains('[role=button]', label).should('exist');
        cy.contains('[role=alert]', PROBLEM_SHOWN).should('be.visible');
        // The submit step.
        cy.contains('[role=alert]', '1 map above is not part of an analysis yet.').should('exist');
        cy.contains('[role=alert]', '2 analyses above have no map yet').should('exist');
        cy.contains('[role=alert]', 'maps above have warnings').should('exist');
        // The author's note on the analyses.
        cy.contains('You told us an analysis is missing').should('exist');
    });
});
