import { scenarios } from '../fixtures/scenarios';
import { installFake, type Fake } from '../support/fakeShare';

const patchesFor = (fake: Fake) => fake.calls('PATCH', /^\/uploads\//).map(({ path, body }) => ({ id: path.split('/')[2], body }));

describe('moving a map', () => {
    it('moves a map from one analysis to another, as the author\'s own placement', () => {
        const fake = installFake(scenarios['clean-paper']);
        cy.visitShare();

        cy.get('[aria-label="Options for faces_z.nii.gz"]').click();
        cy.get('[role=menu]').within(() => {
            cy.contains('Assign to analysis').should('be.visible');
            // The matcher's reading of the map against each analysis sits beside it.
            cy.contains('[role=menuitem]', 'Faces > Houses').should('contain', 'Peaks match');
            cy.contains('[role=menuitem]', 'Houses > Faces').click();
        });

        cy.row('faces_z.nii.gz', 'a2').should('have.css', 'border-top-style', 'solid');
        cy.list('a1').should('contain', 'No maps in this analysis.');
        cy.list('a2').find('[data-testid="map-row"]').should('have.length', 2);
        cy.then(() => expect(patchesFor(fake)).to.deep.equal([{ id: 'u-faces', body: { analysis_keys: ['a2'] } }]));
    });

    it('closes the menu, and sends nothing, when the map\'s own analysis is chosen', () => {
        const fake = installFake(scenarios['clean-paper']);
        cy.visitShare();

        cy.get('[aria-label="Options for faces_z.nii.gz"]').click();
        cy.get('[role=menu]').contains('[role=menuitem]', 'Faces > Houses').click();

        cy.get('[role=menu]').should('not.exist');
        cy.then(() => expect(fake.calls('PATCH')).to.have.length(0));
    });

    it('filters the analyses by name in the menu', () => {
        installFake(scenarios['one-map-multi-analyses']);
        cy.visitShare();

        cy.get('[aria-label="Options for single_z.nii.gz"]').click();
        cy.get('input[aria-label="Filter analyses"]').type('memory');
        cy.get('[role=menu]').within(() => {
            cy.get('[role=menuitem]').should('have.length', 1).and('contain', 'Working memory load');
        });
        cy.get('input[aria-label="Filter analyses"]').clear();
        cy.get('input[aria-label="Filter analyses"]').type('zzz');
        cy.get('[role=menu]').should('contain', 'No matching analyses');
    });

    it('moves a map from Unassigned onto an analysis', () => {
        const fake = installFake(scenarios['no-match']);
        cy.visitShare();
        cy.row('loose_one.nii.gz', 'unassigned').should('exist');

        cy.get('[aria-label="Options for loose_one.nii.gz"]').click();
        cy.get('[role=menu]').contains('[role=menuitem]', 'Houses > Faces').click();

        cy.row('loose_one.nii.gz', 'a2').should('exist');
        cy.list('unassigned').should('not.contain', 'loose_one.nii.gz');
        cy.list('unassigned').should('contain', 'loose_two.nii.gz');
        cy.then(() => expect(patchesFor(fake)).to.deep.equal([{ id: 'nm-1', body: { analysis_keys: ['a2'] } }]));
    });

    it('retypes a map from its kind menu', () => {
        const fake = installFake(scenarios['clean-paper']);
        cy.visitShare();

        cy.get('[aria-label="Kind of map for faces_z.nii.gz"]').click();
        cy.get('[role=listbox]').contains('[role=option]', 'effect map').click();

        cy.then(() => expect(patchesFor(fake)).to.deep.equal([{ id: 'u-faces', body: { map_type: 'effect' } }]));
        cy.get('[aria-label="Kind of map for faces_z.nii.gz"]').should('contain', 'effect map');
    });
});

describe('unassigning a map', () => {
    it('takes a map off its analysis and puts it in Unassigned', () => {
        const fake = installFake(scenarios['clean-paper']);
        cy.visitShare();

        cy.get('[aria-label="Unassign faces_z.nii.gz"]').click();

        cy.row('faces_z.nii.gz', 'unassigned').should('have.css', 'border-top-style', 'solid');
        cy.list('a1').should('contain', 'No maps in this analysis.');
        cy.list('a1').find('[data-testid="map-row"]').should('not.exist');
        cy.then(() => expect(patchesFor(fake)).to.deep.equal([{ id: 'u-faces', body: { analysis_keys: [] } }]));
    });

    it('offers no unassign button in Unassigned', () => {
        installFake(scenarios['no-match']);
        cy.visitShare();
        cy.row('loose_one.nii.gz', 'unassigned').find('[aria-label^="Unassign"]').should('not.exist');
        cy.row('loose_one.nii.gz', 'unassigned').find('[aria-label="Options for loose_one.nii.gz"]').should('be.visible');
    });
});
