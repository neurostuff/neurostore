import * as Sentry from '@sentry/react';
import { AxiosError } from 'axios';
import API from 'api/api.config';
import { SaveQueue, SaveQueueError, SaveQueueErrorClass } from 'helpers/SaveQueue';
import { setUnloadHandler, unsetUnloadHandler } from 'helpers/BeforeUnload.helpers';
import { INeurosynthProject, INeurosynthProjectReturn, IProvenance } from 'hooks/projects/Project.types';
import { coalesce, nextBatch, toChangeset, TSaveOp, TStubOp } from 'stores/projects/ProjectStore.saveOps';
import { TProjectStore } from 'stores/projects/ProjectStore.types';

export type TProjectStoreAccess = {
    get: () => TProjectStore;
    set: (partial: Partial<TProjectStore>) => void;
};

export class ProjectOutOfSyncError extends Error {
    constructor() {
        super('The project on the server is newer than the copy in this tab');
        this.name = 'ProjectOutOfSyncError';
    }
}

export class ProjectChangedError extends Error {
    constructor() {
        super('The project store holds a different project than the one being saved');
        this.name = 'ProjectChangedError';
    }
}

export const classifyProjectSaveError = (error: unknown): SaveQueueErrorClass => {
    if (error instanceof ProjectOutOfSyncError) return 'conflict';
    if (error instanceof ProjectChangedError) return 'fail';

    const status = (error as { response?: { status?: number } })?.response?.status;
    if (status === undefined) return 'retry';
    if (status === 409) return 'conflict';
    if (status === 408 || status === 429 || status >= 500) return 'retry';
    return 'fail';
};

const sameInstant = (a: string, b: string) => new Date(a).getTime() === new Date(b).getTime();

const projectInStore = (state: TProjectStore): INeurosynthProjectReturn => {
    return Object.fromEntries(
        Object.entries(state).filter(([key, value]) => key !== 'metadata' && typeof value !== 'function')
    ) as unknown as INeurosynthProjectReturn;
};

const withoutStubs = (provenance: IProvenance): IProvenance => ({
    ...provenance,
    curationMetadata: {
        ...provenance.curationMetadata,
        columns: provenance.curationMetadata.columns.map((column) => ({ ...column, stubStudies: [] })),
    },
});

const sendSettings = async (projectId: string, { get }: TProjectStoreAccess) => {
    const { data: server } = await API.NeurosynthServices.ProjectsService.projectsIdGet(projectId, undefined, false);
    const heldUpdatedAt = get().updated_at;
    if (server.updated_at && heldUpdatedAt && !sameInstant(server.updated_at, heldUpdatedAt)) {
        throw new ProjectOutOfSyncError();
    }

    const latest = get();
    if (latest.id !== projectId) throw new ProjectChangedError();
    const update: INeurosynthProject = {
        name: latest.name,
        description: latest.description,
        public: latest.public,
        neurostore_studyset_id: latest.neurostore_studyset_id,
        neurostore_annotation_id: latest.neurostore_annotation_id,
        provenance: withoutStubs(latest.provenance),
    };

    const res = await API.NeurosynthServices.ProjectsService.projectsIdPut(projectId, true, true, update);
    return res.data.updated_at;
};

const sendStubChanges = async (projectId: string, ops: TStubOp[], { get }: TProjectStoreAccess) => {
    const changeset = toChangeset(ops, get().updated_at ?? null);
    const res = await API.NeurosynthServices.ProjectsService.projectsIdCurationStubsPost(projectId, changeset);
    return res.data.updated_at;
};

const sendProjectSave = async (projectId: string, ops: TSaveOp[], access: TProjectStoreAccess) => {
    const { get, set } = access;
    if (get().id !== projectId) throw new ProjectChangedError();

    const updatedAt =
        ops[0]?.kind === 'settings'
            ? await sendSettings(projectId, access)
            : await sendStubChanges(
                  projectId,
                  ops.filter((op): op is TStubOp => op.kind !== 'settings'),
                  access
              );

    if (get().id !== projectId) {
        get().metadata.queryClient?.invalidateQueries({ queryKey: ['projects'] });
        return;
    }
    set({ updated_at: updatedAt });

    const queryClient = get().metadata.queryClient;
    if (queryClient) {
        queryClient.setQueryData(['projects', projectId], (cached: object | undefined) => ({
            ...cached,
            data: projectInStore(get()),
        }));
        queryClient.invalidateQueries({
            queryKey: ['projects'],
            predicate: (query) => query.queryKey[1] !== projectId,
        });
    }
};

const reportProjectSaveError = (projectId: string, { get }: TProjectStoreAccess, error: SaveQueueError) => {
    const { enqueueSnackbar, logout } = get().metadata;
    const notify = enqueueSnackbar ?? (() => 0);
    const cause = error.cause as AxiosError<{ code?: string; message?: string }> | undefined;

    if (error.kind === 'conflict') {
        notify(
            'You are out of sync with the server and your changes will not be saved. Please refresh the page to get the latest data.',
            { variant: 'error', persist: true }
        );
        return;
    }

    if (cause?.response?.data?.code === 'token_expired') {
        notify('Your login session has expired. We will now log you out.', { variant: 'error' });
        setTimeout(() => logout?.(), 2000);
        return;
    }

    if (cause?.response?.status === 401) {
        notify('You must log in to make changes. Please log in and try again', { variant: 'error' });
        return;
    }

    const message = cause?.response?.data?.message || cause?.message;
    console.error(cause);
    Sentry.captureException(cause, { tags: { projectId } });
    notify(
        `There was an error updating the project${message ? `: ${message}` : ''}. Your changes have not been lost: we will try again on your next edit.`,
        { variant: 'error' }
    );
};

const queues = new Map<string, SaveQueue<TSaveOp>>();

export const getProjectSaveQueue = (projectId: string, access: TProjectStoreAccess) => {
    let queue = queues.get(projectId);
    if (!queue) {
        queue = new SaveQueue<TSaveOp>({
            send: (ops) => sendProjectSave(projectId, ops, access),
            coalesce,
            nextBatch,
            classifyError: classifyProjectSaveError,
            onError: (error) => reportProjectSaveError(projectId, access, error),
        });
        const created = queue;
        queue.subscribe(() => {
            if (created.getSnapshot().status === 'idle') unsetUnloadHandler('project');
            else setUnloadHandler('project');
        });
        queues.set(projectId, queue);
    }
    return queue;
};

export const peekProjectSaveQueue = (projectId: string | undefined) => (projectId ? queues.get(projectId) : undefined);

export const disposeProjectSaveQueueIfIdle = (projectId: string | undefined) => {
    if (!projectId) return;
    const queue = queues.get(projectId);
    if (queue && queue.getSnapshot().status === 'idle') {
        queue.dispose();
        queues.delete(projectId);
    }
};

export const disposeAllProjectSaveQueues = () => {
    queues.forEach((queue) => queue.dispose());
    queues.clear();
};
