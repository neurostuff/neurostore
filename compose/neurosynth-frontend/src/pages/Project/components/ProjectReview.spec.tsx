import { useAuth0 } from '@auth0/auth0-react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
    useGetAnnotationById,
    useGetMetaAnalysesByIds,
    useGetStudysetNonNestedById,
    useUpdateAnnotationByAnnotationAndAnalysisIds,
} from 'hooks';
import { recordDecisionEdits } from 'hooks/decisionEdits/decisionEdits.api';
import { IDecisionEdit } from 'hooks/decisionEdits/decisionEdits.helpers';
import { recordsByKey, useDecisionEditRecords } from 'hooks/decisionEdits/decisionEdits.records';
import { ISynthesizerReview } from 'hooks/projects/Project.types';
import { MemoryRouter } from 'react-router-dom';
import {
    useProjectCurationColumns,
    useProjectCurationExclusionTags,
    useProjectCurationIsPrisma,
    useProjectCurationPrismaConfig,
    useProjectMetaAnalyses,
    useProjectOrigin,
    useProjectSynthesizerReview,
    useProjectUser,
    useUpdateCurationColumns,
} from 'stores/projects/ProjectStore';
import { Mock } from 'vitest';
import ProjectReview from './ProjectReview';

vi.mock('stores/projects/ProjectStore');
vi.mock('hooks');
vi.mock('@auth0/auth0-react');
vi.mock('notistack', () => ({ useSnackbar: () => ({ enqueueSnackbar: vi.fn() }) }));
vi.mock('hooks/decisionEdits/decisionEdits.api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('hooks/decisionEdits/decisionEdits.api')>()),
    recordDecisionEdits: vi.fn(),
}));
vi.mock('hooks/decisionEdits/decisionEdits.records', async (importOriginal) => ({
    ...(await importOriginal<typeof import('hooks/decisionEdits/decisionEdits.records')>()),
    useDecisionEditRecords: vi.fn(),
}));

const renderReview = () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
        <QueryClientProvider client={queryClient}>
            <MemoryRouter>
                <ProjectReview />
            </MemoryRouter>
        </QueryClientProvider>
    );
};

const review: ISynthesizerReview = {
    schema: 1,
    objective: 'Gray matter differences in PTSD.',
    search: { source: 'neurostore', query: 'PTSD AND VBM' },
    criteria: {
        abstract: { I1: 'People with PTSD', E1: 'Animal study' },
        fulltext: { I1: 'Whole-brain VBM' },
        selection_global: { GI1: 'A between-group contrast' },
        selection_targets: { ptsd_lt_controls: { I1: 'PTSD < controls' } },
    },
    targets: [{ name: 'ptsd_lt_controls', description: 'Less gray matter in PTSD' }],
    funnel: { records: 3, excluded_abstract: 1, excluded_fulltext: 0, included: 2 },
    stages: {
        abstract: {
            exclusions: [{ criterion: 'E1', excluded: 1, only_reason: 1 }],
            decisions: [
                {
                    pmid: '1',
                    title: 'Study one',
                    year: 2010,
                    decision: 'include',
                    failed: [],
                    unclear: ['I1'],
                    reason: 'Fits.',
                    quotes: [],
                },
                {
                    pmid: '2',
                    title: 'Rats under stress',
                    year: 2011,
                    decision: 'exclude',
                    failed: ['E1'],
                    unclear: [],
                    reason: 'An animal study.',
                    quotes: [{ criterion: 'E1', quote: 'Twenty rats were scanned' }],
                },
            ],
        },
        fulltext: { exclusions: [], decisions: [] },
    },
    studies: { '1': 'Study one' },
    selections: [
        {
            pmid: '1',
            analysis: 'PTSD < controls',
            target: 'ptsd_lt_controls',
            selected: true,
            failed: [],
            reason: 'The named direction.',
            quotes: [],
        },
        {
            pmid: '1',
            analysis: 'PTSD > controls',
            target: 'ptsd_lt_controls',
            selected: false,
            failed: ['I1'],
            reason: 'The opposite direction.',
            quotes: [],
        },
    ],
};

const prismaBoard = (study2Column: 'Screening' | 'Included') => [
    { id: 'col-id', name: 'Identification', stubStudies: [] as object[] },
    {
        id: 'col-screening',
        name: 'Screening',
        stubStudies:
            study2Column === 'Screening'
                ? [{ id: 'stub-2', pmid: '2', title: 'Rats under stress', exclusionTag: 'e1', tags: [] }]
                : ([] as object[]),
    },
    { id: 'col-elig', name: 'Eligibility', stubStudies: [] as object[] },
    {
        id: 'col-included',
        name: 'Included',
        stubStudies: [
            { id: 'stub-1', pmid: '1', title: 'Study one', exclusionTag: null, tags: [] },
            ...(study2Column === 'Included'
                ? [{ id: 'stub-2', pmid: '2', title: 'Rats under stress', exclusionTag: null, tags: [] }]
                : []),
        ],
    },
];

const movedIn: IDecisionEdit = {
    id: 7,
    project_id: 'project-id',
    user_id: 'user-id',
    username: 'owner',
    channel: 'browser',
    kind: 'study',
    item: { stub_id: 'stub-2', pmid: '2' },
    before: { column_id: 'col-screening', column: 'Screening', exclusion_tag_id: 'e1', exclusion: 'Animal study' },
    after: { column_id: 'col-included', column: 'Included', exclusion_tag_id: null, exclusion: null },
    note: 'Human cohort in experiment 2',
    created_at: '2026-12-15T12:00:00Z',
};

describe('ProjectReview', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (useAuth0 as Mock).mockReturnValue({ user: { sub: 'user-id' }, isAuthenticated: true });
        (useProjectUser as Mock).mockReturnValue('user-id');
        (useProjectCurationColumns as Mock).mockReturnValue(undefined);
        (useProjectCurationIsPrisma as Mock).mockReturnValue(false);
        (useProjectCurationPrismaConfig as Mock).mockReturnValue({
            isPrisma: true,
            identification: { exclusionTags: [] },
            screening: {
                exclusionTags: [{ id: 'e1', label: 'Animal study', isExclusionTag: true, isAssignable: true }],
            },
            eligibility: { exclusionTags: [] },
        });
        (useProjectCurationExclusionTags as Mock).mockReturnValue([
            { id: 'excl', label: 'Out of scope', isExclusionTag: true, isAssignable: true },
        ]);
        (useProjectMetaAnalyses as Mock).mockReturnValue(['ma-1']);
        (useGetMetaAnalysesByIds as Mock).mockReturnValue({
            data: [
                { id: 'ma-1', name: 'ptsd_lt_controls', description: 'Less gray matter in PTSD', results: ['res-1'] },
            ],
        });
        (useGetStudysetNonNestedById as Mock).mockReturnValue({ data: undefined });
        (useGetAnnotationById as Mock).mockReturnValue({ data: { notes: [] } });
        (useUpdateAnnotationByAnnotationAndAnalysisIds as Mock).mockReturnValue({ mutate: vi.fn() });
        (useUpdateCurationColumns as Mock).mockReturnValue(vi.fn());
        (useDecisionEditRecords as Mock).mockReturnValue({ byKey: new Map() });
        (useProjectSynthesizerReview as Mock).mockReturnValue(review);
        (useProjectOrigin as Mock).mockReturnValue({
            source: 'synthesizer',
            judges: { model: 'claude-sonnet-5-5' },
            protocol: { version: 2, amendments: 1 },
        });
    });

    it('leads with compact meta-analysis cards and study selection funnel while keeping disclosures collapsed', async () => {
        renderReview();
        expect(screen.getByText('ptsd_lt_controls')).toBeInTheDocument();
        expect(screen.getByText('Results ready')).toBeInTheDocument();
        expect(screen.getByTestId('funnel-row-abstract')).toHaveTextContent('1 excluded at abstract screening');

        // Disclosures start collapsed so the overview stays minimal
        expect(screen.getByTestId('included-studies-disclosure')).toBeInTheDocument();
        expect(screen.getByTestId('decisions-disclosure')).toBeInTheDocument();

        // Expanding Method & protocol shows provenance and query
        await userEvent.click(screen.getByText('Method & protocol'));
        const method = within(screen.getByTestId('method-disclosure'));
        expect(method.getByText('claude-sonnet-5-5')).toBeVisible();
        expect(method.getByText('Protocol v2, 1 amendment')).toBeVisible();
        expect(method.getByText('PTSD AND VBM')).toBeVisible();
    });

    it('surfaces Needs a look and leads overridden decisions with the current state and collapsed agent rationale', async () => {
        (useProjectCurationIsPrisma as Mock).mockReturnValue(true);
        (useProjectCurationColumns as Mock).mockReturnValue(prismaBoard('Included'));
        (useDecisionEditRecords as Mock).mockReturnValue({ byKey: recordsByKey([movedIn]) });
        renderReview();

        // Funnel reconciliation note reflects live override counts
        expect(screen.getByTestId('funnel-override-note')).toHaveTextContent(
            'Synthesizer included 2. After 1 override, 2 are included.'
        );

        // Expand Screening & selection decisions
        await userEvent.click(screen.getByText('Screening & selection decisions'));
        const decisions = within(screen.getByTestId('decisions-disclosure'));

        // Needs a look filter surfaces unclear criteria
        expect(decisions.getByRole('button', { name: 'Needs a look (1)' })).toBeInTheDocument();

        // Overridden filter uses the new "Overridden (1)" label and leads with current decision
        await userEvent.click(decisions.getByRole('button', { name: 'Overridden (1)' }));
        expect(decisions.getByText(/Rats under stress/)).toBeInTheDocument();
        expect(decisions.queryByText(/Study one/)).not.toBeInTheDocument();
        expect(decisions.getByText('Synthesizer: Excluded · E1')).toBeInTheDocument();
        expect(decisions.getByTestId('changed-in-compose')).toHaveTextContent(/^Overridden by you · Dec 15$/);

        // Expanding the overridden row shows user's reason first, with agent's rationale collapsed beneath
        await userEvent.click(decisions.getByText(/Rats under stress/));
        expect(decisions.getByText('Human cohort in experiment 2')).toBeVisible();
        expect(decisions.getByText(/Synthesizer's rationale/)).toBeVisible();
    });

    it('warns when board overrides have not reached the studyset yet', () => {
        (useProjectCurationIsPrisma as Mock).mockReturnValue(true);
        (useProjectCurationColumns as Mock).mockReturnValue(prismaBoard('Screening'));
        (useGetStudysetNonNestedById as Mock).mockReturnValue({
            data: {
                id: 'studyset-id',
                studyset_studies: [
                    { id: 'st-1', curation_stub_uuid: 'stub-1' },
                    { id: 'st-2', curation_stub_uuid: 'stub-2' }, // stub-2 is excluded on board!
                ],
            },
        });
        renderReview();

        expect(screen.getByTestId('studyset-sync-warning')).toHaveTextContent(
            '1 excluded study is still in the studyset.'
        );
        expect(screen.getByRole('button', { name: 'Update studyset' })).toBeInTheDocument();
    });

    it('supports inline Agree and Override actions on study rows', async () => {
        const updateColumns = vi.fn();
        (useUpdateCurationColumns as Mock).mockReturnValue(updateColumns);
        (useProjectCurationIsPrisma as Mock).mockReturnValue(true);
        (useProjectCurationColumns as Mock).mockReturnValue(prismaBoard('Screening'));
        renderReview();

        await userEvent.click(screen.getByText('Screening & selection decisions'));

        // Agree records a positive signal
        const agreeButtons = screen.getAllByRole('button', { name: 'Agree' });
        await userEvent.click(agreeButtons[0]);
        expect(recordDecisionEdits).toHaveBeenCalledTimes(1);

        // Override opens dialog and updates columns in one step
        const overrideButtons = screen.getAllByRole('button', { name: 'Override…' });
        await userEvent.click(overrideButtons[0]);
        await userEvent.click(screen.getByRole('button', { name: 'Save override' }));
        expect(updateColumns).toHaveBeenCalledTimes(1);
    });

    it('treats Analysis selection overrides with Used / Not used and Agent: Used marks', async () => {
        (useGetAnnotationById as Mock).mockReturnValue({
            data: {
                notes: [
                    {
                        analysis: 'a1',
                        analysis_name: 'PTSD < controls',
                        study: 'st1',
                        study_name: 'Study one',
                        note: { ptsd_lt_controls: false },
                    },
                ],
            },
        });
        renderReview();

        await userEvent.click(screen.getByText('Screening & selection decisions'));
        const decisions = within(screen.getByTestId('decisions-disclosure'));
        await userEvent.click(decisions.getByRole('tab', { name: /Analysis selection/ }));

        await userEvent.click(decisions.getByRole('button', { name: 'Overridden (1)' }));
        await userEvent.click(decisions.getByText('Study one'));

        expect(decisions.getByText('Not used')).toBeVisible();
        expect(decisions.getByText('Synthesizer: Used')).toBeVisible();
        expect(decisions.getByTestId('changed-in-compose')).toHaveTextContent('Overridden');
    });

    it('renders a manual single-stage (Simple) project without synthesizerReview', async () => {
        (useProjectSynthesizerReview as Mock).mockReturnValue(undefined);
        (useProjectOrigin as Mock).mockReturnValue(undefined);
        (useProjectMetaAnalyses as Mock).mockReturnValue([]);
        (useGetMetaAnalysesByIds as Mock).mockReturnValue({ data: [] });
        (useProjectCurationIsPrisma as Mock).mockReturnValue(false);
        (useProjectCurationColumns as Mock).mockReturnValue([
            {
                id: 'col-unrev',
                name: 'Unreviewed',
                stubStudies: [
                    { id: 's1', pmid: '101', title: 'Manual excluded paper', exclusionTag: 'excl', tags: [] },
                ],
            },
            {
                id: 'col-inc',
                name: 'Included',
                stubStudies: [{ id: 's2', pmid: '102', title: 'Manual included paper', exclusionTag: null, tags: [] }],
            },
        ]);

        renderReview();

        expect(screen.getByText('Single-stage workflow')).toBeInTheDocument();
        expect(within(screen.getByTestId('funnel-row-records')).getByText('Out of scope')).toBeInTheDocument();
        expect(within(screen.getByTestId('funnel-row-included')).getByText('1')).toBeInTheDocument();

        await userEvent.click(screen.getByText('Screening decisions'));
        expect(screen.getByText(/Manual excluded paper/)).toBeVisible();
        expect(screen.getByText('Excluded · Out of scope')).toBeVisible();
    });
});
