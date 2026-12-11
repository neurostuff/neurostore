import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import useGetProjects, { ProjectSearchCriteria } from 'hooks/projects/useGetProjects';
import { INeurosynthProjectReturn } from 'hooks/projects/Project.types';
import { SortBy } from 'pages/Study/Study.types';
import { useNavigate } from 'react-router-dom';
import { vi } from 'vitest';
import RecentProjects from './RecentProjects';

vi.mock('@auth0/auth0-react');
vi.mock('react-router-dom');
vi.mock('hooks/projects/useGetProjects', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    default: vi.fn(),
}));

const project = (id: string, name: string, updatedAt: string, canEditMetaAnalyses = false) =>
    ({
        id,
        name,
        updated_at: updatedAt,
        provenance: { metaAnalysisMetadata: { canEditMetaAnalyses } },
    }) as unknown as INeurosynthProjectReturn;

const PROJECTS = [
    project('p1', 'Working memory review', '2025-03-04T12:00:00+00:00'),
    project('p2', 'Amygdala and fear', '2025-02-10T12:00:00+00:00', true),
    project('p3', 'Reward anticipation', '2025-01-20T12:00:00+00:00'),
    project('p4', 'Language lateralization', '2024-12-01T12:00:00+00:00'),
];

const returnProjects = (data: INeurosynthProjectReturn[] | undefined, isLoading = false) => {
    vi.mocked(useGetProjects).mockReturnValue({ data, isLoading } as ReturnType<typeof useGetProjects>);
};

describe('RecentProjects', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        returnProjects(PROJECTS);
    });

    it("asks for the signed-in user's 4 most recently updated projects", () => {
        render(<RecentProjects />);

        const [criteria, userSub] = vi.mocked(useGetProjects).mock.calls[0];
        expect(criteria).toEqual(new ProjectSearchCriteria(1, 4, undefined, undefined, undefined, SortBy.LASTUPDATED));
        expect(criteria.descOrder).toBe(true);
        expect(userSub).toBe('some-github-user');
    });

    it('shows each project with its name and last-updated date', () => {
        render(<RecentProjects />);

        expect(screen.getByRole('heading', { name: /recent projects/i })).toBeInTheDocument();
        const cards = screen.getAllByRole('button', { name: /updated/i });
        expect(cards).toHaveLength(4);
        expect(cards[0]).toHaveTextContent('Working memory review');
        expect(cards[0]).toHaveTextContent('Updated Mar 4, 2025');
        expect(cards[3]).toHaveTextContent('Language lateralization');
    });

    it('opens a project when its card is chosen', async () => {
        render(<RecentProjects />);

        await userEvent.click(screen.getByRole('button', { name: /working memory review/i }));

        expect(useNavigate()).toHaveBeenCalledWith('/projects/p1');
    });

    it('opens the meta-analyses of a project that has reached them', async () => {
        render(<RecentProjects />);

        await userEvent.click(screen.getByRole('button', { name: /amygdala and fear/i }));

        expect(useNavigate()).toHaveBeenCalledWith('/projects/p2/meta-analyses');
    });

    it('links to all of the user’s projects', async () => {
        render(<RecentProjects />);

        await userEvent.click(screen.getByRole('button', { name: /view all projects/i }));

        expect(useNavigate()).toHaveBeenCalledWith('/projects');
    });

    it('renders nothing when the user has no projects', () => {
        returnProjects([]);

        const { container } = render(<RecentProjects />);

        expect(container).toBeEmptyDOMElement();
    });

    it('holds the space with a skeleton row while projects load', () => {
        returnProjects(undefined, true);

        render(<RecentProjects />);

        expect(screen.getByRole('region', { name: /recent projects/i })).toHaveAttribute('aria-busy', 'true');
        expect(screen.queryByRole('button', { name: /updated/i })).not.toBeInTheDocument();
    });
});
