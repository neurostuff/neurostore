import { IDecisionEdit } from './decisionEdits.helpers';
import {
    analysisEditKey,
    analysisNameKey,
    describeDecision,
    recordFor,
    recordsByKey,
    studyEditKey,
} from './decisionEdits.records';

let nextId = 1;
const placement = (column: string, exclusion: string | null = null) => ({
    column_id: `col-${column}`,
    column,
    exclusion_tag_id: exclusion ? `tag-${exclusion}` : null,
    exclusion,
});

const studyEdit = (pmid: string, before: object, after: object, created_at: string): IDecisionEdit => ({
    id: nextId++,
    project_id: 'p1',
    user_id: 'me',
    channel: 'browser',
    kind: 'study',
    item: { stub_id: `stub-${pmid}`, pmid },
    before: before as Record<string, unknown>,
    after: after as Record<string, unknown>,
    decided_by: 'synthesizer',
    created_at,
});

const analysisEdit = (item: Record<string, unknown>, to: boolean, created_at: string): IDecisionEdit => ({
    id: nextId++,
    project_id: 'p1',
    user_id: null,
    username: 'someone',
    kind: 'analysis',
    item: { column: 'pain', ...item },
    before: { included: !to },
    after: { included: to },
    decided_by: 'synthesizer',
    created_at,
});

describe('decision-edit records', () => {
    it('finds the record behind the value Compose holds, the newest one with that value', () => {
        const first = studyEdit('111', placement('Screening', 'E1'), placement('Included'), '2026-12-01T00:00:00Z');
        const back = studyEdit('111', placement('Included'), placement('Screening', 'E1'), '2026-12-02T00:00:00Z');
        const again = studyEdit('111', placement('Screening', 'E1'), placement('Included'), '2026-12-03T00:00:00Z');
        const byKey = recordsByKey([first, back, again]);

        expect(recordFor(byKey, [studyEditKey('111')], 'study', placement('Included'))).toBe(again);
        expect(recordFor(byKey, [studyEditKey('111')], 'study', placement('Screening', 'E1'))).toBe(back);
    });

    it('has no record for a value nobody recorded (a script, or a push that overwrote it)', () => {
        const byKey = recordsByKey([
            studyEdit('111', placement('Screening', 'E1'), placement('Included'), '2026-12-01T00:00:00Z'),
        ]);
        expect(recordFor(byKey, [studyEditKey('111')], 'study', placement('Eligibility'))).toBeUndefined();
        expect(recordFor(byKey, [studyEditKey('999')], 'study', placement('Included'))).toBeUndefined();
    });

    it('counts a different exclusion in the same column as a different value', () => {
        const byKey = recordsByKey([
            studyEdit('111', placement('Screening', 'E1'), placement('Screening', 'E2'), '2026-12-01T00:00:00Z'),
        ]);
        expect(recordFor(byKey, [studyEditKey('111')], 'study', placement('Screening', 'E1'))).toBeUndefined();
        expect(recordFor(byKey, [studyEditKey('111')], 'study', placement('Screening', 'E2'))).toBeDefined();
    });

    it('finds an analysis by its id, the id it had before a clone, or its PMID and name', () => {
        const edit = analysisEdit(
            { analysis_id: 'c1', previous_analysis_id: 'a1', pmid: '111', analysis_name: 'A > B' },
            false,
            '2026-12-01T00:00:00Z'
        );
        const byKey = recordsByKey([edit]);

        for (const key of [
            analysisEditKey('c1', 'pain'),
            analysisEditKey('a1', 'pain'),
            analysisNameKey('111', 'A > B', 'pain'),
        ]) {
            expect(recordFor(byKey, [key], 'analysis', { included: false })).toBe(edit);
        }
        expect(recordFor(byKey, [analysisEditKey('a1', 'other')], 'analysis', { included: false })).toBeUndefined();
    });

    it('describes decisions in a few words', () => {
        expect(describeDecision('study', placement('Screening', 'Not fMRI'))).toBe('Screening, excluded: Not fMRI');
        expect(describeDecision('study', placement('Included'))).toBe('Included');
        expect(describeDecision('analysis', { included: true })).toBe('included');
        expect(describeDecision('analysis', { included: false })).toBe('not included');
        expect(describeDecision('analysis', null)).toBe('none');
    });
});
