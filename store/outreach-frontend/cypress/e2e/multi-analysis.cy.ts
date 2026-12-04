import { scenarios } from '../fixtures/scenarios';
import { installFake, type Fake } from '../support/fakeShare';

const patchesFor = (fake: Fake) => fake.calls('PATCH', /^\/uploads\//).map(({ path, body }) => ({ id: path.split('/')[2], body }));
const CHIP = (n: number) => `Map assigned to ${n} analyses`;

describe('one map on several analyses', () => {
    it('shows the same editable row on each analysis, each with the chip', () => {
        installFake(scenarios['one-map-multi-analyses']);
        cy.visitShare();

        for (const where of ['a1', 'a2']) {
            cy.row('both_dirs_t.nii.gz', where).within(() => {
                cy.contains('[role=button]', CHIP(2)).should('be.visible');
                // Fully editable: its own kind, menu, unassign, Approve and Reject.
                cy.get('[aria-label="Kind of map for both_dirs_t.nii.gz"]').should('be.visible');
                cy.get('[aria-label="Options for both_dirs_t.nii.gz"]').should('be.enabled');
                cy.get('[aria-label="Unassign both_dirs_t.nii.gz"]').should('be.enabled');
                cy.contains('button', 'Approve').should('be.visible');
                cy.contains('button', 'Reject').should('be.visible');
            });
        }
        // Each row carries its own fit for its own analysis.
        cy.row('both_dirs_t.nii.gz', 'a1').should('contain', 'Peaks match');
        cy.row('both_dirs_t.nii.gz', 'a2').should('contain', 'Negative peaks match');
    });

    it('colours the file with a band on each row and a dot of the same colour on the chip', () => {
        installFake(scenarios['one-map-multi-analyses']);
        cy.visitShare();

        let colour = '';
        cy.row('both_dirs_t.nii.gz', 'a1')
            .should('have.css', 'border-left-width', '4px')
            .and('have.css', 'border-left-style', 'solid')
            .then(($row) => {
                colour = $row.css('border-left-color');
                expect(colour).not.to.equal('');
            });
        cy.row('both_dirs_t.nii.gz', 'a2')
            .should('have.css', 'border-left-width', '4px')
            .then(($row) => expect($row.css('border-left-color')).to.equal(colour));
        // The chip is an info chip, open by default so filled; its dot is the file's colour, filled or not.
        cy.row('both_dirs_t.nii.gz', 'a1').contains('[role=button]', CHIP(2)).should('have.class', 'MuiChip-filledInfo');
        cy.row('both_dirs_t.nii.gz', 'a1').find('.MuiChip-icon').then(($dot) => expect($dot.css('background-color')).to.equal(colour));
        cy.row('both_dirs_t.nii.gz', 'a1').contains('[role=button]', CHIP(2)).click();
        cy.row('both_dirs_t.nii.gz', 'a1').contains('[role=button]', CHIP(2)).should('have.class', 'MuiChip-outlinedInfo');
        cy.row('both_dirs_t.nii.gz', 'a1').find('.MuiChip-icon').then(($dot) => expect($dot.css('background-color')).to.equal(colour));
    });

    it('gives a file on one analysis neither the chip nor the band', () => {
        installFake(scenarios['one-map-multi-analyses']);
        cy.visitShare();

        cy.row('single_z.nii.gz', 'a3').should('have.css', 'border-left-width', '1px');
        cy.row('single_z.nii.gz', 'a3').contains('Map assigned to').should('not.exist');
        cy.row('single_z.nii.gz', 'a3').find('.MuiChip-icon').should('not.exist');
    });

    it('opens the move menu of a file on several analyses as checkboxes, ticked where it is', () => {
        installFake(scenarios['one-map-multi-analyses']);
        cy.visitShare();

        cy.get('[aria-label="Options for both_dirs_t.nii.gz"]').first().click();
        cy.get('[role=menu]').within(() => {
            cy.get('[role=menuitemcheckbox]').should('have.length', 3);
            cy.contains('[role=menuitemcheckbox]', 'Faces > Houses').should('have.attr', 'aria-checked', 'true');
            cy.contains('[role=menuitemcheckbox]', 'Houses > Faces').should('have.attr', 'aria-checked', 'true');
            cy.contains('[role=menuitemcheckbox]', 'Working memory load').should('have.attr', 'aria-checked', 'false');
            cy.contains('This map belongs to multiple analyses').should('not.exist');
            cy.contains('button', 'Apply').should('be.disabled');
        });
    });

    it('opens the menu of a file on one analysis as a single choice, with a link to the checkboxes', () => {
        installFake(scenarios['one-map-multi-analyses']);
        cy.visitShare();

        cy.get('[aria-label="Options for single_z.nii.gz"]').click();
        cy.get('[role=menu]').within(() => {
            cy.get('[role=menuitemcheckbox]').should('not.exist');
            cy.get('[role=menuitem]').should('have.length', 3);
            cy.contains('button', 'This map belongs to multiple analyses').click();
            cy.get('[role=menuitemcheckbox]').should('have.length', 3);
            cy.contains('[role=menuitemcheckbox]', 'Working memory load').should('have.attr', 'aria-checked', 'true');
        });
    });

    it('Apply saves several analysis_keys at once, and nothing is sent before it', () => {
        const fake = installFake(scenarios['one-map-multi-analyses']);
        cy.visitShare();

        cy.get('[aria-label="Options for both_dirs_t.nii.gz"]').first().click();
        cy.get('[role=menu]').within(() => {
            cy.contains('[role=menuitemcheckbox]', 'Working memory load').click();
            cy.contains('[role=menuitemcheckbox]', 'Working memory load').should('have.attr', 'aria-checked', 'true');
        });
        cy.then(() => expect(fake.calls('PATCH'), 'ticking sends nothing').to.have.length(0));
        cy.get('[role=menu]').contains('button', 'Apply').click();

        cy.get('[role=menu]').should('not.exist');
        cy.row('both_dirs_t.nii.gz', 'a3').contains('[role=button]', CHIP(3)).should('be.visible');
        cy.row('both_dirs_t.nii.gz', 'a1').contains('[role=button]', CHIP(3)).should('be.visible');
        cy.then(() =>
            expect(patchesFor(fake)).to.deep.equal([
                // The author chose each of these, the ones it already held too.
                { id: 'both', body: { analysis_keys: ['a1', 'a2', 'a3'], confirm_keys: ['a1', 'a2', 'a3'] } },
            ])
        );
    });

    it('puts a one-analysis file on a second analysis from its link, and discards ticks when the menu is closed', () => {
        const fake = installFake(scenarios['one-map-multi-analyses']);
        cy.visitShare();

        cy.get('[aria-label="Options for single_z.nii.gz"]').click();
        cy.get('[role=menu]').contains('button', 'This map belongs to multiple analyses').click();
        cy.get('[role=menu]').contains('[role=menuitemcheckbox]', 'Faces > Houses').click();
        cy.get('body').type('{esc}');
        cy.get('[role=menu]').should('not.exist');
        cy.then(() => expect(fake.calls('PATCH')).to.have.length(0));
        cy.list('a1').contains('[data-testid="map-row"]', 'single_z.nii.gz').should('not.exist');

        cy.get('[aria-label="Options for single_z.nii.gz"]').click();
        cy.get('[role=menu]').contains('button', 'This map belongs to multiple analyses').click();
        cy.get('[role=menu]').contains('[role=menuitemcheckbox]', 'Faces > Houses').click();
        cy.get('[role=menu]').contains('button', 'Apply').click();

        cy.row('single_z.nii.gz', 'a1').contains('[role=button]', CHIP(2)).should('be.visible');
        cy.row('single_z.nii.gz', 'a3').contains('[role=button]', CHIP(2)).should('be.visible');
        cy.then(() =>
            expect(patchesFor(fake)).to.deep.equal([{ id: 'single', body: { analysis_keys: ['a1', 'a3'], confirm_keys: ['a1', 'a3'] } }])
        );
    });

    it('unassigning one row removes only that placement', () => {
        const fake = installFake(scenarios['one-map-multi-analyses']);
        cy.visitShare();

        cy.row('both_dirs_t.nii.gz', 'a2').find('[aria-label="Unassign both_dirs_t.nii.gz"]').click();

        cy.list('a2').find('[data-testid="map-row"]').should('not.exist');
        // The other placement stays, and with one analysis left it has no chip and no band.
        cy.row('both_dirs_t.nii.gz', 'a1').should('have.css', 'border-left-width', '1px');
        cy.row('both_dirs_t.nii.gz', 'a1').contains('Map assigned to').should('not.exist');
        cy.list('unassigned').should('not.contain', 'both_dirs_t.nii.gz');
        cy.then(() => expect(patchesFor(fake)).to.deep.equal([{ id: 'both', body: { analysis_keys: ['a1'] } }]));
    });

    it('rejecting one row removes only that placement, and approving one confirms only its own', () => {
        const fake = installFake(scenarios['one-map-multi-analyses']);
        cy.visitShare();

        cy.row('both_dirs_t.nii.gz', 'a1').contains('button', 'Approve').click();
        cy.row('both_dirs_t.nii.gz', 'a1').should('have.css', 'border-top-style', 'solid');
        // The other row is still a suggestion.
        cy.row('both_dirs_t.nii.gz', 'a2').should('have.css', 'border-top-style', 'dashed');
        cy.row('both_dirs_t.nii.gz', 'a2').contains('button', 'Reject').click();

        cy.list('a2').find('[data-testid="map-row"]').should('not.exist');
        cy.row('both_dirs_t.nii.gz', 'a1').should('exist');
        cy.list('unassigned').should('not.contain', 'both_dirs_t.nii.gz');
        cy.then(() =>
            expect(patchesFor(fake)).to.deep.equal([
                { id: 'both', body: { confirm_keys: ['a1'] } },
                { id: 'both', body: { analysis_keys: ['a1'] } },
            ])
        );
    });

    it('moving one row replaces only that row\'s analysis', () => {
        const fake = installFake(scenarios['one-map-multi-analyses']);
        cy.visitShare();

        // The checkbox view opens for it; a plain move is unticking one and ticking another.
        cy.row('both_dirs_t.nii.gz', 'a2').find('[aria-label="Options for both_dirs_t.nii.gz"]').click();
        cy.get('[role=menu]').within(() => {
            cy.contains('[role=menuitemcheckbox]', 'Houses > Faces').click();
            cy.contains('[role=menuitemcheckbox]', 'Working memory load').click();
            cy.contains('button', 'Apply').click();
        });

        cy.row('both_dirs_t.nii.gz', 'a1').should('exist');
        cy.row('both_dirs_t.nii.gz', 'a3').should('exist');
        cy.list('a2').find('[data-testid="map-row"]').should('not.exist');
        cy.then(() => expect(patchesFor(fake)[0].body).to.deep.include({ analysis_keys: ['a1', 'a3'] }));
    });

    it('opens the chip into a description with links to the other analyses that scroll to them', () => {
        installFake(scenarios['one-map-multi-analyses']);
        cy.viewport(1280, 500);
        cy.visitShare();

        // Nothing else on this row needs a look, so the same-map note is open from the start.
        cy.row('both_dirs_t.nii.gz', 'a1').within(() => {
            // Its text is the chip; the tooltip names the file and the other analyses.
            cy.contains('[role=button]', CHIP(2)).trigger('mouseover');
        });
        cy.get('[role=tooltip]').should('contain', 'both_dirs_t.nii.gz is also assigned to: Houses > Faces');

        cy.row('both_dirs_t.nii.gz', 'a1').within(() => {
            cy.contains('[role=button]', CHIP(2)).should('have.attr', 'aria-expanded', 'true');
            cy.contains('[role=alert]', 'This is one map, assigned to multiple analyses.').should('be.visible');
            cy.contains('[role=alert]', 'This map is also assigned to:').should('be.visible');
            // Only the other analysis is listed, not the one it is already on.
            cy.get('[role=alert] button').should('have.length', 1).and('have.text', 'Houses > Faces');
        });

        cy.window().its('scrollY').then((before) => {
            cy.row('both_dirs_t.nii.gz', 'a1').find('[role=alert] button').click();
            cy.window().its('scrollY').should('be.greaterThan', before as number);
        });
        cy.get('#analysis-a2').should(($section) => {
            const top = $section[0].getBoundingClientRect().top;
            expect(top).to.be.within(-8, 40);
        });

        // Clicking the open chip closes it, and clicking again opens it.
        cy.row('both_dirs_t.nii.gz', 'a1').contains('[role=button]', CHIP(2)).click();
        cy.row('both_dirs_t.nii.gz', 'a1').contains('[role=button]', CHIP(2)).should('have.attr', 'aria-expanded', 'false');
        cy.row('both_dirs_t.nii.gz', 'a1').contains('[role=button]', CHIP(2)).click();
        cy.row('both_dirs_t.nii.gz', 'a1').contains('[role=button]', CHIP(2)).should('have.attr', 'aria-expanded', 'true');
    });
});
