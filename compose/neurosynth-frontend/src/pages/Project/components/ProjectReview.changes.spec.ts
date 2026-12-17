import { IDecisionEdit, IStudyPlacement } from 'hooks/decisionEdits/decisionEdits.helpers';
import { recordsByKey } from 'hooks/decisionEdits/decisionEdits.records';
import { ISynthesizerDecision, ISynthesizerSelection } from 'hooks/projects/Project.types';
import { screeningChanges, selectionChanges, selectionKey, stageOutcome } from './ProjectReview.changes';

const at = (column: string, exclusion: string | null = null): IStudyPlacement => ({
    column_id: `col-${column}`,
    column,
    exclusion_tag_id: exclusion ? `tag-${exclusion}` : null,
    exclusion,
});

const decision = (pmid: string, d: 'include' | 'exclude', failed: string[] = []): ISynthesizerDecision => ({
    pmid,
    decision: d,
    failed,
    unclear: [],
    quotes: [],
});

const record = (pmid: string, before: IStudyPlacement, after: IStudyPlacement): IDecisionEdit => ({
    id: 1,
    project_id: 'p1',
    user_id: 'me',
    kind: 'study',
    item: { stub_id: `s-${pmid}`, pmid },
    before: before as unknown as Record<string, unknown>,
    after: after as unknown as Record<string, unknown>,
    created_at: '2026-12-15T00:00:00Z',
});

describe('the Review tab’s changes', () => {
    it('reads a stage’s outcome from where the record sits on the board', () => {
        expect(stageOutcome(at('Screening', 'E1'), 'abstract')).toBe('exclude');
        expect(stageOutcome(at('Eligibility'), 'abstract')).toBe('include');
        expect(stageOutcome(at('Eligibility'), 'fulltext')).toBe('pending');
        expect(stageOutcome(at('Eligibility', 'F2'), 'fulltext')).toBe('exclude');
        expect(stageOutcome(at('Screening', 'E1'), 'fulltext')).toBe('exclude');
        expect(stageOutcome(at('Included'), 'fulltext')).toBe('include');
        expect(stageOutcome(at('Identification'), 'abstract')).toBe('pending');
        expect(stageOutcome(at('A column of mine'), 'abstract')).toBeNull();
        // Where a tool's board leaves a study it included without coordinates, or one it had no text for.
        const noCoordinates = { column: 'Eligibility', exclusion_tag_id: 'synthesizer_no_coordinates' };
        expect(stageOutcome(noCoordinates, 'fulltext')).toBe('include');
        const noText = { column: 'Eligibility', exclusion_tag_id: 'neurosynth_reports_not_retrieved_exclusion' };
        expect(stageOutcome(noText, 'fulltext')).toBeNull();
        expect(stageOutcome(noText, 'abstract')).toBe('include');
    });

    it('marks a screening decision the board now holds differently, with who made it when known', () => {
        const byPmid = new Map([
            ['1', at('Included')],
            ['2', at('Screening', 'E1')],
            ['3', at('Included')],
            ['4', at('Screening')],
            ['5', at('Renamed')],
        ]);
        const edit = record('1', at('Screening', 'E1'), at('Included'));
        const changes = screeningChanges(
            [
                decision('1', 'exclude', ['E1']),
                decision('2', 'exclude', ['E1']),
                decision('3', 'include'),
                decision('4', 'include'),
                decision('5', 'include'),
            ],
            'abstract',
            byPmid,
            recordsByKey([edit])
        );

        expect([...changes.keys()]).toEqual(['1', '4']);
        expect(changes.get('4')?.record).toBeUndefined();
        expect(changes.get('1')).toEqual({ kind: 'study', from: 'Excluded · E1', to: 'Included', record: edit });
        expect(changes.get('4')?.to).toBe('Screening');
    });

    it('marks another exclusion at the same stage, which only a record shows', () => {
        const edit = record('2', at('Screening', 'E1'), at('Screening', 'E3'));
        const changes = screeningChanges(
            [decision('2', 'exclude', ['E1'])],
            'abstract',
            new Map([['2', at('Screening', 'E3')]]),
            recordsByKey([edit])
        );
        expect(changes.get('2')?.record).toBe(edit);
    });

    it('marks a selection the annotation holds differently, finding a cloned analysis by name', () => {
        const selections: ISynthesizerSelection[] = [
            { pmid: '1', analysis: 'A > B', analysis_id: 'a1', target: 'pain', selected: true, failed: [], quotes: [] },
            {
                pmid: '1',
                analysis: 'B > A',
                analysis_id: 'a2',
                target: 'pain',
                selected: false,
                failed: [],
                quotes: [],
            },
            {
                pmid: '2',
                analysis: 'C > D',
                analysis_id: 'gone',
                target: 'pain',
                selected: true,
                failed: [],
                quotes: [],
            },
        ];
        const notes = [
            { analysis: 'a1', analysis_name: 'A > B', study: 'st1', study_name: 'Study one', note: { pain: false } },
            { analysis: 'a2', analysis_name: 'B > A', study: 'st1', study_name: 'Study one', note: { pain: false } },
            { analysis: 'c9', analysis_name: 'C > D', study: 'clone', study_name: 'Study two', note: { pain: false } },
        ];

        const changes = selectionChanges(selections, notes, { '1': 'Study one', '2': 'Study two' }, new Map());

        expect([...changes.keys()]).toEqual([selectionKey(selections[0]), selectionKey(selections[2])]);
        expect(changes.get(selectionKey(selections[2]))).toEqual({
            kind: 'analysis',
            from: 'Used',
            to: 'not used',
            record: undefined,
        });
    });
});
