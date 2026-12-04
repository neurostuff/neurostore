import { scenarios } from '../fixtures/scenarios';
import { installFake } from '../support/fakeShare';

const alertsWith = (text: string) => cy.get('[role=alert]').filter(`:contains("${text}")`);

describe('submitting', () => {
    it('submits a clean paper once the author has typed their name, then shows what was sent', () => {
        const fake = installFake(scenarios['clean-paper']);
        cy.visitShare();

        // Each line is a count and its words in separate elements.
        cy.get('section[aria-label=Summary]').invoke('text').should('match', /2\s*maps assigned of 2 uploaded/);
        cy.get('section[aria-label=Summary]').invoke('text').should('match', /2\s*analyses have maps out of 2 total analyses/);
        // Nothing open: no reminders at all.
        cy.contains('This is nonblocking').should('not.exist');

        cy.fieldByLabel('Your name').type('Ada Example');
        cy.contains('button', 'Submit 2 maps').click();

        cy.contains('[role=alert]', 'Thank you. We have your maps').should('be.visible');
        cy.contains('h2', 'What you sent').should('be.visible');
        cy.contains('faces_z.nii.gz').should('be.visible');
        cy.contains('z map · Faces > Houses').should('be.visible');
        cy.contains('z map · Houses > Faces').should('be.visible');
        cy.contains('button', 'Choose a folder').should('not.exist');
        cy.then(() => {
            const sent = fake.calls('POST', '/submit');
            expect(sent).to.have.length(1);
            expect(sent[0].body).to.deep.equal({ name: 'Ada Example', upload_unassigned: true });
        });

        // The draft is locked: loading the page again shows the same summary, with nothing to edit.
        cy.reload();
        cy.contains('h2', 'What you sent').should('be.visible');
        cy.contains('button', 'Choose a folder').should('not.exist');
        cy.contains('button', /^Submit \d+ map/).should('not.exist');
        cy.then(() => expect(fake.calls('POST', '/submit')).to.have.length(1));
    });

    it('needs a name: the button stays disabled while it is empty or blank', () => {
        const fake = installFake(scenarios['clean-paper']);
        cy.visitShare();

        cy.contains('button', 'Submit 2 maps').should('be.disabled');
        cy.fieldByLabel('Your name').should('have.attr', 'required');
        cy.fieldByLabel('Your name').type('   ');
        cy.contains('button', 'Submit 2 maps').should('be.disabled');
        cy.fieldByLabel('Your name').type('Ada');
        cy.contains('button', 'Submit 2 maps').should('be.enabled');
        cy.fieldByLabel('Your name').clear();
        cy.contains('button', 'Submit 2 maps').should('be.disabled');
        cy.then(() => expect(fake.calls('POST', '/submit')).to.have.length(0));
    });

    it('sends the ORCID iD and the choice about unassigned maps when given', () => {
        const fake = installFake(scenarios['clean-paper']);
        cy.visitShare();

        cy.fieldByLabel('Your name').type('Ada Example');
        cy.fieldByLabel('ORCID iD').type('0000-0002-1825-0097');
        cy.contains('label', 'Upload unassigned maps to neurovault collection').find('input[type=checkbox]').should('be.checked').uncheck();
        cy.contains('button', 'Submit 2 maps').click();

        cy.contains('h2', 'What you sent').should('be.visible');
        cy.then(() => {
            expect(fake.calls('POST', '/submit')[0].body).to.deep.equal({
                name: 'Ada Example',
                orcid: '0000-0002-1825-0097',
                upload_unassigned: false,
            });
        });
    });

    it('shows the server\'s reason when a submit is refused, and stays editable', () => {
        installFake(scenarios['clean-paper']);
        cy.intercept('POST', '**/api/share/submit', { statusCode: 409, body: { detail: 'An ORCID iD looks like 0000-0002-1825-0097.' } });
        cy.visitShare();
        cy.fieldByLabel('Your name').type('Ada Example');
        cy.fieldByLabel('ORCID iD').type('nonsense');
        cy.contains('button', 'Submit 2 maps').click();

        cy.contains('[role=alert]', 'An ORCID iD looks like 0000-0002-1825-0097.').should('be.visible');
        cy.contains('h2', 'What you sent').should('not.exist');
        cy.contains('button', 'Submit 2 maps').should('be.enabled');
    });
});

describe('the submit step\'s reminders', () => {
    it('shows one alert per kind, however many maps or analyses are behind it', () => {
        installFake(scenarios['no-match']);
        cy.visitShare();

        cy.contains('button', 'Submit 4 maps').should('be.visible');
        // Two unassigned maps: one alert.
        alertsWith('are not part of an analysis yet').should('have.length', 1).and('contain', '2 maps above are not part of an analysis yet.').and('contain', 'This is nonblocking');
        // Two analyses with no map: one alert naming both.
        alertsWith('have no map yet').should('have.length', 1).and('contain', '2 analyses above have no map yet: “Houses > Faces” and “Working memory load”.');
        // Two maps carry a warning (peaks not found, thresholded): one alert with the count.
        alertsWith('have warnings').should('have.length', 1).and('contain', '2 maps above have warnings. This is nonblocking - you can submit anyway.');
    });

    it('updates the reminders as the author moves maps, in the singular when one is left', () => {
        installFake(scenarios['no-match']);
        cy.visitShare();

        cy.get('[aria-label="Options for loose_one.nii.gz"]').click();
        cy.get('[role=menu]').contains('[role=menuitem]', 'Houses > Faces').click();

        alertsWith('is not part of an analysis').should('have.length', 1).and('contain', '1 map above is not part of an analysis yet.');
        alertsWith('No map for').should('have.length', 1).and('contain', 'No map for “Working memory load” yet');
        alertsWith('have no map yet').should('not.exist');

        cy.get('[aria-label="Options for loose_two.nii.gz"]').click();
        cy.get('[role=menu]').contains('[role=menuitem]', 'Working memory load').click();

        alertsWith('not part of an analysis').should('not.exist');
        alertsWith('No map for').should('not.exist');
        cy.get('section[aria-label=Summary]').invoke('text').should('match', /4\s*maps assigned of 4 uploaded/);
    });

    it('counts a left/right swap as one map with a warning, in the singular', () => {
        installFake(scenarios['lr-flip']);
        cy.visitShare();

        cy.row('flipped_z.nii.gz', 'a1').contains('[role=button]', 'Left/right swapped').should('be.visible');
        alertsWith('has a warning').should('have.length', 1).and('contain', 'One map above has a warning. This is nonblocking');
    });

    it('does not block submitting with warnings open', () => {
        const fake = installFake(scenarios['no-match']);
        cy.visitShare();

        cy.fieldByLabel('Your name').type('Ada Example');
        cy.contains('button', 'Submit 4 maps').should('be.enabled').click();

        cy.contains('h2', 'What you sent').should('be.visible');
        // Maps on no analysis are listed as such.
        cy.contains('loose_one.nii.gz').should('contain', 'no analysis');
        cy.then(() => expect(fake.calls('POST', '/submit')).to.have.length(1));
    });
});
