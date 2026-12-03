import { installFake, type Fake } from '../support/fakeShare';
import { scenarios } from '../fixtures/scenarios';
import { draft } from '../fixtures/scenarios/build';

/** The tokens the page traded, in order, each once: in development React's StrictMode runs the load
 * effect twice, so one visit can send the same token twice. */
const tokens = (fake: Fake) => [
    ...new Set(fake.calls('POST', '/session').map((call) => (call.body as { token: string }).token)),
];

describe('landing and links', () => {
    it('shows the paper and records nothing until Get started is clicked', () => {
        const fake = installFake(scenarios['fresh-draft']);
        cy.visitShare();

        cy.contains('h2', 'Neural responses to faces and houses').should('be.visible');
        cy.contains('h2', 'Add your maps to NeuroVault').should('be.visible');
        cy.contains('We found 3 analyses in your paper.').should('be.visible');
        // The link's token was traded for a cookie and is gone from the address bar.
        cy.location('hash').should('eq', '');
        cy.contains('button', 'Choose a folder').should('not.exist');
        cy.then(() => {
            expect(tokens(fake)).to.deep.equal(['tok']);
            expect(fake.calls('POST', '/opened'), 'no "opened" before the click').to.have.length(0);
        });

        cy.contains('button', 'Get started').click();

        cy.contains('button', 'Choose a folder').should('be.visible');
        cy.contains('h2', 'Add your maps to NeuroVault').should('not.exist');
        cy.then(() => expect(fake.calls('POST', '/opened')).to.have.length(1));
    });

    it('does not record an opening when the page is only loaded again', () => {
        const fake = installFake(scenarios['fresh-draft']);
        cy.visitShare();
        cy.contains('button', 'Get started').should('be.visible');
        cy.reload();
        cy.contains('button', 'Get started').should('be.visible');
        cy.then(() => expect(fake.calls('POST', '/opened')).to.have.length(0));
    });

    it('goes straight to the steps for a draft already opened', () => {
        installFake({ view: draft({ status: 'opened' }) });
        cy.visitShare();
        cy.contains('button', 'Choose a folder').should('be.visible');
        cy.contains('button', 'Get started').should('not.exist');
    });

    it('tells the author an expired link no longer works', () => {
        installFake(scenarios['expired-link']);
        cy.visitShare('old');
        cy.contains(
            '[role=alert]',
            'This link has expired or no longer works. Reply to the email you got and we will send a new one.'
        ).should('be.visible');
        cy.contains('button', 'Get started').should('not.exist');
    });

    it('treats a link the server does not know the same way', () => {
        installFake({ known: scenarios['clean-paper'] });
        cy.visitShare('unknown');
        cy.contains('[role=alert]', 'This link has expired or no longer works.').should('be.visible');
    });

    it('treats a visit with no link and no cookie as an expired link', () => {
        const fake = installFake(scenarios['clean-paper']);
        cy.visit('/share/');
        cy.contains('[role=alert]', 'This link has expired or no longer works.').should('be.visible');
        cy.then(() => expect(fake.calls('GET', '/draft')).to.have.length.at.least(1));
    });

    it('says something went wrong, not "expired", when the server fails', () => {
        installFake({ refused: 500 });
        cy.visitShare();
        cy.contains('[role=alert]', 'Something went wrong loading this page. Please try again in a moment.').should('be.visible');
    });

    it('opens the other paper when a second link is used in the same tab', () => {
        const other = draft({ paper: { ...draft().paper, title: 'A different paper about memory' } });
        const fake = installFake({ first: scenarios['clean-paper'], second: { view: other } });

        cy.visitShare('first');
        cy.contains('h2', 'Neural responses to faces and houses').should('be.visible');

        // Another link opened in the same tab changes only the fragment.
        cy.window().then((win) => {
            win.location.hash = '#second';
        });

        cy.contains('h2', 'A different paper about memory').should('be.visible');
        cy.contains('h2', 'Neural responses to faces and houses').should('not.exist');
        cy.then(() => {
            expect(tokens(fake)).to.deep.equal(['first', 'second']);
        });
    });

    it('shows a withdrawn draft as closed and lets nothing be changed', () => {
        installFake(scenarios['closed-draft']);
        cy.visitShare();
        cy.contains('[role=alert]', 'This request has been withdrawn.').should('be.visible');
        cy.contains('button', 'Choose a folder').should('be.disabled');
        cy.contains('button', /^Submit \d+ map/).should('be.disabled');
        cy.contains('button', "Can't share these maps?").should('not.exist');
        cy.contains('button', 'Need help?').should('not.exist');
        cy.get('[data-testid="map-row"]').within(() => {
            cy.get('[aria-label^="Options for"]').should('be.disabled');
            cy.get('[aria-label^="Unassign"]').should('be.disabled');
        });
    });

    it('shows a submitted draft as locked, with what was sent and no way back in', () => {
        const fake = installFake(scenarios['locked-draft']);
        cy.visitShare();
        cy.contains('[role=alert]', 'Thank you. We have your maps').should('be.visible');
        cy.contains('h2', 'What you sent').should('be.visible');
        cy.contains('faces_z.nii.gz').should('be.visible');
        cy.contains('Faces > Houses').should('be.visible');
        cy.contains('button', 'Get started').should('not.exist');
        cy.contains('button', 'Choose a folder').should('not.exist');
        cy.contains('button', /^Submit \d+ map/).should('not.exist');
        cy.contains('button', 'Need help?').should('not.exist');
        // A return visit (cookie only) is still locked.
        cy.reload();
        cy.contains('h2', 'What you sent').should('be.visible');
        cy.contains('button', 'Choose a folder').should('not.exist');
        cy.then(() => expect(fake.calls('POST', '/opened')).to.have.length(0));
    });
});
