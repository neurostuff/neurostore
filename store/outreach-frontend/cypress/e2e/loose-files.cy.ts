import { scenarios } from '../fixtures/scenarios';
import { started } from '../fixtures/scenarios/build';
import { installFake } from '../support/fakeShare';
import { selectLoose } from '../support/files';

describe('choosing loose files', () => {
    it('uploads each file by name only, with no path', () => {
        const fake = installFake(started(scenarios['fresh-draft']));
        cy.visitShare();
        selectLoose([
            { scenario: 'fresh-draft', name: 'faces_z.nii.gz' },
            { scenario: 'fresh-draft', name: 'mystery.nii.gz' },
            { scenario: 'fresh-draft', name: 'spmT_0001.nii' },
        ]);

        cy.contains('3 files').should('be.visible');
        cy.then(() => {
            const sent = fake.calls('POST', '/uploads');
            expect(sent.map(({ query }) => query)).to.deep.equal([
                { filename: 'faces_z.nii.gz' },
                { filename: 'mystery.nii.gz' },
                { filename: 'spmT_0001.nii' },
            ]);
            sent.forEach(({ query }) => expect(query).not.to.have.property('path'));
        });
        // Files that came with no folder are listed together as individual files.
        cy.contains('h3', 'Individual files').should('be.visible');
    });

    it('goes straight to upload: loose files are not put through a picker', () => {
        installFake(started(scenarios['fresh-draft']));
        cy.visitShare();
        selectLoose([{ scenario: 'fresh-draft', name: 'faces_z.nii.gz' }]);
        cy.contains('1 file').should('be.visible');
        cy.get('[role=dialog]').should('not.exist');
    });

    it('leaves maps the system could not place in Unassigned, and they can be moved onto an analysis', () => {
        const fake = installFake(started(scenarios['fresh-draft']));
        cy.visitShare();
        selectLoose([
            { scenario: 'fresh-draft', name: 'faces_z.nii.gz' },
            { scenario: 'fresh-draft', name: 'mystery.nii.gz' },
        ]);

        cy.row('faces_z.nii.gz', 'a1').should('exist');
        cy.row('mystery.nii.gz', 'unassigned').should('exist');
        cy.list('unassigned').should('not.contain', 'faces_z.nii.gz');

        cy.row('mystery.nii.gz', 'unassigned').find('[aria-label="Options for mystery.nii.gz"]').click();
        cy.get('[role=menu]').contains('[role=menuitem]', 'Working memory load').click();

        cy.row('mystery.nii.gz', 'a3').should('exist');
        cy.list('unassigned').should('contain', 'Every map is on an analysis.');
        cy.then(() => {
            const patches = fake.calls('PATCH', /^\/uploads\//);
            expect(patches).to.have.length(1);
            expect(patches[0].path).to.equal('/uploads/l-mystery');
            expect(patches[0].body).to.deep.equal({ analysis_keys: ['a3'] });
        });
        // The author's own placement is solid, not dashed.
        cy.row('mystery.nii.gz', 'a3').should('have.css', 'border-top-style', 'solid');
    });
});
