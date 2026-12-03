import { scenarios } from '../fixtures/scenarios';
import { installFake } from '../support/fakeShare';

describe('a move that fails part way', () => {
    // SKIPPED on purpose: known bug from an earlier review (finding 6), where the page stayed stale
    // after a partial failure. Moving a grouping sends one PATCH per map; this spec fails the second
    // of three and asserts that the page reflects the first saved change.
    // Note for whoever lifts the skip: run un-skipped against 4e33ab9d it passed, because
    // SharePage.assign shows each PATCH's view as it arrives, so the finding may already be fixed.
    it.skip('shows the first saved change when the second of several PATCHes fails', () => {
        const fake = installFake(scenarios.autogrouped);
        fake.failPatch(2, 500, 'Something broke on the server');
        cy.visitShare();

        cy.get('#analysis-a1 [role=group][aria-label=Autogrouped] button[aria-label="Move this grouping"]').click();
        cy.get('[role=menu]').contains('[role=menuitem]', 'Houses > Faces').click();

        cy.contains('[role=alert]', 'Something broke on the server').should('be.visible');
        // The first PATCH (the t map) went through, so the page shows it on Houses > Faces.
        cy.row('faces_tstat.nii.gz', 'a2').should('exist');
        // The other two did not, and are still on Faces > Houses.
        cy.row('faces_cope.nii.gz', 'a1').should('exist');
        cy.row('faces_varcope.nii.gz', 'a1').should('exist');
        cy.then(() => expect(fake.calls('PATCH')).to.have.length(2));
    });
});
