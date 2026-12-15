import { MutationObserver, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render } from '@testing-library/react';
import annotationQueries from 'hooks/annotations/annotationQueries';
import { recordDecisionEdits } from 'hooks/decisionEdits/decisionEdits.api';
import { ICurationColumn, ICurationStubStudy } from 'pages/Curation/Curation.types';
import {
    useProjectCurationColumns,
    useProjectExtractionAnnotationId,
    useProjectId,
    useProjectManaged,
} from 'stores/projects/ProjectStore';
import { Mock, vi } from 'vitest';
import DecisionEditRecorder from './DecisionEditRecorder';

vi.mock('stores/projects/ProjectStore');
vi.mock('hooks/decisionEdits/decisionEdits.api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('hooks/decisionEdits/decisionEdits.api')>()),
    recordDecisionEdits: vi.fn(),
}));

const stub = (id: string, pmid: string) => ({ id, pmid, exclusionTag: null }) as unknown as ICurationStubStudy;

const board = (screening: ICurationStubStudy[], included: ICurationStubStudy[]): ICurationColumn[] => [
    { id: 'col-screening', name: 'Screening', stubStudies: screening },
    { id: 'col-included', name: 'Included', stubStudies: included },
];

const ANNOTATION = 'annotation-id';

describe('DecisionEditRecorder', () => {
    let queryClient: QueryClient;

    const renderRecorder = () =>
        render(
            <QueryClientProvider client={queryClient}>
                <DecisionEditRecorder />
            </QueryClientProvider>
        );

    const save = (variables: unknown, fails = false) =>
        act(async () => {
            const observer = new MutationObserver<unknown, Error, unknown>(queryClient, {
                mutationKey: annotationQueries.mutations.update(),
                mutationFn: async () => {
                    if (fails) throw new Error('refused');
                    return {};
                },
            });
            await observer.mutate(variables).catch(() => {});
        });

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
        (useProjectCurationColumns as Mock).mockReturnValue(board([stub('s1', '111'), stub('s2', '222')], []));
    });

    describe('the curation board', () => {
        it('records a record the owner moved, but not the board as it loaded', () => {
            const { rerender } = renderRecorder();
            expect(recordDecisionEdits).not.toHaveBeenCalled();

            (useProjectCurationColumns as Mock).mockReturnValue(board([stub('s2', '222')], [stub('s1', '111')]));
            rerender(
                <QueryClientProvider client={queryClient}>
                    <DecisionEditRecorder />
                </QueryClientProvider>
            );

            expect(recordDecisionEdits).toHaveBeenCalledTimes(1);
            const [projectId, edits] = (recordDecisionEdits as Mock).mock.calls[0];
            expect(projectId).toBe('project-id');
            expect(edits).toEqual([
                expect.objectContaining({
                    kind: 'study',
                    item: { stub_id: 's1', pmid: '111' },
                    before: expect.objectContaining({ column: 'Screening' }),
                    after: expect.objectContaining({ column: 'Included' }),
                    decided_by: 'synthesizer',
                }),
            ]);
        });

        it('starts again when another project loads', () => {
            const { rerender } = renderRecorder();

            (useProjectId as Mock).mockReturnValue('other-project');
            (useProjectCurationColumns as Mock).mockReturnValue(board([], [stub('s1', '111')]));
            rerender(
                <QueryClientProvider client={queryClient}>
                    <DecisionEditRecorder />
                </QueryClientProvider>
            );

            expect(recordDecisionEdits).not.toHaveBeenCalled();
        });

        it.each([
            ['made in Compose', undefined],
            ['locked by a tool that does not keep edits', { by: 'synthesizer', parts: ['curation'] }],
            ['kept, but not its board', { by: 'synthesizer', parts: ['annotation'], keeps: 'edits' }],
        ])('records nothing on a project %s', (_, managed) => {
            (useProjectManaged as Mock).mockReturnValue(managed);
            const { rerender } = renderRecorder();

            (useProjectCurationColumns as Mock).mockReturnValue(board([stub('s2', '222')], [stub('s1', '111')]));
            rerender(
                <QueryClientProvider client={queryClient}>
                    <DecisionEditRecorder />
                </QueryClientProvider>
            );

            expect(recordDecisionEdits).not.toHaveBeenCalled();
        });
    });

    describe('the annotation', () => {
        beforeEach(() => {
            queryClient.setQueryData(annotationQueries.byId(ANNOTATION).queryKey, {
                id: ANNOTATION,
                notes: [
                    { analysis: 'a1', study: 'st1', note: { included: true } },
                    { analysis: 'a2', study: 'st1', note: { included: false } },
                ],
            });
        });

        it('records an analysis taken out of a column by a save of the whole annotation', async () => {
            renderRecorder();

            await save({
                argAnnotationId: ANNOTATION,
                annotation: {
                    notes: [
                        { analysis: 'a1', study: 'st1', note: { included: false } },
                        { analysis: 'a2', study: 'st1', note: { included: false } },
                    ],
                },
            });

            expect(recordDecisionEdits).toHaveBeenCalledTimes(1);
            expect((recordDecisionEdits as Mock).mock.calls[0][1]).toEqual([
                {
                    kind: 'analysis',
                    item: { analysis_id: 'a1', study_id: 'st1', column: 'included' },
                    before: { included: true },
                    after: { included: false },
                    decided_by: 'synthesizer',
                },
            ]);
        });

        it('compares a later save with the earlier one, not with a cache that has not refetched', async () => {
            renderRecorder();

            await save([{ id: `${ANNOTATION}_a2`, note: { included: true } }]);
            await save([{ id: `${ANNOTATION}_a2`, note: { included: false } }]);

            const calls = (recordDecisionEdits as Mock).mock.calls.map((call) =>
                call[1].map((e: { item: object; before: object; after: object }) => [e.item, e.before, e.after])
            );
            expect(calls).toEqual([
                [[{ analysis_id: 'a2', study_id: 'st1', column: 'included' }, { included: false }, { included: true }]],
                [[{ analysis_id: 'a2', study_id: 'st1', column: 'included' }, { included: true }, { included: false }]],
            ]);
        });

        it('records nothing for a save that failed, or for other saves', async () => {
            renderRecorder();

            await save([{ id: `${ANNOTATION}_a1`, note: { included: false } }], true);
            await save({ argAnnotationId: 'another-annotation', annotation: { notes: [] } });
            await save({ name: 'a study' });

            expect(recordDecisionEdits).not.toHaveBeenCalled();
        });

        it('stops listening when it unmounts', async () => {
            const { unmount } = renderRecorder();
            unmount();

            await save([{ id: `${ANNOTATION}_a1`, note: { included: false } }]);

            expect(recordDecisionEdits).not.toHaveBeenCalled();
        });
    });
});
