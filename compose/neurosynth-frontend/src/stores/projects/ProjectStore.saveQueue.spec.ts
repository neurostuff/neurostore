import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { classifyProjectSaveError, ProjectChangedError, ProjectOutOfSyncError } from 'stores/projects/ProjectStore.saveQueue';
import { useProjectStore } from 'stores/projects/ProjectStore';
import { disposeAllProjectSaveQueues, peekProjectSaveQueue } from 'stores/projects/ProjectStore.saveQueue';

const { projectsIdGet, projectsIdPut } = vi.hoisted(() => ({
    projectsIdGet: vi.fn(),
    projectsIdPut: vi.fn(),
}));

vi.mock('api/api.config', () => ({
    default: { NeurosynthServices: { ProjectsService: { projectsIdGet, projectsIdPut } } },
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
        expect(projectsIdPut.mock.calls[0][2]).toMatchObject({ name: 'ab', description: 'd' });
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
        useProjectStore.getState().updateProjectName('second'); // made during the GET
        resolveGet({ data: { updated_at: T0 } });
        await vi.advanceTimersByTimeAsync(0);

        expect(projectsIdPut.mock.calls[0][2]).toMatchObject({ name: 'second' });
    });

    it('sends an edit made during the PUT in a second save, without a false out-of-sync error', async () => {
        let resolvePut!: (v: unknown) => void;
        projectsIdPut.mockReturnValueOnce(new Promise((r) => (resolvePut = r)));

        useProjectStore.getState().updateProjectName('first');
        await vi.advanceTimersByTimeAsync(2500);
        useProjectStore.getState().updateProjectName('second');
        projectsIdGet.mockResolvedValue({ data: { updated_at: T1 } }); // the server now holds our first save
        resolvePut({ data: { id: 'p1', updated_at: T1 } });
        await vi.advanceTimersByTimeAsync(0);
        await vi.advanceTimersByTimeAsync(0);

        expect(projectsIdPut).toHaveBeenCalledTimes(2);
        expect(projectsIdPut.mock.calls[1][2]).toMatchObject({ name: 'second' });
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

        // the next edit tries again, and this time it works
        projectsIdPut.mockResolvedValue({ data: { id: 'p1', updated_at: T1 } });
        useProjectStore.getState().updateProjectName('b');
        await vi.advanceTimersByTimeAsync(2500);
        expect(projectsIdPut).toHaveBeenCalledTimes(5);
        expect(projectsIdPut.mock.calls[4][2]).toMatchObject({ name: 'b' });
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

describe('classifyProjectSaveError', () => {
    it.each([
        [undefined, 'retry'], // network error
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
