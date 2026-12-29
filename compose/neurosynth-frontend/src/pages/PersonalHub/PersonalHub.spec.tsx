import { useAuth0 } from '@auth0/auth0-react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import useGetPoints from 'hooks/analyses/useGetPoints';
import useGetDebouncedBaseStudiesFlat from 'hooks/studies/useGetDebouncedBaseStudiesFlat';
import { useNavigate } from 'react-router-dom';
import { vi } from 'vitest';
import PersonalHub from './PersonalHub';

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
vi.mock('hooks/analyses/useGetPoints', () => ({
    default: vi.fn().mockReturnValue({ data: { metadata: { total_count: 1000 } }, isLoading: false }),
}));
vi.mock('hooks/studies/useGetDebouncedBaseStudiesFlat', () => ({
    default: vi.fn().mockReturnValue({ data: { metadata: { total_count: 2000 } }, isLoading: false }),
}));
vi.mock('./components/RecentProjects', () => ({
    default: () => <div data-testid="recent-projects" />,
}));
vi.mock('components/Buttons/useCreateProjectFlow', () => ({
    default: () => ({ startCreateProject, isCreating: false, dialogs: null }),
}));

describe('PersonalHub', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        flags.exploreSearchEnabled = false;
        vi.mocked(useAuth0).mockReturnValue({ ...vi.mocked(useAuth0)(), isAuthenticated: true });
    });

    it('puts the recent projects, which carry their meta-analyses, above the destinations', () => {
        render(<PersonalHub />);

        const recentProjects = screen.getByTestId('recent-projects');
        const compose = screen.getByRole('button', { name: /compose it yourself/i });
        expect(recentProjects.compareDocumentPosition(compose) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(screen.queryByRole('heading', { name: /your meta-analyses/i })).not.toBeInTheDocument();
    });

    it('neither fetches nor shows the study and coordinate counts', () => {
        render(<PersonalHub />);

        expect(useGetPoints).not.toHaveBeenCalled();
        expect(useGetDebouncedBaseStudiesFlat).not.toHaveBeenCalled();
        expect(screen.queryByText(/coordinates/i)).not.toBeInTheDocument();
        expect(screen.queryByText(/^studies$/i)).not.toBeInTheDocument();
    });

    it('offers composing as the only live destination, which starts a new project', async () => {
        render(<PersonalHub />);

        ['Meta-analyses', 'Build one with Synthesizer'].forEach((label) => {
            const destination = screen.getByRole('button', { name: new RegExp(label, 'i') });
            expect(destination).toBeDisabled();
            expect(destination).toHaveTextContent(/coming soon/i);
        });

        await userEvent.click(screen.getByRole('button', { name: /compose it yourself/i }));

        expect(startCreateProject).toHaveBeenCalled();
        expect(useNavigate()).not.toHaveBeenCalledWith('/projects');
    });

    it('hides the search bar until explore search is enabled', () => {
        render(<PersonalHub />);

        expect(screen.queryByRole('textbox', { name: /search/i })).not.toBeInTheDocument();
    });

    it('shows the search bar when explore search is enabled', () => {
        flags.exploreSearchEnabled = true;
        render(<PersonalHub />);

        expect(screen.getByRole('textbox', { name: /search/i })).toBeInTheDocument();
    });

    it('leaves out the landing page marketing', () => {
        render(<PersonalHub />);

        expect(screen.queryByText(/welcome to neurosynth compose/i)).not.toBeInTheDocument();
        expect(screen.queryByText(/platform comparison/i)).not.toBeInTheDocument();
        expect(screen.queryByText(/supported by the following organizations/i)).not.toBeInTheDocument();
    });

    it("replaces the previous page's title and canonical link with the hub's", () => {
        document.title = 'Public Meta-Analyses | Neurosynth Compose';
        const canonical = document.createElement('link');
        canonical.setAttribute('rel', 'canonical');
        canonical.setAttribute('href', `${window.location.origin}/meta-analyses`);
        document.head.appendChild(canonical);

        render(<PersonalHub />);

        expect(document.title).toBe('Home | Neurosynth Compose');
        const canonicalHref = document.head.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? '';
        expect(new URL(canonicalHref).pathname).toBe('/');
    });
});
