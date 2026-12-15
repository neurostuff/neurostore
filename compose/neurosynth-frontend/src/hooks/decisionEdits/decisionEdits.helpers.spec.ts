import { ICurationColumn, ICurationStubStudy } from 'pages/Curation/Curation.types';
import { analysisEdits, exclusionLabels, notesSaved, placements, studyEdits } from './decisionEdits.helpers';

const stub = (id: string, pmid: string, exclusionTag: string | null = null) =>
    ({ id, pmid, exclusionTag }) as unknown as ICurationStubStudy;

const board = (columns: Record<string, ICurationStubStudy[]>): ICurationColumn[] =>
    Object.entries(columns).map(([name, stubStudies]) => ({ id: `col-${name}`, name, stubStudies }));

describe('decision edit helpers', () => {
    const labels = exclusionLabels(
        {
            screening: { exclusionTags: [{ id: 'ex-abstract', label: 'Not fMRI', isExclusionTag: true, isAssignable: true }] },
        } as never,
        [{ id: 'ex-plain', label: 'Duplicate', isExclusionTag: true, isAssignable: true }]
    );

    it('labels exclusions from PRISMA phases and the plain list', () => {
        expect(labels.get('ex-abstract')).toBe('Not fMRI');
        expect(labels.get('ex-plain')).toBe('Duplicate');
    });

    it('records a record that moved column, with where it was and where it went', () => {
        const before = placements(board({ screening: [stub('s1', '111'), stub('s2', '222')], included: [] }), labels);
        const after = placements(board({ screening: [stub('s2', '222')], included: [stub('s1', '111')] }), labels);

        expect(studyEdits(before, after, 'synthesizer')).toEqual([
            {
                kind: 'study',
                item: { stub_id: 's1', pmid: '111' },
                before: { column_id: 'col-screening', column: 'screening', exclusion_tag_id: null, exclusion: null },
                after: { column_id: 'col-included', column: 'included', exclusion_tag_id: null, exclusion: null },
                decided_by: 'synthesizer',
            },
        ]);
    });

    it('records an exclusion given or taken away in the same column', () => {
        const before = placements(board({ screening: [stub('s1', '111', 'ex-abstract'), stub('s2', '222')] }), labels);
        const after = placements(board({ screening: [stub('s1', '111'), stub('s2', '222', 'ex-plain')] }), labels);

        const edits = studyEdits(before, after, null);
        expect(edits.map((e) => [e.item.stub_id, e.before?.exclusion, e.after.exclusion])).toEqual([
            ['s1', 'Not fMRI', null],
            ['s2', null, 'Duplicate'],
        ]);
    });

    it('does not count a record imported or deleted, or one that stayed put', () => {
        const before = placements(board({ screening: [stub('s1', '111'), stub('gone', '333')] }), labels);
        const after = placements(board({ screening: [stub('s1', '111'), stub('new', '444')] }), labels);

        expect(studyEdits(before, after, null)).toEqual([]);
    });

    it('records an analysis put in or taken out of a column, and nothing else', () => {
        const before = [
            { analysis: 'a1', study: 'st1', note: { included: true, pain: false, label: 'x' } },
            { analysis: 'a2', study: 'st1', note: { included: false } },
        ];
        const after = [
            { analysis: 'a1', note: { included: false, pain: false, label: 'y', added: true } },
            { analysis: 'a2', note: { included: false } },
            { analysis: 'a3', note: { included: true } },
        ];

        expect(analysisEdits(before, after, 'synthesizer')).toEqual([
            {
                kind: 'analysis',
                item: { analysis_id: 'a1', study_id: 'st1', column: 'included' },
                before: { included: true },
                after: { included: false },
                decided_by: 'synthesizer',
            },
        ]);
    });

    it('reads the notes from either kind of annotation save', () => {
        const notes = [{ analysis: 'a1', note: { included: true } }];
        expect(notesSaved({ argAnnotationId: 'ann', annotation: { notes } }, 'ann')).toBe(notes);
        expect(notesSaved({ argAnnotationId: 'other', annotation: { notes } }, 'ann')).toBeUndefined();

        expect(notesSaved([{ id: 'ann_a1', note: { included: false } }], 'ann')).toEqual([
            { analysis: 'a1', note: { included: false } },
        ]);
        expect(notesSaved([{ id: 'other_a1', note: {} }], 'ann')).toBeUndefined();
        expect(notesSaved({ name: 'a study' }, 'ann')).toBeUndefined();
        expect(notesSaved(undefined, 'ann')).toBeUndefined();
    });
});
