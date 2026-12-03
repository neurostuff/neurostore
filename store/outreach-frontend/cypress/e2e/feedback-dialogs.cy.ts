import { scenarios } from '../fixtures/scenarios';
import { installFake } from '../support/fakeShare';

const WRONG_LINK = /Something( is|'s)? wrong with this analysis/i;

/** Choose an option of one of the dialog's select fields. */
function pick(label: string, option: string) {
    cy.get('[role=dialog]').contains('label', label).parent().find('[role=combobox]').click();
    cy.get('[role=listbox]').contains('[role=option]', option).click();
}

describe('reporting a problem with an analysis', () => {
    it('puts the link under the analysis name, inside the accordion header', () => {
        installFake(scenarios['clean-paper']);
        cy.visitShare();

        cy.get('#analysis-a1 .MuiAccordionSummary-root').within(() => {
            cy.contains('Faces > Houses').should('be.visible');
            cy.contains('button', WRONG_LINK).should('be.visible');
        });
        // Directly under the name, not beside it or in the body.
        cy.get('#analysis-a1 .MuiAccordionSummary-root').then(($summary) => {
            const name = $summary.find('span').filter((_, el) => el.textContent === 'Faces > Houses')[0];
            const link = $summary.find('button')[0];
            expect(link.getBoundingClientRect().top).to.be.at.least(name.getBoundingClientRect().bottom - 1);
        });
    });

    it('does not open or close the analysis when the link is used', () => {
        installFake(scenarios['clean-paper']);
        cy.visitShare();
        const summary = () => cy.get('#analysis-a1 .MuiAccordionSummary-root');

        summary().should('have.attr', 'aria-expanded', 'true');
        summary().contains('button', WRONG_LINK).click();
        cy.get('[role=dialog]').should('be.visible');
        summary().should('have.attr', 'aria-expanded', 'true');
        cy.get('[role=dialog]').contains('button', 'Cancel').click();
        cy.get('[role=dialog]').should('not.exist');
        summary().should('have.attr', 'aria-expanded', 'true');
        cy.row('faces_z.nii.gz', 'a1').should('be.visible');

        // The rest of the header still toggles it.
        summary().contains('Faces > Houses').click();
        summary().should('have.attr', 'aria-expanded', 'false');
        cy.row('faces_z.nii.gz', 'a1').should('not.be.visible');
    });

    it('sends the issue request with the analysis, reason and note, and says it went through', () => {
        const fake = installFake(scenarios['clean-paper']);
        cy.visitShare();

        cy.get('#analysis-a1 .MuiAccordionSummary-root').contains('button', WRONG_LINK).click();
        cy.get('[role=dialog]').contains('Something\'s wrong with “Faces > Houses”').should('be.visible');
        pick("What's wrong", 'The direction or name is wrong');
        cy.get('[role=dialog]').contains('label', 'Anything we should know').parent().find('textarea:not([aria-hidden])').type('The name reads backwards');
        cy.get('[role=dialog]').contains('button', 'Submit').click();

        cy.get('[role=dialog]').should('not.exist');
        cy.contains('[role=alert]', "Thanks, we've noted it. You can carry on; you don't need to fix it.").should('be.visible');
        cy.then(() => {
            const sent = fake.calls('POST', '/issues');
            expect(sent).to.have.length(1);
            expect(sent[0].body).to.deep.equal({
                kind: 'extraction_error',
                analysis_key: 'a1',
                reason: 'wrong_direction',
                note: 'The name reads backwards',
            });
        });
        // It shows under the analysis, which stays open.
        cy.get('#analysis-a1').should('contain', 'You told us: The direction or name is wrong');
        cy.get('#analysis-a1 .MuiAccordionSummary-root').should('have.attr', 'aria-expanded', 'true');
    });

    it('sends the default reason when only the button is pressed, and needs a note for "Something else"', () => {
        const fake = installFake(scenarios['clean-paper']);
        cy.visitShare();

        cy.get('#analysis-a2 .MuiAccordionSummary-root').contains('button', WRONG_LINK).click();
        pick("What's wrong", 'Something else');
        cy.get('[role=dialog]').contains('button', 'Submit').should('be.disabled');
        pick("What's wrong", 'The coordinates are wrong');
        cy.get('[role=dialog]').contains('button', 'Submit').should('be.enabled').click();

        cy.then(() => {
            expect(fake.calls('POST', '/issues')[0].body).to.deep.equal({
                kind: 'extraction_error',
                analysis_key: 'a2',
                reason: 'wrong_coordinates',
            });
        });
    });

    it('sends nothing when the dialog is cancelled', () => {
        const fake = installFake(scenarios['clean-paper']);
        cy.visitShare();
        cy.get('#analysis-a1 .MuiAccordionSummary-root').contains('button', WRONG_LINK).click();
        cy.get('[role=dialog]').contains('button', 'Cancel').click();
        cy.then(() => expect(fake.calls('POST', '/issues')).to.have.length(0));
    });

    it('reports a missing analysis with no analysis key', () => {
        const fake = installFake(scenarios['clean-paper']);
        cy.visitShare();

        cy.contains('button', 'An analysis is missing').click();
        cy.get('[role=dialog]').contains('An analysis is missing').should('be.visible');
        cy.get('[role=dialog]').contains('label', 'Which analysis, and where in the paper?').parent().find('textarea:not([aria-hidden])').type('The memory contrast, Table 3');
        cy.get('[role=dialog]').contains('button', 'Submit').click();

        cy.contains('You told us an analysis is missing. Thank you.').should('be.visible');
        cy.then(() => {
            expect(fake.calls('POST', '/issues')[0].body).to.deep.equal({
                kind: 'extraction_error',
                reason: 'missing_analysis',
                note: 'The memory contrast, Table 3',
            });
        });
    });
});

describe('asking for help', () => {
    it('needs a note, then sends it as a help issue', () => {
        const fake = installFake(scenarios['clean-paper']);
        cy.visitShare();

        cy.contains('button', 'Need help?').click();
        cy.get('[role=dialog]').within(() => {
            cy.contains('This reaches the person who emailed you.').should('be.visible');
            cy.contains('button', 'Send').should('be.disabled');
            cy.contains('label', "What's the problem?").parent().find('textarea:not([aria-hidden])').type('I cannot find the folder');
            cy.contains('button', 'Send').should('be.enabled').click();
        });

        cy.contains('[role=alert]', 'Sent. The person who emailed you will reply by email.').should('be.visible');
        cy.then(() => {
            const sent = fake.calls('POST', '/issues');
            expect(sent).to.have.length(1);
            expect(sent[0].body).to.deep.equal({ kind: 'help', note: 'I cannot find the folder' });
        });
    });

    it('opens empty again after a message went through', () => {
        installFake(scenarios['clean-paper']);
        cy.visitShare();
        cy.contains('button', 'Need help?').click();
        cy.get('[role=dialog]').find('textarea:not([aria-hidden])').type('first');
        cy.get('[role=dialog]').contains('button', 'Send').click();
        cy.get('[role=dialog]').should('not.exist');
        cy.contains('button', 'Need help?').click();
        cy.get('[role=dialog]').find('textarea:not([aria-hidden])').should('have.value', '');
    });
});

describe("the \"Can't share these maps?\" dialog", () => {
    const open = () => cy.contains('button', "Can't share these maps?").click();

    it('sends the default answer', () => {
        const fake = installFake(scenarios['clean-paper']);
        cy.visitShare();
        open();
        cy.get('[role=dialog]').within(() => {
            cy.contains("Can't share these maps?").should('be.visible');
            cy.contains("I don't have these maps any more").should('be.visible');
            cy.contains('button', 'Send').click();
        });

        cy.contains('[role=alert]', 'Thanks for letting us know. You can still upload maps here if that changes.').should('be.visible');
        cy.then(() => expect(fake.calls('POST', '/reply')[0].body).to.deep.equal({ kind: 'no_maps' }));
    });

    it('asks who else to contact when the author is the wrong person, and sends the note', () => {
        const fake = installFake(scenarios['clean-paper']);
        cy.visitShare();
        open();
        pick('Which is it', "I'm not the right person");
        cy.get('[role=dialog]').contains('label', 'Who should we ask instead? (optional)').parent().find('textarea:not([aria-hidden])').type('Dr Sample');
        cy.get('[role=dialog]').contains('button', 'Send').click();

        cy.then(() => expect(fake.calls('POST', '/reply')[0].body).to.deep.equal({ kind: 'wrong_person', note: 'Dr Sample' }));
    });

    it('asks where already-shared maps are and sends the link', () => {
        const fake = installFake(scenarios['clean-paper']);
        cy.visitShare();
        open();
        pick('Which is it', 'They are already shared elsewhere');
        cy.get('[role=dialog]').contains('label', 'Where are they?').parent().find('input').type('https://osf.io/abcde');
        cy.get('[role=dialog]').contains('button', 'Send').click();

        cy.then(() => expect(fake.calls('POST', '/reply')[0].body).to.deep.equal({ kind: 'already_shared', link: 'https://osf.io/abcde' }));
    });

    it('stops emails with its own button and message', () => {
        const fake = installFake(scenarios['clean-paper']);
        cy.visitShare();
        open();
        pick('Which is it', 'Stop emailing me');
        cy.get('[role=dialog]').within(() => {
            cy.contains("We won't email this address about any paper again.").should('be.visible');
            cy.contains('button', 'Send').should('not.exist');
            cy.contains('button', 'Stop emails').click();
        });

        cy.contains('[role=alert]', "Done. We won't email this address again.").should('be.visible');
        cy.then(() => expect(fake.calls('POST', '/reply')[0].body).to.deep.equal({ kind: 'unsubscribe' }));
    });
});
