import { useAuth0 } from '@auth0/auth0-react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { Mock } from 'vitest';
import SynthesizerPage from './SynthesizerPage';
import { INTRO_SEEN_KEY } from './SynthesizerPage.consts';

vi.mock('@auth0/auth0-react');
vi.mock('../../../seo/hooks', () => ({ usePageMetadata: vi.fn(), usePrerenderReady: vi.fn() }));

const navigate = vi.fn();
vi.mock('react-router-dom', async () => ({
    ...(await vi.importActual('react-router-dom')),
    useNavigate: () => navigate,
}));

const renderPage = () =>
    render(
        <MemoryRouter>
            <SynthesizerPage />
        </MemoryRouter>
    );

describe('SynthesizerPage', () => {
    beforeEach(() => {
        navigate.mockReset();
        // A returning visitor; the first-visit video has its own tests.
        window.localStorage.setItem(INTRO_SEEN_KEY, 'yes');
        (useAuth0 as Mock).mockReturnValue({ isAuthenticated: false, getAccessTokenWithPopup: vi.fn() });
    });

    it('gives the install commands for the agent the visitor picks', async () => {
        renderPage();
        expect(screen.getByText('claude plugin install synthesizer@synthesizer')).toBeInTheDocument();

        await userEvent.click(screen.getByRole('tab', { name: 'Codex' }));
        expect(screen.getByText('codex plugin add synthesizer@synthesizer')).toBeInTheDocument();
        expect(screen.queryByText('claude plugin install synthesizer@synthesizer')).not.toBeInTheDocument();
    });

    it('says what comes back here and asks a visitor to sign in', () => {
        renderPage();
        expect(screen.getByText(/private until you publish it/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Sign in or create an account' })).toBeInTheDocument();
    });

    it('points to the quick start', () => {
        renderPage();
        expect(screen.getByRole('link', { name: /read the quick start/i })).toHaveAttribute(
            'href',
            'https://neurostuff.github.io/synthesizer/quickstart/'
        );
    });

    it('opens the overview video on a first visit only, and on request after that', async () => {
        window.localStorage.removeItem(INTRO_SEEN_KEY);
        const { unmount } = renderPage();
        expect(screen.getByRole('dialog', { name: /two and a half minutes/i })).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Close' }));
        expect(window.localStorage.getItem(INTRO_SEEN_KEY)).toBeTruthy();
        unmount();

        renderPage();
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: /watch the overview/i }));
        expect(screen.getByRole('dialog', { name: /two and a half minutes/i })).toBeInTheDocument();
    });

    it('sends a signed-in user to their projects', async () => {
        (useAuth0 as Mock).mockReturnValue({ isAuthenticated: true });
        renderPage();
        await userEvent.click(screen.getByRole('button', { name: 'Go to my projects' }));
        expect(navigate).toHaveBeenCalledWith('/projects');
    });
});
