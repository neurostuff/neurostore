import { IDecisionEdit } from './decisionEdits.helpers';
import { analysisEditKey, describeDecision, standingEdits, studyEditKey } from './decisionEdits.standing';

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
    kind: 'study',
    item: { stub_id: `stub-${pmid}`, pmid },
    before: before as Record<string, unknown>,
    after: after as Record<string, unknown>,
    decided_by: 'synthesizer',
    created_at,
});

const analysisEdit = (analysis_id: string, from: boolean, to: boolean, created_at: string): IDecisionEdit => ({
    id: nextId++,
    project_id: 'p1',
    user_id: null,
    kind: 'analysis',
    item: { analysis_id, study_id: 'st1', column: 'pain' },
    before: { included: from },
    after: { included: to },
    decided_by: 'synthesizer',
    created_at,
});

describe('standing decision edits', () => {
    it('keeps the tool’s decision and the last value for an item edited twice', () => {
        const standing = standingEdits([
            studyEdit('111', placement('Screening', 'E1'), placement('Eligibility'), '2026-12-01T00:00:00Z'),
            studyEdit('111', placement('Eligibility'), placement('Included'), '2026-12-02T00:00:00Z'),
        ]);

        expect([...standing.keys()]).toEqual([studyEditKey('111')]);
        expect(standing.get(studyEditKey('111'))).toEqual(
            expect.objectContaining({
                from: placement('Screening', 'E1'),
                to: placement('Included'),
                at: '2026-12-02T00:00:00Z',
                userId: 'me',
            })
        );
    });

    it('drops an item changed back to the tool’s decision', () => {
        const standing = standingEdits([
            analysisEdit('a1', true, false, '2026-12-01T00:00:00Z'),
            analysisEdit('a1', false, true, '2026-12-02T00:00:00Z'),
            analysisEdit('a2', false, true, '2026-12-02T00:00:00Z'),
            studyEdit('111', placement('Screening', 'E1'), placement('Included'), '2026-12-01T00:00:00Z'),
            studyEdit('111', placement('Included'), placement('Screening', 'E1'), '2026-12-03T00:00:00Z'),
        ]);

        expect([...standing.keys()]).toEqual([analysisEditKey('a2', 'pain')]);
    });

    it('counts a different exclusion in the same column as a change', () => {
        const standing = standingEdits([
            studyEdit('111', placement('Screening', 'E1'), placement('Screening', 'E2'), '2026-12-01T00:00:00Z'),
        ]);
        expect(standing.size).toBe(1);
    });

    it('describes decisions in a few words', () => {
        expect(describeDecision('study', placement('Screening', 'Not fMRI'))).toBe('Screening, excluded: Not fMRI');
        expect(describeDecision('study', placement('Included'))).toBe('Included');
        expect(describeDecision('analysis', { included: true })).toBe('included');
        expect(describeDecision('analysis', { included: false })).toBe('not included');
        expect(describeDecision('analysis', null)).toBe('none');
    });

    it('has nothing standing for no edits', () => {
        expect(standingEdits(undefined).size).toBe(0);
    });
});
