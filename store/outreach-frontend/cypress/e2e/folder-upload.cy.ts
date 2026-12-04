import { scenarios, type ScenarioName } from '../fixtures/scenarios';
import { started } from '../fixtures/scenarios/build';
import { installFake } from '../support/fakeShare';
import { chooseFolder, type Picked } from '../support/files';

const fresh: ScenarioName = 'fresh-draft';
const folder: Picked[] = [
    { scenario: fresh, name: 'faces_z.nii.gz', path: 'results/faces/faces_z.nii.gz' },
    { scenario: fresh, name: 'faces_effect.nii.gz', path: 'results/faces/faces_effect.nii.gz' },
    { scenario: fresh, name: 'wm_z.nii.gz', path: 'results/wm/wm_z.nii.gz' },
];

describe('choosing a folder', () => {
    it('uploads each map with its filename and its path in the folder', () => {
        const fake = installFake(started(scenarios[fresh]));
        cy.visitShare();
        // Not a picker: the page sends what the folder holds straight away.
        chooseFolder(folder);

        cy.contains('[role=alert]', 'uploading and checking').should('not.exist');
        cy.then(() => {
            const sent = fake.calls('POST', '/uploads');
            expect(sent.map(({ query }) => query)).to.deep.equal([
                { filename: 'faces_z.nii.gz', path: 'results/faces/faces_z.nii.gz' },
                { filename: 'faces_effect.nii.gz', path: 'results/faces/faces_effect.nii.gz' },
                { filename: 'wm_z.nii.gz', path: 'results/wm/wm_z.nii.gz' },
            ]);
            // The file's own bytes go as the request body.
            sent.forEach(({ bytes }) => expect(bytes).to.be.greaterThan(0));
        });
        cy.get('[role=dialog]').should('not.exist');
    });

    it('lists the folder with its files and shows the maps where the system put them', () => {
        installFake(started(scenarios[fresh]));
        cy.visitShare();
        chooseFolder(folder);

        // The uploaded-files list: one folder, three files.
        cy.contains('h3', 'results').should('be.visible');
        cy.contains('3 files').should('be.visible');
        cy.contains('Files from results/').should('be.visible');

        // A z map with its effect map sit together on Faces > Houses, dashed (a suggestion).
        cy.list('a1').find('[role=group][aria-label=Autogrouped]').within(() => {
            cy.get('[data-testid="map-row"]').should('have.length', 2);
            cy.contains('faces_z.nii.gz').should('be.visible');
            cy.contains('faces_effect.nii.gz').should('be.visible');
        });
        cy.row('faces_z.nii.gz', 'a1').should('have.css', 'border-top-style', 'dashed');
        cy.row('wm_z.nii.gz', 'a2').should('exist');
        cy.list('unassigned').should('contain', 'Every map is on an analysis.');
        cy.contains('button', 'Submit 3 maps').should('be.visible');
    });

    it('passes over files that are not maps without a word', () => {
        const fake = installFake(started(scenarios[fresh]));
        cy.visitShare();
        chooseFolder([...folder, { name: 'design.txt', path: 'results/design.txt', contents: 'not a map' }]);

        cy.contains('3 files').should('be.visible');
        cy.get('[role=alert]').should('not.contain', 'design.txt');
        cy.then(() => expect(fake.calls('POST', '/uploads')).to.have.length(3));
    });

    it('sends only new files when the same folder is chosen again', () => {
        const fake = installFake(started(scenarios[fresh]));
        cy.visitShare();
        chooseFolder(folder);
        cy.contains('3 files').should('be.visible');
        chooseFolder(folder);

        cy.contains('[role=alert]', 'Nothing to add: We found no new .nii or .nii.gz files there.').should('be.visible');
        cy.then(() => expect(fake.calls('POST', '/uploads')).to.have.length(3));
    });
});
