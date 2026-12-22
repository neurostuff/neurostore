import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { hasUnsavedChanges } from 'helpers/BeforeUnload.helpers';
import { INeurosynthProjectReturn } from 'hooks/projects/Project.types';
import {
    classifyProjectSaveError,
    ProjectChangedError,
    ProjectOutOfSyncError,
} from 'stores/projects/ProjectStore.saveQueue';
import {
    useProjectIsError,
    useProjectMetadataHasUnsavedchanges,
    useProjectSaveQueueSnapshot,
    useProjectStore,
    useUpdateProjectIsLoading,
} from 'stores/projects/ProjectStore';
import { disposeAllProjectSaveQueues, peekProjectSaveQueue } from 'stores/projects/ProjectStore.saveQueue';

const { projectsIdGet, projectsIdPut, projectsIdCurationStubsPost } = vi.hoisted(() => ({
    projectsIdGet: vi.fn(),
    projectsIdPut: vi.fn(),
    projectsIdCurationStubsPost: vi.fn(),
}));

vi.mock('api/api.config', () => ({
    default: { NeurosynthServices: { ProjectsService: { projectsIdGet, projectsIdPut, projectsIdCurationStubsPost } } },
}));
vi.mock('@sentry/react', () => ({ captureException: vi.fn() }));

const axiosError = (status?: number, data: object = {}) =>
    Object.assign(new Error('axios'), { response: status === undefined ? undefined : { status, data } });

const T0 = '2026-12-04T10:00:00Z';
const T1 = '2026-12-04T10:00:05Z';

describe('project save queue', () => {
    const enqueueSnackbar = vi.fn();

    beforeEach(() => {
        vi.useFakeTimers();
        disposeAllProjectSaveQueues();
        projectsIdGet.mockReset().mockResolvedValue({ data: { updated_at: T0 } });
        projectsIdPut.mockReset().mockResolvedValue({ data: { id: 'p1', updated_at: T1 } });
        enqueueSnackbar.mockReset();
        useProjectStore.getState().clearProjectStore();
        useProjectStore.getState().initProjectStore({ id: 'p1', name: 'start', updated_at: T0 } as never);
        useProjectStore.getState().updateProjectMetadata({ enqueueSnackbar });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('does not save for loading or metadata changes', async () => {
        useProjectStore.getState().updateProjectMetadata({ getProjectIsLoading: true });
        await vi.advanceTimersByTimeAsync(5000);
        expect(projectsIdPut).not.toHaveBeenCalled();
    });

    it('turns many rapid edits into one PUT with the latest values', async () => {
        const { updateProjectName, updateProjectDescription } = useProjectStore.getState();
        updateProjectName('a');
        updateProjectName('ab');
        updateProjectDescription('d');
        await vi.advanceTimersByTimeAsync(2500);

        expect(projectsIdPut).toHaveBeenCalledTimes(1);
        expect(projectsIdPut.mock.calls[0][3]).toMatchObject({ name: 'ab', description: 'd' });
        expect(useProjectStore.getState().updated_at).toBe(T1);
    });

    it('checks the server copy with include_provenance=false before it saves', async () => {
        useProjectStore.getState().updateProjectName('a');
        await vi.advanceTimersByTimeAsync(2500);
        expect(projectsIdGet).toHaveBeenCalledWith('p1', undefined, false);
    });

    it('includes an edit made while the pre-save check is in flight', async () => {
        let resolveGet!: (v: unknown) => void;
        projectsIdGet.mockReturnValueOnce(new Promise((r) => (resolveGet = r)));

        useProjectStore.getState().updateProjectName('first');
        await vi.advanceTimersByTimeAsync(2500);
        useProjectStore.getState().updateProjectName('second');
        resolveGet({ data: { updated_at: T0 } });
        await vi.advanceTimersByTimeAsync(0);

        expect(projectsIdPut.mock.calls[0][3]).toMatchObject({ name: 'second' });
    });

    it('sends an edit made during the PUT in a second save, without a false out-of-sync error', async () => {
        let resolvePut!: (v: unknown) => void;
        projectsIdPut.mockReturnValueOnce(new Promise((r) => (resolvePut = r)));

        useProjectStore.getState().updateProjectName('first');
        await vi.advanceTimersByTimeAsync(2500);
        useProjectStore.getState().updateProjectName('second');
        projectsIdGet.mockResolvedValue({ data: { updated_at: T1 } });
        resolvePut({ data: { id: 'p1', updated_at: T1 } });
        await vi.advanceTimersByTimeAsync(0);
        await vi.advanceTimersByTimeAsync(0);

        expect(projectsIdPut).toHaveBeenCalledTimes(2);
        expect(projectsIdPut.mock.calls[1][3]).toMatchObject({ name: 'second' });
        expect(enqueueSnackbar).not.toHaveBeenCalled();
        expect(peekProjectSaveQueue('p1')?.getSnapshot().status).toBe('idle');
    });

    it('stops with a persistent message when the server copy is newer', async () => {
        projectsIdGet.mockResolvedValue({ data: { updated_at: T1 } });
        useProjectStore.getState().updateProjectName('a');
        await vi.advanceTimersByTimeAsync(2500);

        expect(projectsIdPut).not.toHaveBeenCalled();
        expect(peekProjectSaveQueue('p1')?.getSnapshot()).toMatchObject({ status: 'conflict', pendingCount: 1 });
        expect(enqueueSnackbar).toHaveBeenCalledWith(expect.stringContaining('out of sync'), {
            variant: 'error',
            persist: true,
        });
    });

    it('retries a failed PUT 3 times, 2 s apart, and keeps the edit', async () => {
        projectsIdPut.mockRejectedValue(axiosError(500));
        useProjectStore.getState().updateProjectName('a');
        await vi.advanceTimersByTimeAsync(2500);
        await vi.advanceTimersByTimeAsync(2000 * 3);

        expect(projectsIdPut).toHaveBeenCalledTimes(4);
        expect(peekProjectSaveQueue('p1')?.getSnapshot()).toMatchObject({ status: 'failed', pendingCount: 1 });
        expect(enqueueSnackbar).toHaveBeenCalledTimes(1);

        projectsIdPut.mockResolvedValue({ data: { id: 'p1', updated_at: T1 } });
        useProjectStore.getState().updateProjectName('b');
        await vi.advanceTimersByTimeAsync(2500);
        expect(projectsIdPut).toHaveBeenCalledTimes(5);
        expect(projectsIdPut.mock.calls[4][3]).toMatchObject({ name: 'b' });
        expect(peekProjectSaveQueue('p1')?.getSnapshot().status).toBe('idle');
    });

    it('lets a caller flush and then continue', async () => {
        useProjectStore.getState().updateProjectName('a');
        await peekProjectSaveQueue('p1')?.flush();
        expect(projectsIdPut).toHaveBeenCalledTimes(1);
    });

    it('keeps a queue that still has unsent edits when the store is cleared', async () => {
        projectsIdPut.mockRejectedValue(axiosError(422));
        useProjectStore.getState().updateProjectName('a');
        await vi.advanceTimersByTimeAsync(2500);
        expect(peekProjectSaveQueue('p1')?.getSnapshot().status).toBe('failed');

        useProjectStore.getState().clearProjectStore();
        expect(peekProjectSaveQueue('p1')).toBeDefined();
    });
});

describe('project save queue: what is sent and to which project', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        disposeAllProjectSaveQueues();
        projectsIdGet.mockReset().mockResolvedValue({ data: { updated_at: T0 } });
        projectsIdPut.mockReset().mockResolvedValue({ data: { id: 'p1', updated_at: T1 } });
        useProjectStore.getState().clearProjectStore();
        useProjectStore.getState().initProjectStore({ id: 'p1', name: 'start', updated_at: T0 } as never);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('does not save when another project is loaded before the save starts', async () => {
        useProjectStore.getState().updateProjectName('edit to p1');
        useProjectStore.getState().clearProjectStore();
        useProjectStore.getState().initProjectStore({ id: 'p2', name: 'other', updated_at: T0 } as never);
        await vi.advanceTimersByTimeAsync(2500);

        expect(projectsIdGet).not.toHaveBeenCalled();
        expect(projectsIdPut).not.toHaveBeenCalled();
        expect(peekProjectSaveQueue('p1')?.getSnapshot().status).toBe('failed');
    });

    it('does not save when another project is loaded during the pre-save check', async () => {
        let resolveGet!: (v: unknown) => void;
        projectsIdGet.mockReturnValueOnce(new Promise((r) => (resolveGet = r)));

        useProjectStore.getState().updateProjectName('edit to p1');
        await vi.advanceTimersByTimeAsync(2500);
        useProjectStore.getState().clearProjectStore();
        useProjectStore.getState().initProjectStore({ id: 'p2', name: 'other', updated_at: T0 } as never);
        resolveGet({ data: { updated_at: T0 } });
        await vi.advanceTimersByTimeAsync(0);

        expect(projectsIdPut).not.toHaveBeenCalled();
        expect(peekProjectSaveQueue('p1')?.getSnapshot().status).toBe('failed');
    });
});

describe('project save queue: error messages', () => {
    const enqueueSnackbar = vi.fn();
    const logout = vi.fn();

    beforeEach(() => {
        vi.useFakeTimers();
        disposeAllProjectSaveQueues();
        projectsIdGet.mockReset().mockResolvedValue({ data: { updated_at: T0 } });
        projectsIdPut.mockReset();
        enqueueSnackbar.mockReset();
        logout.mockReset();
        useProjectStore.getState().clearProjectStore();
        useProjectStore.getState().initProjectStore({ id: 'p1', name: 'start', updated_at: T0 } as never);
        useProjectStore.getState().updateProjectMetadata({ enqueueSnackbar, logout });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('logs the user out 2 s after telling them their session expired', async () => {
        projectsIdPut.mockRejectedValue(axiosError(401, { code: 'token_expired' }));
        useProjectStore.getState().updateProjectName('a');
        await vi.advanceTimersByTimeAsync(2500);

        expect(enqueueSnackbar).toHaveBeenCalledWith('Your login session has expired. We will now log you out.', {
            variant: 'error',
        });
        expect(logout).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(2000);
        expect(logout).toHaveBeenCalledTimes(1);
    });

    it('asks the user to log in when the save is unauthorized', async () => {
        projectsIdPut.mockRejectedValue(axiosError(401));
        useProjectStore.getState().updateProjectName('a');
        await vi.advanceTimersByTimeAsync(2500);

        expect(enqueueSnackbar).toHaveBeenCalledWith('You must log in to make changes. Please log in and try again', {
            variant: 'error',
        });
        await vi.advanceTimersByTimeAsync(2000);
        expect(logout).not.toHaveBeenCalled();
    });

    it('shows the server message for other failures, not the out-of-sync message', async () => {
        projectsIdPut.mockRejectedValue(axiosError(422, { message: 'invalid' }));
        useProjectStore.getState().updateProjectName('a');
        await vi.advanceTimersByTimeAsync(2500);

        expect(enqueueSnackbar).toHaveBeenCalledTimes(1);
        expect(enqueueSnackbar).toHaveBeenCalledWith(
            'There was an error updating the project: invalid. Your changes have not been lost: we will try again on your next edit.',
            { variant: 'error' }
        );
    });
});

describe('project save queue: tab close warning', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        disposeAllProjectSaveQueues();
        projectsIdGet.mockReset().mockResolvedValue({ data: { updated_at: T0 } });
        projectsIdPut.mockReset().mockResolvedValue({ data: { id: 'p1', updated_at: T1 } });
        useProjectStore.getState().clearProjectStore();
        useProjectStore.getState().initProjectStore({ id: 'p1', name: 'start', updated_at: T0 } as never);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('warns while an edit is unsent and stops once it is saved', async () => {
        expect(hasUnsavedChanges()).toBe(false);
        useProjectStore.getState().updateProjectName('a');
        expect(hasUnsavedChanges()).toBe(true);

        await vi.advanceTimersByTimeAsync(2500);
        expect(hasUnsavedChanges()).toBe(false);
    });

    it('keeps warning after a save fails', async () => {
        projectsIdPut.mockRejectedValue(axiosError(422));
        useProjectStore.getState().updateProjectName('a');
        await vi.advanceTimersByTimeAsync(2500);

        expect(peekProjectSaveQueue('p1')?.getSnapshot().status).toBe('failed');
        expect(hasUnsavedChanges()).toBe(true);
    });
});

describe('project save status hooks', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        disposeAllProjectSaveQueues();
        projectsIdGet.mockReset().mockResolvedValue({ data: { updated_at: T0 } });
        projectsIdPut.mockReset();
        useProjectStore.getState().clearProjectStore();
        useProjectStore.getState().initProjectStore({ id: 'p1', name: 'start', updated_at: T0 } as never);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    const renderStatusHooks = () =>
        renderHook(() => ({
            hasUnsavedChanges: useProjectMetadataHasUnsavedchanges(),
            isSaving: useUpdateProjectIsLoading(),
            isError: useProjectIsError(),
        }));

    it('report unsaved, then saving, then saved', async () => {
        let resolvePut!: (v: unknown) => void;
        projectsIdPut.mockReturnValueOnce(new Promise((r) => (resolvePut = r)));
        const { result } = renderStatusHooks();
        expect(result.current).toEqual({ hasUnsavedChanges: false, isSaving: false, isError: false });

        act(() => useProjectStore.getState().updateProjectName('a'));
        expect(result.current).toEqual({ hasUnsavedChanges: true, isSaving: false, isError: false });

        await act(() => vi.advanceTimersByTimeAsync(2500));
        expect(result.current).toEqual({ hasUnsavedChanges: true, isSaving: true, isError: false });

        await act(async () => resolvePut({ data: { id: 'p1', updated_at: T1 } }));
        expect(result.current).toEqual({ hasUnsavedChanges: false, isSaving: false, isError: false });
    });

    it('report saving while a failed save waits to retry', async () => {
        projectsIdPut.mockRejectedValueOnce(axiosError(500));
        const { result } = renderStatusHooks();

        act(() => useProjectStore.getState().updateProjectName('a'));
        await act(() => vi.advanceTimersByTimeAsync(2500));
        expect(result.current).toEqual({ hasUnsavedChanges: true, isSaving: true, isError: false });
    });

    it('report an error when the save fails', async () => {
        projectsIdPut.mockRejectedValue(axiosError(422));
        const { result } = renderStatusHooks();

        act(() => useProjectStore.getState().updateProjectName('a'));
        await act(() => vi.advanceTimersByTimeAsync(2500));
        expect(result.current).toEqual({ hasUnsavedChanges: true, isSaving: false, isError: true });
    });

    it('report an error when the project is out of sync', async () => {
        projectsIdGet.mockResolvedValue({ data: { updated_at: T1 } });
        const { result } = renderStatusHooks();

        act(() => useProjectStore.getState().updateProjectName('a'));
        await act(() => vi.advanceTimersByTimeAsync(2500));
        expect(result.current.isError).toBe(true);
    });
});

describe('classifyProjectSaveError', () => {
    it.each([
        [undefined, 'retry'],
        [500, 'retry'],
        [503, 'retry'],
        [429, 'retry'],
        [408, 'retry'],
        [409, 'conflict'],
        [401, 'fail'],
        [403, 'fail'],
        [422, 'fail'],
        [404, 'fail'],
    ])('status %s is %s', (status, expected) => {
        expect(classifyProjectSaveError(axiosError(status))).toBe(expected);
    });

    it('treats our own errors correctly', () => {
        expect(classifyProjectSaveError(new ProjectOutOfSyncError())).toBe('conflict');
        expect(classifyProjectSaveError(new ProjectChangedError())).toBe('fail');
    });
});

const T2 = '2026-12-04T10:00:09Z';

const boardProject = () =>
    ({
        id: 'p1',
        name: 'start',
        updated_at: T0,
        provenance: {
            ...useProjectStore.getState().provenance,
            curationMetadata: {
                ...useProjectStore.getState().provenance.curationMetadata,
                columns: [
                    {
                        id: 'c1',
                        name: 'Identification',
                        stubStudies: [
                            { id: 'a', title: 'A', tags: [], exclusionTag: null },
                            { id: 'b', title: 'B', tags: [], exclusionTag: null },
                        ],
                    },
                    {
                        id: 'c2',
                        name: 'Screening',
                        stubStudies: [{ id: 'z', title: 'Z', tags: [], exclusionTag: null }],
                    },
                ],
                imports: [{ id: 'imp1', name: 'first import' }],
            },
        },
    }) as never;

describe('project save queue: small writes', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        disposeAllProjectSaveQueues();
        projectsIdGet.mockReset().mockResolvedValue({ data: { updated_at: T0 } });
        projectsIdPut.mockReset().mockResolvedValue({ data: { id: 'p1', updated_at: T1 } });
        projectsIdCurationStubsPost.mockReset().mockResolvedValue({ data: { updated_at: T1 } });
        useProjectStore.getState().clearProjectStore();
        useProjectStore.getState().initProjectStore(boardProject());
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('sends a stub edit as a changeset with the held updated_at, and no GET first', async () => {
        useProjectStore.getState().promoteStub(0, 'b');
        await vi.advanceTimersByTimeAsync(2500);

        expect(projectsIdGet).not.toHaveBeenCalled();
        expect(projectsIdPut).not.toHaveBeenCalled();
        expect(projectsIdCurationStubsPost).toHaveBeenCalledTimes(1);
        expect(projectsIdCurationStubsPost).toHaveBeenCalledWith('p1', {
            updated_at: T0,
            move: [{ id: 'b', column_id: 'c2', index: 0 }],
        });
        expect(useProjectStore.getState().updated_at).toBe(T1);
    });

    it('sends a settings change as a light GET, then a keep_stubs PUT whose columns hold no stubs', async () => {
        useProjectStore.getState().updateProjectName('renamed');
        await vi.advanceTimersByTimeAsync(2500);

        expect(projectsIdCurationStubsPost).not.toHaveBeenCalled();
        expect(projectsIdGet).toHaveBeenCalledWith('p1', undefined, false);
        expect(projectsIdPut).toHaveBeenCalledTimes(1);
        const [id, syncPublic, keepStubs, body] = projectsIdPut.mock.calls[0];
        expect([id, syncPublic, keepStubs]).toEqual(['p1', true, true]);
        expect(body.name).toBe('renamed');
        expect(body.provenance.curationMetadata.columns).toEqual([
            { id: 'c1', name: 'Identification', stubStudies: [] },
            { id: 'c2', name: 'Screening', stubStudies: [] },
        ]);
        expect(body.provenance.curationMetadata.imports).toEqual([{ id: 'imp1', name: 'first import' }]);
        expect(useProjectStore.getState().provenance.curationMetadata.columns[0].stubStudies).toHaveLength(2);
    });

    it('keeps the user order: a new import is saved before the stubs that point at it', async () => {
        const { createNewCurationImport, addNewStubs } = useProjectStore.getState();
        createNewCurationImport({ id: 'imp2', name: 'second import' } as never);
        addNewStubs([
            { id: 'n1', title: 'N1', tags: [], exclusionTag: null, importId: 'imp2' },
            { id: 'n2', title: 'N2', tags: [], exclusionTag: null, importId: 'imp2' },
        ] as never);
        await vi.advanceTimersByTimeAsync(2500);

        expect(projectsIdPut.mock.invocationCallOrder[0]).toBeLessThan(
            projectsIdCurationStubsPost.mock.invocationCallOrder[0]
        );
        expect(projectsIdCurationStubsPost).toHaveBeenCalledWith('p1', {
            updated_at: T1,
            add: [
                {
                    stub: { id: 'n1', title: 'N1', tags: [], exclusionTag: null, importId: 'imp2' },
                    column_id: 'c1',
                    index: 0,
                },
                {
                    stub: { id: 'n2', title: 'N2', tags: [], exclusionTag: null, importId: 'imp2' },
                    column_id: 'c1',
                    index: 1,
                },
            ],
        });
        expect(useProjectStore.getState().provenance.curationMetadata.columns[0].stubStudies.map((x) => x.id)).toEqual([
            'n1',
            'n2',
            'a',
            'b',
        ]);
    });

    it('sends a drag as a move to the index it was dropped at', async () => {
        useProjectStore.getState().handleDrag(
            {
                draggableId: 'a',
                source: { droppableId: 'c1', index: 0 },
                destination: { droppableId: 'c2', index: 1 },
            } as never,
            {} as never
        );
        await vi.advanceTimersByTimeAsync(2500);

        expect(projectsIdCurationStubsPost).toHaveBeenCalledWith('p1', {
            updated_at: T0,
            move: [{ id: 'a', column_id: 'c2', index: 1 }],
        });
    });

    it('does not save a drag dropped outside a column', async () => {
        useProjectStore
            .getState()
            .handleDrag(
                { draggableId: 'a', source: { droppableId: 'c1', index: 0 }, destination: null } as never,
                {} as never
            );
        await vi.advanceTimersByTimeAsync(2500);
        expect(peekProjectSaveQueue('p1')?.getSnapshot().pendingCount).toBe(0);
        expect(projectsIdCurationStubsPost).not.toHaveBeenCalled();
    });

    it('sends promote-all as moves to the end of the second column, in board order', async () => {
        useProjectStore.getState().setExclusionForStub(0, 'a', 'excluded');
        await vi.advanceTimersByTimeAsync(2500);
        projectsIdCurationStubsPost.mockClear();

        useProjectStore.getState().promoteAllUncategorized();
        await vi.advanceTimersByTimeAsync(2500);
        expect(projectsIdCurationStubsPost).toHaveBeenCalledWith('p1', {
            updated_at: T1,
            move: [{ id: 'b', column_id: 'c2', index: 1 }],
        });
    });

    it('sends tag and field edits to one stub as one update with the latest values', async () => {
        const { addTagToStub, updateStubField, setExclusionForStub } = useProjectStore.getState();
        addTagToStub(0, 'a', { id: 't1', label: 'one', isExclusionTag: false, isAssignable: true });
        addTagToStub(0, 'a', { id: 't2', label: 'two', isExclusionTag: false, isAssignable: true });
        updateStubField(0, 'a', 'title', 'A, renamed');
        setExclusionForStub(0, 'a', 'excluded');
        await vi.advanceTimersByTimeAsync(2500);

        expect(projectsIdCurationStubsPost).toHaveBeenCalledTimes(1);
        expect(projectsIdCurationStubsPost).toHaveBeenCalledWith('p1', {
            updated_at: T0,
            update: [
                {
                    id: 'a',
                    tags: [
                        { id: 't1', label: 'one', isExclusionTag: false, isAssignable: true },
                        { id: 't2', label: 'two', isExclusionTag: false, isAssignable: true },
                    ],
                    title: 'A, renamed',
                    exclusionTag: 'excluded',
                },
            ],
        });
    });

    it('deletes an import by removing its stubs, then saving the import list', async () => {
        useProjectStore
            .getState()
            .addNewStubs([{ id: 'n1', title: 'N1', tags: [], exclusionTag: null, importId: 'imp1' }] as never);
        await vi.advanceTimersByTimeAsync(2500);
        projectsIdCurationStubsPost.mockClear().mockResolvedValue({ data: { updated_at: T2 } });
        projectsIdGet.mockResolvedValue({ data: { updated_at: T2 } });

        useProjectStore.getState().deleteCurationImport('imp1');
        await vi.advanceTimersByTimeAsync(2500);

        expect(projectsIdCurationStubsPost).toHaveBeenCalledWith('p1', { updated_at: T1, remove: ['n1'] });
        expect(projectsIdPut).toHaveBeenCalledTimes(1);
        expect(projectsIdPut.mock.calls[0][3].provenance.curationMetadata.imports).toEqual([]);
        expect(projectsIdPut.mock.invocationCallOrder[0]).toBeGreaterThan(
            projectsIdCurationStubsPost.mock.invocationCallOrder[0]
        );
    });

    it('stops with the out-of-sync message when the server refuses a stale changeset', async () => {
        const enqueueSnackbar = vi.fn();
        useProjectStore.getState().updateProjectMetadata({ enqueueSnackbar });
        projectsIdCurationStubsPost.mockRejectedValue(axiosError(409));
        useProjectStore.getState().promoteStub(0, 'a');
        await vi.advanceTimersByTimeAsync(2500);

        expect(projectsIdCurationStubsPost).toHaveBeenCalledTimes(1);
        expect(peekProjectSaveQueue('p1')?.getSnapshot()).toMatchObject({ status: 'conflict', pendingCount: 1 });
        expect(enqueueSnackbar).toHaveBeenCalledWith(expect.stringContaining('out of sync'), {
            variant: 'error',
            persist: true,
        });
    });

    it('leaves another project alone when it is loaded while a save is in flight', async () => {
        let resolvePost!: (v: unknown) => void;
        projectsIdCurationStubsPost.mockReturnValueOnce(new Promise((r) => (resolvePost = r)));
        const queryClient = new QueryClient();
        queryClient.setQueryData(['projects', 'p1'], { status: 200, data: { id: 'p1', updated_at: T0 } });
        useProjectStore.getState().updateProjectMetadata({ queryClient });

        useProjectStore.getState().promoteStub(0, 'b');
        await vi.advanceTimersByTimeAsync(2500);
        useProjectStore.getState().clearProjectStore();
        useProjectStore.getState().initProjectStore({ id: 'p2', name: 'other', updated_at: T0 } as never);
        useProjectStore.getState().updateProjectMetadata({ queryClient });
        resolvePost({ data: { updated_at: T1 } });
        await vi.advanceTimersByTimeAsync(0);

        expect(useProjectStore.getState().updated_at).toBe(T0);
        expect(queryClient.getQueryData<{ data: { id: string } }>(['projects', 'p1'])?.data.id).toBe('p1');
        expect(queryClient.getQueryState(['projects', 'p1'])?.isInvalidated).toBe(true);
        expect(peekProjectSaveQueue('p1')?.getSnapshot().status).toBe('idle');
    });

    it('keeps the stubs in the cached project after a settings save, and does not refetch it', async () => {
        const queryClient = new QueryClient();
        queryClient.setQueryData(['projects', 'p1'], { status: 200, data: { id: 'p1', updated_at: T0 } });
        queryClient.setQueryData(['projects', { page: 1 }, 'user'], { data: [] });
        useProjectStore.getState().updateProjectMetadata({ queryClient });

        useProjectStore.getState().updateProjectName('renamed');
        await vi.advanceTimersByTimeAsync(2500);

        const cached = queryClient.getQueryData<{ status: number; data: INeurosynthProjectReturn }>(['projects', 'p1']);
        expect(cached?.status).toBe(200);
        expect(cached?.data.name).toBe('renamed');
        expect(cached?.data.updated_at).toBe(T1);
        expect(cached?.data.provenance.curationMetadata.columns[0].stubStudies.map((x) => x.id)).toEqual(['a', 'b']);
        expect(cached?.data).not.toHaveProperty('metadata');
        expect(cached?.data).not.toHaveProperty('updateProjectName');
        expect(queryClient.getQueryState(['projects', 'p1'])?.isInvalidated).toBe(false);
        expect(queryClient.getQueryState(['projects', { page: 1 }, 'user'])?.isInvalidated).toBe(true);
    });

    it('sends a tag removal as an update holding the whole new tag list', async () => {
        const t1 = { id: 't1', label: 'one', isExclusionTag: false, isAssignable: true };
        const t2 = { id: 't2', label: 'two', isExclusionTag: false, isAssignable: true };
        const { addTagToStub, removeTagFromStub } = useProjectStore.getState();
        addTagToStub(0, 'a', t1);
        addTagToStub(0, 'a', t2);
        await vi.advanceTimersByTimeAsync(2500);
        projectsIdCurationStubsPost.mockClear();

        removeTagFromStub(0, 'a', 't1');
        await vi.advanceTimersByTimeAsync(2500);
        expect(projectsIdCurationStubsPost).toHaveBeenCalledWith('p1', {
            updated_at: T1,
            update: [{ id: 'a', tags: [t2] }],
        });
    });

    it('sends a demote as a move to the top of the previous column', async () => {
        useProjectStore.getState().demoteStub(1, 'z');
        await vi.advanceTimersByTimeAsync(2500);
        expect(projectsIdCurationStubsPost).toHaveBeenCalledWith('p1', {
            updated_at: T0,
            move: [{ id: 'z', column_id: 'c1', index: 0 }],
        });
    });

    it('does not save a demote or promote that cannot move the stub', async () => {
        useProjectStore.getState().demoteStub(0, 'a');
        useProjectStore.getState().promoteStub(1, 'z');
        await vi.advanceTimersByTimeAsync(2500);
        expect(peekProjectSaveQueue('p1')?.getSnapshot().pendingCount ?? 0).toBe(0);
        expect(projectsIdCurationStubsPost).not.toHaveBeenCalled();
    });

    it('sends promote-all of several stubs as moves after the stubs already in the second column', async () => {
        useProjectStore.getState().promoteAllUncategorized();
        await vi.advanceTimersByTimeAsync(2500);
        expect(projectsIdCurationStubsPost).toHaveBeenCalledWith('p1', {
            updated_at: T0,
            move: [
                { id: 'a', column_id: 'c2', index: 1 },
                { id: 'b', column_id: 'c2', index: 2 },
            ],
        });
    });

    it('does not save promote-all on a board with one column', async () => {
        const board = boardProject() as { provenance: { curationMetadata: { columns: unknown[] } } };
        board.provenance.curationMetadata.columns = board.provenance.curationMetadata.columns.slice(0, 1);
        useProjectStore.getState().clearProjectStore();
        useProjectStore.getState().initProjectStore(board as never);

        useProjectStore.getState().promoteAllUncategorized();
        await vi.advanceTimersByTimeAsync(2500);
        expect(peekProjectSaveQueue('p1')?.getSnapshot().pendingCount ?? 0).toBe(0);
        expect(projectsIdCurationStubsPost).not.toHaveBeenCalled();
    });

    it('does not save a drag dropped back where it started', async () => {
        useProjectStore.getState().handleDrag(
            {
                draggableId: 'a',
                source: { droppableId: 'c1', index: 0 },
                destination: { droppableId: 'c1', index: 0 },
            } as never,
            {} as never
        );
        await vi.advanceTimersByTimeAsync(2500);
        expect(peekProjectSaveQueue('p1')?.getSnapshot().pendingCount ?? 0).toBe(0);
        expect(projectsIdCurationStubsPost).not.toHaveBeenCalled();
    });

    it('does not save a drag whose source stub cannot be found', async () => {
        useProjectStore.getState().handleDrag(
            {
                draggableId: 'gone',
                source: { droppableId: 'c1', index: 5 },
                destination: { droppableId: 'c2', index: 0 },
            } as never,
            {} as never
        );
        await vi.advanceTimersByTimeAsync(2500);
        expect(peekProjectSaveQueue('p1')?.getSnapshot().pendingCount ?? 0).toBe(0);
        expect(projectsIdCurationStubsPost).not.toHaveBeenCalled();
    });

    it('reports an idle save status when the project has no save queue', () => {
        disposeAllProjectSaveQueues();
        expect(peekProjectSaveQueue('p1')).toBeUndefined();
        const { result } = renderHook(() => useProjectSaveQueueSnapshot());
        expect(result.current).toEqual({ status: 'idle', pendingCount: 0, error: undefined });
    });
});
