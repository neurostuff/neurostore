import { ICurationColumn, ICurationStubStudy } from 'pages/Curation/Curation.types';
import annotationQueries from 'hooks/annotations/annotationQueries';
import {
    analysisEdits,
    cloneEdits,
    exclusionLabels,
    notesSaved,
    placements,
    studyEdits,
} from './decisionEdits.helpers';

const stub = (id: string, pmid: string, exclusionTag: string | null = null) =>
    ({ id, pmid, exclusionTag }) as unknown as ICurationStubStudy;

const board = (columns: Record<string, ICurationStubStudy[]>): ICurationColumn[] =>
    Object.entries(columns).map(([name, stubStudies]) => ({ id: `col-${name}`, name, stubStudies }));

describe('decision edit helpers', () => {
    const labels = exclusionLabels(
        {
            screening: {
                exclusionTags: [{ id: 'ex-abstract', label: 'Not fMRI', isExclusionTag: true, isAssignable: true }],
            },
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
                item: { analysis_id: 'a1', study_id: 'st1', column: 'included', analysis_name: null, pmid: null },
                before: { included: true },
                after: { included: false },
                decided_by: 'synthesizer',
            },
        ]);
    });

    it('names the analysis and its study’s PMID, which survive a study clone', () => {
        const before = [{ analysis: 'a1', analysis_name: 'Reappraise > Look', study: 'st1', note: { pain: true } }];
        const after = [{ analysis: 'a1', note: { pain: false } }];

        const [edit] = analysisEdits(before, after, null, (id) => (id === 'st1' ? '12345' : undefined));
        expect(edit.item).toEqual({
            analysis_id: 'a1',
            study_id: 'st1',
            column: 'pain',
            analysis_name: 'Reappraise > Look',
            pmid: '12345',
        });
    });

    describe('a cloned study’s analyses', () => {
        const before = [
            {
                analysis: 'a1',
                analysis_name: 'A > B',
                study: 'old',
                study_name: 'Smith',
                study_year: 2020,
                note: { pain: true },
            },
            {
                analysis: 'a2',
                analysis_name: 'B > A',
                study: 'old',
                study_name: 'Smith',
                study_year: 2020,
                note: { pain: false },
            },
            {
                analysis: 'x1',
                analysis_name: 'A > B',
                study: 'other',
                study_name: 'Jones',
                study_year: 2019,
                note: { pain: true },
            },
        ];
        const fresh = [
            {
                analysis: 'c1',
                analysis_name: 'A > B',
                study: 'clone',
                study_name: 'Smith',
                study_year: 2020,
                note: { pain: false },
            },
            {
                analysis: 'c2',
                analysis_name: 'B > A',
                study: 'clone',
                study_name: 'Smith',
                study_year: 2020,
                note: { pain: false },
            },
            {
                analysis: 'x1',
                analysis_name: 'A > B',
                study: 'other',
                study_name: 'Jones',
                study_year: 2019,
                note: { pain: true },
            },
        ];

        it('are matched to the analyses they replaced, by name, in the study that left', () => {
            const saved = [
                { analysis: 'c1', study: 'clone', note: { pain: false } },
                { analysis: 'c2', study: 'clone', note: { pain: false } },
            ];
            const pmidOf = (id: string | undefined | null) => (id === 'old' ? '111' : undefined);

            expect(cloneEdits(before, fresh, saved, 'synthesizer', pmidOf)).toEqual([
                {
                    kind: 'analysis',
                    item: {
                        analysis_id: 'c1',
                        study_id: 'clone',
                        column: 'pain',
                        analysis_name: 'A > B',
                        pmid: '111',
                        previous_analysis_id: 'a1',
                    },
                    before: { included: true },
                    after: { included: false },
                    decided_by: 'synthesizer',
                },
            ]);
        });

        it('are skipped when the match is ambiguous or missing', () => {
            const twice = [...before, { ...before[0], analysis: 'a9', study: 'old2' }];
            expect(cloneEdits(twice, fresh, [{ analysis: 'c1', note: { pain: false } }], null)).toEqual([]);
            expect(cloneEdits(before, fresh, [{ analysis: 'nope', note: { pain: false } }], null)).toEqual([]);
        });
    });

    it('reads the notes from either kind of annotation save, by its mutation key', () => {
        const update = annotationQueries.mutations.update();
        const updateNotes = annotationQueries.mutations.updateNotes();
        const notes = [{ analysis: 'a1', note: { included: true } }];
        expect(notesSaved(update, { argAnnotationId: 'ann', annotation: { notes } }, 'ann')).toEqual(notes);
        expect(notesSaved(update, { argAnnotationId: 'other', annotation: { notes } }, 'ann')).toBeUndefined();

        expect(notesSaved(updateNotes, [{ id: 'ann_a1', note: { included: false } }], 'ann')).toEqual([
            { analysis: 'a1', note: { included: false } },
        ]);
        expect(notesSaved(updateNotes, [{ id: 'other_a1', note: {} }], 'ann')).toBeUndefined();
        expect(notesSaved(undefined, [{ id: 'ann_a1', note: {} }], 'ann')).toBeUndefined();
        expect(notesSaved(['studies', 'update'], { name: 'a study' }, 'ann')).toBeUndefined();
    });
});
