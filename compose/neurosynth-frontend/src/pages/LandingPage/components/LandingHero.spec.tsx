import { useAuth0 } from '@auth0/auth0-react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import LandingHero from './LandingHero';

const flags = vi.hoisted(() => ({ exploreSearchEnabled: false }));
const startCreateProject = vi.hoisted(() => vi.fn());

vi.mock('@auth0/auth0-react');
vi.mock('react-router-dom');
vi.mock('notistack');
vi.mock('components/Hub/Hub.consts', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    get EXPLORE_SEARCH_ENABLED() {
        return flags.exploreSearchEnabled;
    },
}));
vi.mock('components/NeurosynthActivitySummary', () => ({
    default: () => <div data-testid="activity-summary" />,
}));
vi.mock('./LandingBrainViewer', () => ({
    default: () => <div data-testid="brain-viewer" />,
}));
vi.mock('components/Buttons/useCreateProjectFlow', () => ({
    default: () => ({ startCreateProject, isCreating: false, dialogs: null }),
}));

const signIn = (isAuthenticated: boolean) => {
    vi.mocked(useAuth0).mockReturnValue({
        ...vi.mocked(useAuth0)(),
        isAuthenticated,
    });
};

const stubScreenIsAtLeastMd = (matches: boolean) => {
    vi.stubGlobal(
        'matchMedia',
        vi.fn().mockImplementation((query: string) => ({
            matches,
            media: query,
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            addListener: vi.fn(),
            removeListener: vi.fn(),
        }))
    );
};

describe('LandingHero', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        flags.exploreSearchEnabled = false;
        signIn(false);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('welcomes the visitor to neurosynth', () => {
        render(<LandingHero />);

        expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Welcome to neurosynth$/);
    });

    it('shows the study and coordinate counts', () => {
        render(<LandingHero />);

        expect(screen.getByTestId('activity-summary')).toBeInTheDocument();
    });

    it('offers composing a meta-analysis as the only live destination', () => {
        render(<LandingHero />);

        expect(screen.getByRole('button', { name: /compose it yourself/i })).toBeEnabled();
        ['Meta-analyses', 'Build one with Synthesizer'].forEach((label) => {
            const destination = screen.getByRole('button', { name: new RegExp(label, 'i') });
            expect(destination).toBeDisabled();
            expect(destination).toHaveTextContent(/coming soon/i);
        });
    });

    it('does not render location search or map decoding', () => {
        render(<LandingHero />);

        expect(screen.queryByText(/search by location/i)).not.toBeInTheDocument();
        expect(screen.queryByText(/decode a brain map/i)).not.toBeInTheDocument();
    });

    it('asks a signed-out visitor to log in when they choose to compose', async () => {
        render(<LandingHero />);

        await userEvent.click(screen.getByRole('button', { name: /compose it yourself/i }));

        expect(useAuth0().getAccessTokenWithPopup).toHaveBeenCalled();
        expect(startCreateProject).not.toHaveBeenCalled();
    });

    it('starts a new project for a signed-in user who chooses to compose', async () => {
        signIn(true);
        render(<LandingHero />);

        await userEvent.click(screen.getByRole('button', { name: /compose it yourself/i }));

        expect(startCreateProject).toHaveBeenCalled();
        expect(useAuth0().getAccessTokenWithPopup).not.toHaveBeenCalled();
    });

    it('hides the search bar until explore search is enabled', () => {
        render(<LandingHero />);

        expect(screen.queryByRole('textbox', { name: /search/i })).not.toBeInTheDocument();
    });

    it('shows the search bar when explore search is enabled', () => {
        flags.exploreSearchEnabled = true;
        render(<LandingHero />);

        expect(screen.getByRole('textbox', { name: /search/i })).toBeInTheDocument();
    });

    it('shows the brain viewer from the md breakpoint up', () => {
        stubScreenIsAtLeastMd(true);
        render(<LandingHero />);

        expect(screen.getByTestId('brain-viewer')).toBeInTheDocument();
    });

    it('leaves the brain viewer out below the md breakpoint', () => {
        stubScreenIsAtLeastMd(false);
        render(<LandingHero />);

        expect(screen.queryByTestId('brain-viewer')).not.toBeInTheDocument();
    });
});
