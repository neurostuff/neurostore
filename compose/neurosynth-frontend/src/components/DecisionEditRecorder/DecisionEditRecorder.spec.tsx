import { MutationKey, MutationObserver, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render } from '@testing-library/react';
import annotationQueries from 'hooks/annotations/annotationQueries';
import { flushAllDecisionEdits, recordDecisionEdits } from 'hooks/decisionEdits/decisionEdits.api';
import { ICurationColumn, ICurationStubStudy } from 'pages/Curation/Curation.types';
import {
    useProjectCurationColumns,
    useProjectExtractionAnnotationId,
    useProjectId,
    useProjectManaged,
} from 'stores/projects/ProjectStore';
import { Mock, vi } from 'vitest';
import DecisionEditRecorder from './DecisionEditRecorder';
import { useNoteNextDecisionEdit } from './DecisionEditRecorder.context';

vi.mock('stores/projects/ProjectStore');
vi.mock('hooks/decisionEdits/decisionEdits.api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('hooks/decisionEdits/decisionEdits.api')>()),
    recordDecisionEdits: vi.fn(),
    flushAllDecisionEdits: vi.fn(),
}));

const stub = (id: string, pmid: string) => ({ id, pmid, exclusionTag: null }) as unknown as ICurationStubStudy;

const board = (screening: ICurationStubStudy[], included: ICurationStubStudy[]): ICurationColumn[] => [
    { id: 'col-screening', name: 'Screening', stubStudies: screening },
    { id: 'col-included', name: 'Included', stubStudies: included },
];

const ANNOTATION = 'annotation-id';
const LOADED = board([stub('s1', '111'), stub('s2', '222')], []);
const MOVED = board([stub('s2', '222')], [stub('s1', '111')]);

describe('DecisionEditRecorder', () => {
    let queryClient: QueryClient;

    const ui = () => (
        <QueryClientProvider client={queryClient}>
            <DecisionEditRecorder enabled />
        </QueryClientProvider>
    );

    const mutate = (mutationKey: MutationKey | undefined, variables: unknown, fails = false) =>
        act(async () => {
            const observer = new MutationObserver<unknown, Error, unknown>(queryClient, {
                mutationKey,
                mutationFn: async () => {
                    if (fails) throw new Error('refused');
                    return {};
                },
            });
            await observer.mutate(variables).catch(() => {});
        });

    const projectResponse = (columns: ICurationColumn[], projectId = 'project-id') => ({
        data: { id: projectId, provenance: { curationMetadata: { columns, exclusionTags: [] } } },
    });

    const saveProject = (columns: ICurationColumn[], projectId = 'project-id') =>
        act(() => {
            queryClient.setQueryData(['projects', projectId], projectResponse(columns, projectId));
        });

    const saveAnnotation = (variables: unknown, fails = false) =>
        mutate(annotationQueries.mutations.update(), variables, fails);

    const saveNotes = (variables: unknown, fails = false) =>
        mutate(annotationQueries.mutations.updateNotes(), variables, fails);

    const recorded = () => (recordDecisionEdits as Mock).mock.calls.map((call) => call[1]).flat();

    beforeEach(() => {
        vi.clearAllMocks();
        queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
        (useProjectId as Mock).mockReturnValue('project-id');
        (useProjectExtractionAnnotationId as Mock).mockReturnValue(ANNOTATION);
        (useProjectManaged as Mock).mockReturnValue({
            by: 'synthesizer',
            parts: ['curation', 'studyset', 'annotation'],
            keeps: 'edits',
        });
        (useProjectCurationColumns as Mock).mockReturnValue(LOADED);
    });

    describe('the curation board', () => {
        it('records a move once its save succeeds, and not before', async () => {
            const { rerender } = render(ui());
            (useProjectCurationColumns as Mock).mockReturnValue(MOVED);
            rerender(ui());
            expect(recordDecisionEdits).not.toHaveBeenCalled();

            await saveProject(MOVED);

            expect(recordDecisionEdits).toHaveBeenCalledTimes(1);
            expect((recordDecisionEdits as Mock).mock.calls[0][0]).toBe('project-id');
            expect(recorded()).toEqual([
                expect.objectContaining({
                    kind: 'study',
                    item: { stub_id: 's1', pmid: '111' },
                    before: expect.objectContaining({ column: 'Screening' }),
                    after: expect.objectContaining({ column: 'Included' }),
                    decided_by: 'synthesizer',
                }),
            ]);
        });

        it('attaches a note given for a study to the edit its save records', async () => {
            let noteNextEdit: ReturnType<typeof useNoteNextDecisionEdit> = () => {};
            const NoteGiver = () => {
                noteNextEdit = useNoteNextDecisionEdit();
                return null;
            };
            render(
                <QueryClientProvider client={queryClient}>
                    <DecisionEditRecorder enabled>
                        <NoteGiver />
                    </DecisionEditRecorder>
                </QueryClientProvider>
            );

            noteNextEdit(['study:111'], ' Human cohort ');
            await saveProject(MOVED);

            expect(recorded()).toEqual([
                expect.objectContaining({ item: { stub_id: 's1', pmid: '111' }, note: 'Human cohort' }),
            ]);
        });

        it('compares each save with the last one', async () => {
            render(ui());

            await saveProject(MOVED);
            await saveProject(MOVED);
            expect(recorded()).toHaveLength(1);
        });

        it('ignores saves of another project, and starts again when another project loads', async () => {
            const { rerender } = render(ui());
            await saveProject(MOVED, 'other-project');
            expect(recorded()).toEqual([]);

            (useProjectId as Mock).mockReturnValue('other-project');
            (useProjectCurationColumns as Mock).mockReturnValue(MOVED);
            rerender(ui());
            await saveProject(MOVED, 'other-project');

            expect(recorded()).toEqual([]);
        });

        it.each([
            ['made in Compose', undefined],
            ['locked by a tool that does not keep edits', { by: 'synthesizer', parts: ['curation'] }],
            ['kept, but not its board', { by: 'synthesizer', parts: ['annotation'], keeps: 'edits' }],
        ])('records nothing on a project %s', async (_, managed) => {
            (useProjectManaged as Mock).mockReturnValue(managed);
            render(ui());

            await saveProject(MOVED);

            expect(recordDecisionEdits).not.toHaveBeenCalled();
        });

        it('never takes a fetch of the project for a save', async () => {
            render(ui());

            await act(async () => {
                await queryClient.fetchQuery({
                    queryKey: ['projects', 'project-id'],
                    queryFn: async () => projectResponse(MOVED),
                });
            });

            expect(recordDecisionEdits).not.toHaveBeenCalled();
        });

        it('sends queued edits when the page is hidden', () => {
            render(ui());
            window.dispatchEvent(new Event('pagehide'));
            expect(flushAllDecisionEdits).toHaveBeenCalled();
        });
    });

    describe('the annotation', () => {
        beforeEach(() => {
            queryClient.setQueryData(annotationQueries.byId(ANNOTATION).queryKey, {
                id: ANNOTATION,
                notes: [
                    {
                        analysis: 'a1',
                        analysis_name: 'A > B',
                        study: 'st1',
                        study_name: 'Smith',
                        study_year: 2020,
                        note: { included: true },
                    },
                    {
                        analysis: 'a2',
                        analysis_name: 'B > A',
                        study: 'st1',
                        study_name: 'Smith',
                        study_year: 2020,
                        note: { included: false },
                    },
                ],
            });
            queryClient.setQueryData(['studysets', 'detail', 'nested', 'ss1'], {
                studies: [{ id: 'st1', pmid: '111' }],
            });
        });

        it('records an analysis taken out of a column, with its name and PMID', async () => {
            render(ui());

            await saveAnnotation({
                argAnnotationId: ANNOTATION,
                annotation: {
                    notes: [
                        { analysis: 'a1', study: 'st1', note: { included: false } },
                        { analysis: 'a2', study: 'st1', note: { included: false } },
                    ],
                },
            });

            expect(recorded()).toEqual([
                {
                    kind: 'analysis',
                    item: {
                        analysis_id: 'a1',
                        study_id: 'st1',
                        column: 'included',
                        analysis_name: 'A > B',
                        pmid: '111',
                    },
                    before: { included: true },
                    after: { included: false },
                    decided_by: 'synthesizer',
                },
            ]);
        });

        it('compares a later save with the earlier one, not with a cache that has not refetched', async () => {
            render(ui());

            await saveNotes([{ id: `${ANNOTATION}_a2`, note: { included: true } }]);
            await saveNotes([{ id: `${ANNOTATION}_a2`, note: { included: false } }]);

            expect(recorded().map((e) => [e.item.analysis_id, e.before, e.after])).toEqual([
                ['a2', { included: false }, { included: true }],
                ['a2', { included: true }, { included: false }],
            ]);
        });

        it('records a change to a cloned study’s analysis once the annotation is read again', async () => {
            render(ui());

            await saveNotes([{ id: `${ANNOTATION}_c1`, note: { included: false } }]);
            expect(recorded()).toEqual([]);

            act(() => {
                queryClient.setQueryData(annotationQueries.byId(ANNOTATION).queryKey, {
                    id: ANNOTATION,
                    notes: [
                        {
                            analysis: 'c1',
                            analysis_name: 'A > B',
                            study: 'clone',
                            study_name: 'Smith',
                            study_year: 2020,
                            note: { included: false },
                        },
                        {
                            analysis: 'c2',
                            analysis_name: 'B > A',
                            study: 'clone',
                            study_name: 'Smith',
                            study_year: 2020,
                            note: { included: false },
                        },
                    ],
                });
            });

            expect(recorded()).toEqual([
                expect.objectContaining({
                    item: expect.objectContaining({ analysis_id: 'c1', previous_analysis_id: 'a1', pmid: '111' }),
                    before: { included: true },
                    after: { included: false },
                }),
            ]);
        });

        it('records nothing for a save that failed, or for other saves', async () => {
            render(ui());

            await saveNotes([{ id: `${ANNOTATION}_a1`, note: { included: false } }], true);
            await saveAnnotation({ argAnnotationId: 'another-annotation', annotation: { notes: [] } });
            await mutate(undefined, [{ id: `${ANNOTATION}_a1`, note: { included: false } }]);

            expect(recordDecisionEdits).not.toHaveBeenCalled();
        });

        it('stops listening when it unmounts', async () => {
            const { unmount } = render(ui());
            unmount();

            await saveNotes([{ id: `${ANNOTATION}_a1`, note: { included: false } }]);

            expect(recordDecisionEdits).not.toHaveBeenCalled();
        });
    });
});
