import { useAuth0 } from '@auth0/auth0-react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import useGetProjects, { ProjectSearchCriteria } from 'hooks/projects/useGetProjects';
import useProjectActiveStep from 'hooks/projects/useProjectActiveStep';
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
vi.mock('hooks/projects/useProjectActiveStep', () => ({ default: vi.fn() }));
vi.mock('components/Buttons/CreateProjectButton', () => ({
    default: () => <button type="button">NEW PROJECT</button>,
}));

const ACTIVE_STEPS: Record<string, number> = { p1: 1, p2: 3, p3: -1, p4: 0 };
const META_ANALYSES: Record<string, { id: string; name: string | null }[]> = {
    p2: [
        { id: 'm1', name: 'Fear conditioning' },
        { id: 'm2', name: null },
    ],
};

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

const refetch = vi.fn();

const returnProjects = (data: INeurosynthProjectReturn[] | undefined, isLoading = false, isError = false) => {
    vi.mocked(useGetProjects).mockReturnValue({ data, isLoading, isError, refetch } as unknown as ReturnType<
        typeof useGetProjects
    >);
};

describe('RecentProjects', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        returnProjects(PROJECTS);
        vi.mocked(useProjectActiveStep).mockImplementation(
            (p) =>
                ({
                    activeStep: ACTIVE_STEPS[(p as INeurosynthProjectReturn).id || ''],
                    metaAnalyses: META_ANALYSES[(p as INeurosynthProjectReturn).id || ''] || [],
                    metaAnalysesWithResults: [],
                }) as unknown as ReturnType<typeof useProjectActiveStep>
        );
    });

    it("asks for the signed-in user's 4 most recently updated projects", () => {
        render(<RecentProjects />);

        const [criteria, userSub] = vi.mocked(useGetProjects).mock.calls[0];
        expect(criteria).toEqual(new ProjectSearchCriteria(1, 4, undefined, undefined, undefined, SortBy.LASTUPDATED));
        expect(criteria.descOrder).toBe(true);
        expect(userSub).toBe('some-github-user');
    });

    it('waits for a user before asking for projects', () => {
        vi.mocked(useAuth0).mockReturnValueOnce({ ...vi.mocked(useAuth0)(), user: undefined });

        render(<RecentProjects />);

        const [, userSub, enabled] = vi.mocked(useGetProjects).mock.calls[0];
        expect(userSub).toBeUndefined();
        expect(enabled).toBe(false);
    });

    it('asks for projects once there is a user', () => {
        render(<RecentProjects />);

        expect(vi.mocked(useGetProjects).mock.calls[0][2]).toBe(true);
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

    it('marks the step a project is on, with earlier steps done and later ones not started', () => {
        render(<RecentProjects />);

        const card = screen.getByRole('button', { name: /working memory review/i });
        expect(card).toHaveTextContent('Curation, done');
        expect(card).toHaveTextContent('Extraction, current step');
        expect(card).toHaveTextContent('Meta Analyses, not started');
    });

    it('marks every step done once a meta-analysis has results', () => {
        render(<RecentProjects />);

        const card = screen.getByRole('button', { name: /amygdala and fear/i });
        expect(card).toHaveTextContent('Curation, done');
        expect(card).toHaveTextContent('Extraction, done');
        expect(card).toHaveTextContent('Meta Analyses (2), done');
    });

    it("counts a project's meta-analyses on its card, in place of a row of their own", () => {
        render(<RecentProjects />);

        expect(screen.getByRole('button', { name: /amygdala and fear/i })).toHaveTextContent('Meta Analyses (2)');
        expect(screen.getByRole('button', { name: /working memory review/i })).not.toHaveTextContent('(');
    });

    it("lists a project's meta-analyses by name, each linking to its page", () => {
        render(<RecentProjects />);

        const list = screen.getByRole('list', { name: /meta-analyses in amygdala and fear/i });
        expect(within(list).getByRole('link', { name: 'Fear conditioning' })).toHaveAttribute(
            'href',
            '/projects/p2/meta-analyses/m1'
        );
        expect(within(list).getByRole('link', { name: 'Untitled meta-analysis' })).toHaveAttribute(
            'href',
            '/projects/p2/meta-analyses/m2'
        );
        expect(screen.getByRole('button', { name: /amygdala and fear/i })).not.toContainElement(list);
    });

    it('lists three meta-analyses and links to the rest on the project', () => {
        const metaAnalyses = ['m1', 'm2', 'm3', 'm4', 'm5'].map((id) => ({ id, name: `Meta-analysis ${id}` }));
        vi.mocked(useProjectActiveStep).mockImplementation(
            (p) =>
                ({
                    activeStep: 3,
                    metaAnalyses: (p as INeurosynthProjectReturn).id === 'p2' ? metaAnalyses : [],
                    metaAnalysesWithResults: [],
                }) as unknown as ReturnType<typeof useProjectActiveStep>
        );

        render(<RecentProjects />);

        const links = within(screen.getByRole('list', { name: /amygdala and fear/i })).getAllByRole('link');
        expect(links.map((link) => link.textContent)).toEqual([
            'Meta-analysis m1',
            'Meta-analysis m2',
            'Meta-analysis m3',
            '+2 more',
        ]);
        expect(links[3]).toHaveAttribute('href', '/projects/p2/meta-analyses');
    });

    it('lists nothing under a project without meta-analyses', () => {
        render(<RecentProjects />);

        expect(screen.queryByRole('list', { name: /working memory review/i })).not.toBeInTheDocument();
        expect(screen.getAllByRole('list')).toHaveLength(1);
    });

    it('marks no step current before curation starts', () => {
        render(<RecentProjects />);

        const card = screen.getByRole('button', { name: /reward anticipation/i });
        expect(card).toHaveTextContent('Curation, not started');
        expect(card).not.toHaveTextContent(/current step|done/);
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

    it('offers a new project button in the header', () => {
        render(<RecentProjects />);

        const section = screen.getByRole('region', { name: /recent projects/i });
        expect(within(section).getByRole('button', { name: 'NEW PROJECT' })).toBeInTheDocument();
    });

    it('stays visible with a new project button when the user has no projects', () => {
        returnProjects([]);

        render(<RecentProjects />);

        const section = screen.getByRole('region', { name: /recent projects/i });
        expect(section).toHaveTextContent('No projects yet');
        expect(within(section).getByRole('button', { name: 'NEW PROJECT' })).toBeInTheDocument();
        expect(within(section).queryByRole('button', { name: /updated/i })).not.toBeInTheDocument();
    });

    it('hides the link to all projects when the user has no projects', () => {
        returnProjects([]);

        render(<RecentProjects />);

        expect(screen.queryByRole('button', { name: /view all projects/i })).not.toBeInTheDocument();
    });

    it('holds the space with a skeleton row while projects load', () => {
        returnProjects(undefined, true);

        render(<RecentProjects />);

        expect(screen.getByRole('region', { name: /recent projects/i })).toHaveAttribute('aria-busy', 'true');
        expect(screen.queryByRole('button', { name: /updated/i })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: /view all projects/i })).toBeInTheDocument();
    });

    it('keeps the section and offers a retry when projects fail to load', async () => {
        returnProjects(undefined, false, true);

        render(<RecentProjects />);

        const section = screen.getByRole('region', { name: /recent projects/i });
        expect(section).toHaveTextContent("Couldn't load your projects.");
        await userEvent.click(screen.getByRole('button', { name: /retry/i }));
        expect(refetch).toHaveBeenCalled();
        expect(screen.getByRole('button', { name: /view all projects/i })).toBeInTheDocument();
    });
});
