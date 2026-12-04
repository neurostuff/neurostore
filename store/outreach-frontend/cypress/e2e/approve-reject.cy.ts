import { scenarios } from '../fixtures/scenarios';
import { installFake, type Fake } from '../support/fakeShare';

const patchesFor = (fake: Fake) => fake.calls('PATCH', /^\/uploads\//).map(({ path, body }) => ({ id: path.split('/')[2], body }));

describe('approving and rejecting a lone map', () => {
    it('marks a suggestion with a dashed border and gives it Approve and Reject', () => {
        installFake(scenarios['clean-paper']);
        cy.visitShare();
        cy.row('faces_z.nii.gz', 'a1').should('have.css', 'border-top-style', 'dashed');
        // Named by the file's path inside the folder every upload shares (group/).
        cy.get('[aria-label="Approve faces_z.nii.gz"]').should('be.visible');
        cy.get('[aria-label="Reject faces_z.nii.gz"]').should('be.visible');
        cy.row('faces_z.nii.gz', 'a1').within(() => {
            cy.contains('button', 'Approve').should('be.visible');
            cy.contains('button', 'Reject').should('be.visible');
        });
        // One lone map per list: there is no container, so no "all".
        cy.contains('button', 'Approve all').should('not.exist');
        cy.contains('button', 'Reject all').should('not.exist');
    });

    it('Approve pins the placement as the author\'s own: a solid border, nothing else changes', () => {
        const fake = installFake(scenarios['clean-paper']);
        cy.visitShare();

        cy.row('faces_z.nii.gz', 'a1').contains('button', 'Approve').click();

        cy.row('faces_z.nii.gz', 'a1').should('have.css', 'border-top-style', 'solid');
        cy.row('faces_z.nii.gz', 'a1').contains('button', 'Approve').should('not.exist');
        cy.row('faces_z.nii.gz', 'a1').contains('button', 'Reject').should('not.exist');
        // The other suggestion is untouched.
        cy.row('wm_z.nii.gz', 'a2').should('have.css', 'border-top-style', 'dashed');
        // Only confirm_keys goes: the analyses are not re-sent.
        cy.then(() => expect(patchesFor(fake)).to.deep.equal([{ id: 'u-faces', body: { confirm_keys: ['a1'] } }]));
    });

    it('Reject sends the map to Unassigned as the author\'s choice, with no Approve there', () => {
        const fake = installFake(scenarios['clean-paper']);
        cy.visitShare();

        cy.row('faces_z.nii.gz', 'a1').contains('button', 'Reject').click();

        cy.row('faces_z.nii.gz', 'unassigned').should('exist');
        cy.list('a1').should('contain', 'No maps in this analysis.');
        // Unassigned holds no suggestions, so a row there offers no answer.
        cy.list('unassigned').contains('button', 'Approve').should('not.exist');
        cy.list('unassigned').contains('button', 'Reject').should('not.exist');
        cy.then(() => expect(patchesFor(fake)).to.deep.equal([{ id: 'u-faces', body: { analysis_keys: [] } }]));
        cy.row('faces_z.nii.gz', 'unassigned').should('have.css', 'border-top-style', 'solid');
    });
});

describe('approving and rejecting an autogrouped container', () => {
    const container = () => cy.list('a1').find('[role=group][aria-label=Autogrouped]');

    it('shows Approve all and Reject all, with the count in a tooltip, while a row is undecided', () => {
        installFake(scenarios.autogrouped);
        cy.visitShare();

        container().within(() => {
            cy.get('[data-testid="map-row"]').should('have.length', 3);
            cy.get('button[aria-label="Approve all"]').should('be.visible').parent().trigger('mouseover');
        });
        cy.get('[role=tooltip]').should('contain', 'Approve 3 suggestions');
        container().find('button[aria-label="Reject all"]').parent().trigger('mouseover');
        cy.get('[role=tooltip]').should('contain', 'Reject 3 suggestions');
    });

    it('Approve all approves every undecided row, each with its own request', () => {
        const fake = installFake(scenarios.autogrouped);
        cy.visitShare();

        container().find('button[aria-label="Approve all"]').click();

        container().find('[data-testid="map-row"]').each(($row) => {
            cy.wrap($row).should('have.css', 'border-top-style', 'solid');
        });
        container().contains('button', 'Approve all').should('not.exist');
        container().contains('button', 'Reject all').should('not.exist');
        cy.then(() =>
            expect(patchesFor(fake)).to.deep.equal([
                { id: 't-faces', body: { confirm_keys: ['a1'] } },
                { id: 'c-faces', body: { confirm_keys: ['a1'] } },
                { id: 'v-faces', body: { confirm_keys: ['a1'] } },
            ])
        );
    });

    it('Reject all sends every undecided row to Unassigned', () => {
        const fake = installFake(scenarios.autogrouped);
        cy.visitShare();

        container().find('button[aria-label="Reject all"]').click();

        cy.list('a1').should('contain', 'No maps in this analysis.');
        cy.list('unassigned').find('[data-testid="map-row"]').should('have.length', 5);
        cy.then(() =>
            expect(patchesFor(fake)).to.deep.equal([
                { id: 't-faces', body: { analysis_keys: [] } },
                { id: 'c-faces', body: { analysis_keys: [] } },
                { id: 'v-faces', body: { analysis_keys: [] } },
            ])
        );
    });

    it('keeps Approve all only while a row is undecided, counting just those rows', () => {
        const fake = installFake(scenarios.autogrouped);
        cy.visitShare();

        cy.row('faces_cope.nii.gz', 'a1').contains('button', 'Approve').click();
        cy.row('faces_cope.nii.gz', 'a1').should('have.css', 'border-top-style', 'solid');
        container().find('button[aria-label="Approve all"]').should('be.visible').parent().trigger('mouseover');
        cy.get('[role=tooltip]').should('contain', 'Approve 2 suggestions');

        // Approve all now answers for the two that are left, and goes once none is.
        container().find('button[aria-label="Approve all"]').click();
        container().contains('button', 'Approve all').should('not.exist');
        cy.then(() =>
            expect(patchesFor(fake)).to.deep.equal([
                { id: 'c-faces', body: { confirm_keys: ['a1'] } },
                { id: 't-faces', body: { confirm_keys: ['a1'] } },
                { id: 'v-faces', body: { confirm_keys: ['a1'] } },
            ])
        );
    });

    it('rejecting one row of a container leaves its siblings alone', () => {
        const fake = installFake(scenarios.autogrouped);
        cy.visitShare();

        cy.row('faces_varcope.nii.gz', 'a1').contains('button', 'Reject').click();

        cy.row('faces_varcope.nii.gz', 'unassigned').should('exist');
        cy.row('faces_tstat.nii.gz', 'a1').should('have.css', 'border-top-style', 'dashed');
        cy.row('faces_cope.nii.gz', 'a1').should('have.css', 'border-top-style', 'dashed');
        cy.then(() => expect(patchesFor(fake)).to.deep.equal([{ id: 'v-faces', body: { analysis_keys: [] } }]));
    });
});
