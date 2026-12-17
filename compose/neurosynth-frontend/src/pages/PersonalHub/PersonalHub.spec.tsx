import { useAuth0 } from '@auth0/auth0-react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import useGetPoints from 'hooks/analyses/useGetPoints';
import useGetDebouncedBaseStudiesFlat from 'hooks/studies/useGetDebouncedBaseStudiesFlat';
import { useNavigate } from 'react-router-dom';
import { vi } from 'vitest';
import PersonalHub from './PersonalHub';

const flags = vi.hoisted(() => ({ exploreSearchEnabled: false }));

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
vi.mock('./components/RecentMetaAnalyses', () => ({
    default: () => <div data-testid="recent-meta-analyses" />,
}));

describe('PersonalHub', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        flags.exploreSearchEnabled = false;
        vi.mocked(useAuth0).mockReturnValue({ ...vi.mocked(useAuth0)(), isAuthenticated: true });
    });

    it('puts the recent projects, then the meta-analyses, above the destinations', () => {
        render(<PersonalHub />);

        const recentProjects = screen.getByTestId('recent-projects');
        const recentMetaAnalyses = screen.getByTestId('recent-meta-analyses');
        const compose = screen.getByRole('button', { name: /compose it yourself/i });
        expect(
            recentProjects.compareDocumentPosition(recentMetaAnalyses) & Node.DOCUMENT_POSITION_FOLLOWING
        ).toBeTruthy();
        expect(recentMetaAnalyses.compareDocumentPosition(compose) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('neither fetches nor shows the study and coordinate counts', () => {
        render(<PersonalHub />);

        expect(useGetPoints).not.toHaveBeenCalled();
        expect(useGetDebouncedBaseStudiesFlat).not.toHaveBeenCalled();
        expect(screen.queryByText(/coordinates/i)).not.toBeInTheDocument();
        expect(screen.queryByText(/^studies$/i)).not.toBeInTheDocument();
    });

    it('offers composing, by hand or with Synthesizer, as the live destinations', async () => {
        render(<PersonalHub />);

        ['Explore meta-analyses', 'Data stories'].forEach((label) => {
            const destination = screen.getByRole('button', { name: new RegExp(label, 'i') });
            expect(destination).toBeDisabled();
            expect(destination).toHaveTextContent(/coming soon/i);
        });
        expect(screen.getByRole('button', { name: /build one with synthesizer/i })).toBeEnabled();

        await userEvent.click(screen.getByRole('button', { name: /compose it yourself/i }));
        expect(useNavigate()).toHaveBeenCalledWith('/projects');

        await userEvent.click(screen.getByRole('button', { name: /build one with synthesizer/i }));
        expect(useNavigate()).toHaveBeenCalledWith('/synthesizer');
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

        expect(screen.queryByText(/welcome to neurosynth/i)).not.toBeInTheDocument();
        expect(screen.queryByText(/platform comparison/i)).not.toBeInTheDocument();
        expect(screen.queryByText(/supported by the following organizations/i)).not.toBeInTheDocument();
    });

    it("replaces the previous page's title and canonical link with the hub's", () => {
        document.title = 'Public Meta-Analyses | Neurosynth';
        const canonical = document.createElement('link');
        canonical.setAttribute('rel', 'canonical');
        canonical.setAttribute('href', `${window.location.origin}/meta-analyses`);
        document.head.appendChild(canonical);

        render(<PersonalHub />);

        expect(document.title).toBe('Home | Neurosynth');
        const canonicalHref = document.head.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? '';
        expect(new URL(canonicalHref).pathname).toBe('/');
    });
});
