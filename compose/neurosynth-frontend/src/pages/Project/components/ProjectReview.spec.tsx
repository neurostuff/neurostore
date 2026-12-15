import { useAuth0 } from '@auth0/auth0-react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useGetAnnotationById } from 'hooks';
import { IDecisionEdit } from 'hooks/decisionEdits/decisionEdits.helpers';
import { recordsByKey, useDecisionEditRecords } from 'hooks/decisionEdits/decisionEdits.records';
import { ISynthesizerReview } from 'hooks/projects/Project.types';
import {
    useProjectCurationColumns,
    useProjectOrigin,
    useProjectSynthesizerReview,
    useProjectUser,
} from 'stores/projects/ProjectStore';
import { Mock } from 'vitest';
import ProjectReview from './ProjectReview';

vi.mock('stores/projects/ProjectStore');
vi.mock('hooks');
vi.mock('@auth0/auth0-react');
vi.mock('hooks/decisionEdits/decisionEdits.records', async (importOriginal) => ({
    ...(await importOriginal<typeof import('hooks/decisionEdits/decisionEdits.records')>()),
    useDecisionEditRecords: vi.fn(),
}));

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
                    unclear: [],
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

const board = (excludedStudyIn: string) => [
    { id: 'col-screening', name: 'Screening', stubStudies: [] as object[] },
    { id: 'col-included', name: 'Included', stubStudies: [{ id: 'stub-1', pmid: '1', exclusionTag: null }] },
].map((column) =>
    column.name === excludedStudyIn
        ? { ...column, stubStudies: [...column.stubStudies, { id: 'stub-2', pmid: '2', exclusionTag: null }] }
        : column
);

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
    created_at: '2026-12-15T12:00:00Z',
};

describe('ProjectReview', () => {
    beforeEach(() => {
        (useAuth0 as Mock).mockReturnValue({ user: { sub: 'user-id' }, isAuthenticated: true });
        (useProjectUser as Mock).mockReturnValue('user-id');
        (useProjectCurationColumns as Mock).mockReturnValue(undefined);
        (useGetAnnotationById as Mock).mockReturnValue({ data: { notes: [] } });
        (useDecisionEditRecords as Mock).mockReturnValue({ byKey: new Map() });
        (useProjectSynthesizerReview as Mock).mockReturnValue(review);
        (useProjectOrigin as Mock).mockReturnValue({
            source: 'synthesizer',
            judges: { model: 'claude-sonnet-5-5' },
            protocol: { version: 2, amendments: 1 },
        });
    });

    it('says how the review was made and where records were left out', () => {
        render(<ProjectReview />);
        expect(screen.getByText(/searching NeuroStore/)).toBeInTheDocument();
        expect(screen.getByText('claude-sonnet-5-5')).toBeInTheDocument();
        expect(screen.getByText(/Protocol v2 \(1 amendment\)/, { exact: false })).toBeInTheDocument();
        expect(screen.getByText('PTSD AND VBM')).toBeInTheDocument();
        const excluded = screen.getByText('Excluded at abstract screening').closest('tr') as HTMLElement;
        expect(within(excluded).getByText('1')).toBeInTheDocument();
        // A stage nothing was lost at is left out of the funnel.
        expect(screen.queryByText('Excluded at full-text screening')).not.toBeInTheDocument();
    });

    it("lists each abstract decision with the judge's reason and quotes, filterable", async () => {
        render(<ProjectReview />);
        await userEvent.click(screen.getByRole('button', { name: 'Excluded (1)' }));
        expect(screen.queryByText(/Study one/)).not.toBeInTheDocument();
        await userEvent.click(screen.getByText(/Rats under stress/));
        expect(screen.getByText('An animal study.')).toBeVisible();
        expect(screen.getByText(/Twenty rats were scanned/)).toBeVisible();
    });

    it('shows, per meta-analysis, which analyses were selected and why', async () => {
        render(<ProjectReview />);
        await userEvent.click(screen.getByRole('tab', { name: /Analysis selection/ }));
        expect(screen.getByText('PTSD < controls', { selector: 'td' })).toBeInTheDocument();
        expect(screen.getByText('1 of 2')).toBeInTheDocument();
        await userEvent.click(screen.getByText('Study one'));
        expect(screen.getByText('The opposite direction.')).toBeVisible();
    });

    it('says so when the project has no review', () => {
        (useProjectSynthesizerReview as Mock).mockReturnValue(undefined);
        render(<ProjectReview />);
        expect(screen.getByText('This project does not have a Synthesizer review.')).toBeInTheDocument();
    });

    it('marks a screening decision the owner changed in Compose, saying who and when, and filters to them', async () => {
        (useProjectCurationColumns as Mock).mockReturnValue(board('Included'));
        (useDecisionEditRecords as Mock).mockReturnValue({ byKey: recordsByKey([movedIn]) });
        render(<ProjectReview />);

        expect(useDecisionEditRecords).toHaveBeenCalledWith('project-id', true);
        expect(screen.getByTestId('review-changed-summary')).toHaveTextContent(
            "These are the agent's decisions. 1 has since been changed in Compose (1 abstract)"
        );
        expect(screen.getByTestId('changed-in-compose')).toHaveTextContent(
            /^Changed in Compose by you on .+: Excluded \(E1\) → Included$/
        );
        await userEvent.click(screen.getByRole('button', { name: 'Changed in Compose (1)' }));
        expect(screen.getByText(/Rats under stress/)).toBeInTheDocument();
        expect(screen.queryByText(/Study one/)).not.toBeInTheDocument();
    });

    it('leaves unmarked what the project still holds as the agent decided', () => {
        (useProjectCurationColumns as Mock).mockReturnValue(board('Screening'));
        render(<ProjectReview />);
        // Excluded with no tag here: waiting to be screened again, which differs from the agent's exclusion.
        expect(screen.getAllByTestId('changed-in-compose')).toHaveLength(1);
        expect(screen.getByTestId('changed-in-compose')).toHaveTextContent('Excluded (E1) → Screening');
    });

    it('marks a change without who or when to someone who cannot read the records', () => {
        (useAuth0 as Mock).mockReturnValue({ user: { sub: 'someone-else' }, isAuthenticated: true });
        (useProjectCurationColumns as Mock).mockReturnValue(board('Included'));
        render(<ProjectReview />);

        expect(useDecisionEditRecords).toHaveBeenCalledWith('project-id', false);
        expect(screen.getByTestId('changed-in-compose')).toHaveTextContent(/^Changed in Compose: Excluded \(E1\) → Included$/);
    });

    it('marks an analysis whose inclusion the annotation now holds differently', async () => {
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
        render(<ProjectReview />);
        await userEvent.click(screen.getByRole('tab', { name: /Analysis selection/ }));

        expect(screen.getByText('1 changed in Compose')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Changed in Compose (1)' }));
        await userEvent.click(screen.getByText('Study one'));
        expect(screen.getByTestId('changed-in-compose')).toHaveTextContent(
            'Changed in Compose (who and when not recorded): Selected → not selected'
        );
        expect(screen.queryByText('The opposite direction.')).not.toBeInTheDocument();
    });
});
