import { scenarios } from '../fixtures/scenarios';
import { started } from '../fixtures/scenarios/build';
import { installFake } from '../support/fakeShare';
import { chooseLoose, selectLoose } from '../support/files';

const MB = 1024 * 1024;

describe('what the page refuses', () => {
    it('says so when nothing chosen is a .nii or .nii.gz file, and sends nothing', () => {
        const fake = installFake(started(scenarios['wrong-extension']));
        cy.visitShare();
        selectLoose([
            { scenario: 'wrong-extension', name: 'readme.txt' },
            { scenario: 'wrong-extension', name: 'results.csv' },
            { scenario: 'wrong-extension', name: 'scan.nii.txt' },
        ]);

        cy.contains('[role=alert]', 'Nothing to add: We found no new .nii or .nii.gz files there.').should('be.visible');
        cy.then(() => expect(fake.calls('POST', '/uploads')).to.have.length(0));
    });

    it('sends only the NIfTI file when it comes with others, and does not name the rest', () => {
        const fake = installFake(started(scenarios['wrong-extension']));
        cy.visitShare();
        selectLoose([
            { scenario: 'wrong-extension', name: 'readme.txt' },
            { scenario: 'wrong-extension', name: 'valid_z.nii.gz' },
        ]);

        cy.get('[data-testid="map-row"]').should('have.length', 1);
        cy.get('[role=alert]').should('not.contain', 'readme').and('not.contain', 'Nothing to add');
        cy.then(() => {
            expect(fake.calls('POST', '/uploads').map(({ query }) => query)).to.deep.equal([{ filename: 'valid_z.nii.gz' }]);
        });
    });

    it('refuses a file over 200 MB by name and sends nothing', () => {
        const fake = installFake(started(scenarios['wrong-extension']));
        cy.visitShare();
        // The refusal is the page's own, made from file.size before anything is sent, so the
        // file only reports a big size; nothing that large is created.
        chooseLoose([{ name: 'huge_z.nii.gz', contents: 'x', size: 200 * MB + 1 }]);

        cy.contains('[role=alert]', 'huge_z.nii.gz: Files over 200 MB are not supported.').should('be.visible');
        cy.then(() => expect(fake.calls('POST', '/uploads')).to.have.length(0));
    });

    it('accepts a file of exactly 200 MB', () => {
        const fake = installFake(started(scenarios['wrong-extension']));
        cy.visitShare();
        chooseLoose([{ name: 'valid_z.nii.gz', contents: 'x', size: 200 * MB }]);

        cy.contains('1 file').should('be.visible');
        cy.contains('Files over 200 MB').should('not.exist');
        cy.then(() => expect(fake.calls('POST', '/uploads')).to.have.length(1));
    });

    it('leaves out the maps that do not fit the draft limit, says how many, and warns past 3 per analysis', () => {
        const fake = installFake(started(scenarios['over-the-cap']));
        cy.visitShare();
        // Three maps on one analysis: not past the 3-per-analysis mark yet.
        cy.contains('more than we expect for this paper').should('not.exist');

        selectLoose([
            { scenario: 'over-the-cap', name: 'cap_4.nii.gz' },
            { scenario: 'over-the-cap', name: 'cap_5.nii.gz' },
            { scenario: 'over-the-cap', name: 'cap_6.nii.gz' },
        ]);

        // The draft's limit is 4 files: one of the three goes, two are counted and left out.
        cy.contains('[role=alert]', /Not added: 2 more maps were \w+: 4 files is the maximum\. Remove some files/).should('be.visible');
        cy.get('[data-testid="map-row"]').should('have.length', 4);
        cy.then(() => {
            expect(fake.calls('POST', '/uploads').map(({ query }) => query.filename)).to.deep.equal(['cap_4.nii.gz']);
        });
        // Four maps for one analysis is more than 3 per analysis: a warning, not a refusal.
        cy.contains('[role=alert]', 'The number of maps you have uploaded is more than we expect for this paper.').should('be.visible');
        cy.contains('[role=alert]', 'does not impact the upload process').should('be.visible');
    });
});

describe('removing an uploaded file', () => {
    it('removes one file straight from the uploaded-files list, with no dialog', () => {
        const fake = installFake(scenarios['clean-paper']);
        cy.visitShare();
        cy.row('wm_z.nii.gz', 'a2').should('exist');

        cy.get('[aria-label="Remove group/wm_z.nii.gz"]').click();

        cy.get('[role=dialog]').should('not.exist');
        cy.get('[data-testid="map-row"]').should('have.length', 1);
        cy.contains('1 file').should('be.visible');
        cy.then(() => {
            const removed = fake.calls('POST', /\/remove$/);
            expect(removed.map(({ path }) => path)).to.deep.equal(['/uploads/u-wm/remove']);
        });
        cy.list('a2').should('contain', 'No maps in this analysis.');
    });

    it('removes a whole folder one file after another', () => {
        const fake = installFake(scenarios['clean-paper']);
        cy.visitShare();

        cy.get('[aria-label="Remove group"]').click();

        cy.get('[data-testid="map-row"]').should('not.exist');
        cy.then(() => {
            expect(fake.calls('POST', /\/remove$/).map(({ path }) => path)).to.deep.equal([
                '/uploads/u-faces/remove',
                '/uploads/u-wm/remove',
            ]);
        });
    });

    it('asks first before deleting a map that could not be read, and only deletes on Delete', () => {
        const fake = installFake(scenarios['unreadable-file']);
        cy.visitShare();
        cy.contains('[role=alert]', 'broken.nii.gz: This file is not a readable NIfTI image.').within(() => {
            cy.contains('button', 'Remove').click();
        });

        cy.get('[role=dialog]').within(() => {
            cy.contains('Delete this map?').should('be.visible');
            cy.contains('Are you sure you want to delete this map?').should('be.visible');
            cy.contains('button', 'Cancel').click();
        });
        cy.get('[role=dialog]').should('not.exist');
        cy.then(() => expect(fake.calls('POST', /\/remove$/)).to.have.length(0));

        cy.contains('[role=alert]', 'broken.nii.gz').contains('button', 'Remove').click();
        cy.get('[role=dialog]').contains('button', 'Delete').click();

        cy.contains('[role=alert]', 'broken.nii.gz').should('not.exist');
        cy.then(() => {
            expect(fake.calls('POST', /\/remove$/).map(({ path }) => path)).to.deep.equal(['/uploads/broken/remove']);
        });
        cy.row('good_z.nii.gz', 'a1').should('exist');
    });
});
