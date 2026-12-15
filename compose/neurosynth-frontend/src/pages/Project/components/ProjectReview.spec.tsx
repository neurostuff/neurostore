import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ISynthesizerReview } from 'hooks/projects/Project.types';
import { useProjectOrigin, useProjectSynthesizerReview } from 'stores/projects/ProjectStore';
import { Mock } from 'vitest';
import ProjectReview from './ProjectReview';

vi.mock('stores/projects/ProjectStore');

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

describe('ProjectReview', () => {
    beforeEach(() => {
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
});
