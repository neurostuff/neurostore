import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import useGetRecentMetaAnalyses from 'hooks/metaAnalyses/useGetRecentMetaAnalyses';
import { useNavigate } from 'react-router-dom';
import { vi } from 'vitest';
import RecentMetaAnalyses from './RecentMetaAnalyses';

vi.mock('@auth0/auth0-react');
vi.mock('react-router-dom');
vi.mock('hooks/metaAnalyses/useGetRecentMetaAnalyses', () => ({ default: vi.fn() }));

const META_ANALYSES = [
    { id: 'ma1', name: 'Working memory ALE', project: 'p1', updated_at: '2025-03-04T12:00:00+00:00' },
    { id: 'ma2', name: 'Fear MKDA', project: null, updated_at: '2025-02-10T12:00:00+00:00' },
    { id: 'ma3', name: 'Reward KDA', project: 'p3', updated_at: null, created_at: '2025-01-20T12:00:00+00:00' },
];

const refetch = vi.fn();

const returnMetaAnalyses = (data: object[] | undefined, isLoading = false, isError = false) => {
    vi.mocked(useGetRecentMetaAnalyses).mockReturnValue({ data, isLoading, isError, refetch } as unknown as ReturnType<
        typeof useGetRecentMetaAnalyses
    >);
};

describe('RecentMetaAnalyses', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        returnMetaAnalyses(META_ANALYSES);
    });

    it("asks for the signed-in user's meta-analyses", () => {
        render(<RecentMetaAnalyses />);

        expect(useGetRecentMetaAnalyses).toHaveBeenCalledWith('some-github-user');
    });

    it('shows each meta-analysis with its name and last-updated date', () => {
        render(<RecentMetaAnalyses />);

        expect(screen.getByRole('heading', { name: /your meta-analyses/i })).toBeInTheDocument();
        const cards = screen.getAllByRole('button', { name: /updated/i });
        expect(cards).toHaveLength(3);
        expect(cards[0]).toHaveTextContent('Working memory ALE');
        expect(cards[0]).toHaveTextContent('Updated Mar 4, 2025');
        expect(cards[2]).toHaveTextContent('Updated Jan 20, 2025');
    });

    it('has no link to view all meta-analyses', () => {
        render(<RecentMetaAnalyses />);

        expect(screen.queryByRole('button', { name: /view all/i })).not.toBeInTheDocument();
    });

    it('opens a meta-analysis inside its project', async () => {
        render(<RecentMetaAnalyses />);

        await userEvent.click(screen.getByRole('button', { name: /working memory ale/i }));

        expect(useNavigate()).toHaveBeenCalledWith('/projects/p1/meta-analyses/ma1');
    });

    it('opens a meta-analysis without a project on its own page', async () => {
        render(<RecentMetaAnalyses />);

        await userEvent.click(screen.getByRole('button', { name: /fear mkda/i }));

        expect(useNavigate()).toHaveBeenCalledWith('/meta-analyses/ma2');
    });

    it('renders nothing when the user has no meta-analyses', () => {
        returnMetaAnalyses([]);

        const { container } = render(<RecentMetaAnalyses />);

        expect(container).toBeEmptyDOMElement();
    });

    it('holds the space with a skeleton row while meta-analyses load', () => {
        returnMetaAnalyses(undefined, true);

        render(<RecentMetaAnalyses />);

        expect(screen.getByRole('region', { name: /your meta-analyses/i })).toHaveAttribute('aria-busy', 'true');
        expect(screen.queryByRole('button', { name: /updated/i })).not.toBeInTheDocument();
    });

    it('keeps the section and offers a retry when meta-analyses fail to load', async () => {
        returnMetaAnalyses(undefined, false, true);

        render(<RecentMetaAnalyses />);

        const section = screen.getByRole('region', { name: /your meta-analyses/i });
        expect(section).toHaveTextContent("Couldn't load your meta-analyses.");
        await userEvent.click(screen.getByRole('button', { name: /retry/i }));
        expect(refetch).toHaveBeenCalled();
    });

    it('leaves out the updated line when a meta-analysis has no valid date', () => {
        returnMetaAnalyses([
            { id: 'ma1', name: 'Undated ALE', project: 'p1', updated_at: null, created_at: null },
            { id: 'ma2', name: 'Garbled MKDA', project: 'p1', updated_at: 'not-a-date' },
        ]);

        render(<RecentMetaAnalyses />);

        expect(screen.getByRole('button', { name: /undated ale/i })).not.toHaveTextContent(/updated/i);
        expect(screen.getByRole('button', { name: /garbled mkda/i })).not.toHaveTextContent(/updated/i);
    });
});
