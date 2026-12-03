import { scenarios } from '../fixtures/scenarios';
import { installFake, type Fake } from '../support/fakeShare';

const patchesFor = (fake: Fake) => fake.calls('PATCH', /^\/uploads\//).map(({ path, body }) => ({ id: path.split('/')[2], body }));
// A Tooltip copies its title onto the span around a button as an aria-label, so buttons are named
// with a `button[aria-label=...]` selector throughout.
const container = (where: string) => cy.list(where).find('[role=group][aria-label=Autogrouped]');

describe('the Autogrouped container', () => {
    it('shows in a list holding two or more siblings: inside an analysis and in Unassigned', () => {
        installFake(scenarios.autogrouped);
        cy.visitShare();

        container('a1').find('[data-testid="map-row"]').should('have.length', 3);
        container('unassigned').find('[data-testid="map-row"]').should('have.length', 2);
        container('unassigned').should('contain', 'memory_tstat.nii.gz').and('contain', 'memory_cope.nii.gz');
        // A lone map is no grouping.
        cy.list('a2').find('[role=group]').should('not.exist');
        cy.row('rest_z.nii.gz', 'a2').should('exist');
    });

    it('gives the container a header with a name, no count, and one set of controls', () => {
        installFake(scenarios.autogrouped);
        cy.visitShare();

        container('a1').within(() => {
            cy.contains('Autogrouped').should('be.visible');
            cy.get('button[aria-label="Move this grouping"]').should('have.length', 1);
            cy.get('button[aria-label="Unassign this grouping"]').should('have.length', 1);
        });
        container('unassigned').find('button[aria-label="Assign this grouping"]').should('have.length', 1);
        container('unassigned').find('[aria-label^="Unassign"]').should('not.exist');
    });

    it('drops the container when a grouping is reduced to one map in its list', () => {
        const fake = installFake(scenarios.autogrouped);
        cy.visitShare();

        cy.get('button[aria-label="Unassign faces_cope.nii.gz"]').click();
        // Two left in a1: still a container.
        container('a1').find('[data-testid="map-row"]').should('have.length', 2);
        cy.get('button[aria-label="Unassign faces_varcope.nii.gz"]').click();

        cy.list('a1').find('[role=group]').should('not.exist');
        cy.row('faces_tstat.nii.gz', 'a1').should('exist');
        cy.then(() =>
            expect(patchesFor(fake)).to.deep.equal([
                { id: 'c-faces', body: { analysis_keys: [] } },
                { id: 'v-faces', body: { analysis_keys: [] } },
            ])
        );
    });
});

describe('the grouping header', () => {
    it('moves every member to another analysis in one action', () => {
        const fake = installFake(scenarios.autogrouped);
        cy.visitShare();

        container('a1').find('button[aria-label="Move this grouping"]').click();
        cy.get('[role=menu]').within(() => {
            // A grouping's menu is a single choice: no checkboxes, no Apply, no multi-analysis link.
            cy.get('[role=menuitemcheckbox]').should('not.exist');
            cy.contains('button', 'Apply').should('not.exist');
            cy.contains('This map belongs to multiple analyses').should('not.exist');
            cy.contains('[role=menuitem]', 'Houses > Faces').click();
        });

        container('a2').find('[data-testid="map-row"]').should('have.length', 3);
        cy.list('a1').should('contain', 'No maps in this analysis.');
        cy.then(() =>
            expect(patchesFor(fake)).to.deep.equal([
                { id: 't-faces', body: { analysis_keys: ['a2'] } },
                { id: 'c-faces', body: { analysis_keys: ['a2'] } },
                { id: 'v-faces', body: { analysis_keys: ['a2'] } },
            ])
        );
        // The lone z map that was already on Houses > Faces is still there, outside the container.
        cy.row('rest_z.nii.gz', 'a2').should('exist');
    });

    it('assigns a whole grouping from Unassigned in one action', () => {
        const fake = installFake(scenarios.autogrouped);
        cy.visitShare();

        container('unassigned').find('button[aria-label="Assign this grouping"]').click();
        cy.get('[role=menu]').contains('[role=menuitem]', 'Faces > Houses').click();

        cy.list('unassigned').should('contain', 'Every map is on an analysis.');
        cy.list('a1').find('[role=group]').should('have.length', 2);
        cy.then(() =>
            expect(patchesFor(fake)).to.deep.equal([
                { id: 't-mem', body: { analysis_keys: ['a1'] } },
                { id: 'c-mem', body: { analysis_keys: ['a1'] } },
            ])
        );
    });

    it('takes the whole grouping off the analysis with its unlink button', () => {
        const fake = installFake(scenarios.autogrouped);
        cy.visitShare();

        container('a1').find('button[aria-label="Unassign this grouping"]').click();

        cy.list('a1').should('contain', 'No maps in this analysis.');
        // They are still a grouping, now in Unassigned beside the one that was already there.
        cy.list('unassigned').find('[role=group][aria-label=Autogrouped]').should('have.length', 2);
        cy.list('unassigned').find('[data-testid="map-row"]').should('have.length', 5);
        cy.then(() =>
            expect(patchesFor(fake)).to.deep.equal([
                { id: 't-faces', body: { analysis_keys: [] } },
                { id: 'c-faces', body: { analysis_keys: [] } },
                { id: 'v-faces', body: { analysis_keys: [] } },
            ])
        );
    });

    it('collapses harmlessly into one row when a member already holds the analysis it is moved onto', () => {
        const fake = installFake(scenarios['autogrouped-overlap']);
        cy.visitShare();
        // The effect map starts on both analyses.
        cy.row('ov_cope.nii.gz', 'a1').should('exist');
        cy.row('ov_cope.nii.gz', 'a2').should('exist');

        container('a1').find('button[aria-label="Move this grouping"]').click();
        cy.get('[role=menu]').contains('[role=menuitem]', 'Houses > Faces').click();

        cy.list('a1').should('contain', 'No maps in this analysis.');
        container('a2').find('[data-testid="map-row"]').should('have.length', 2);
        // One row for the effect map, not two, and nothing says it is on several analyses.
        cy.list('a2').find('[data-testid="map-row"]').filter(':contains("ov_cope.nii.gz")').should('have.length', 1);
        cy.contains('Map assigned to').should('not.exist');
        cy.then(() =>
            expect(patchesFor(fake)).to.deep.equal([
                { id: 't-ov', body: { analysis_keys: ['a2'] } },
                // It already held a2 as a suggestion, so landing on it makes it the author's own.
                { id: 'c-ov', body: { analysis_keys: ['a2'], confirm_keys: ['a2'] } },
            ])
        );
    });
});
