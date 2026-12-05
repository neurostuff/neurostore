import * as Sentry from '@sentry/react';
import { AxiosError } from 'axios';
import API from 'api/api.config';
import { SaveQueue, SaveQueueError, SaveQueueErrorClass } from 'helpers/SaveQueue';
import { setUnloadHandler, unsetUnloadHandler } from 'helpers/BeforeUnload.helpers';
import { INeurosynthProject } from 'hooks/projects/Project.types';
import { TProjectStore } from 'stores/projects/ProjectStore.types';

// The queue has one kind of op: "save the current project document". It is built from the store when it is sent,
// so a save always carries the latest edits, and any number of queued ops collapse into one.
export type TProjectSaveOp = 'save';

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
    if (status === undefined) return 'retry'; // network error or timeout: no response
    if (status === 409) return 'conflict';
    if (status === 408 || status === 429 || status >= 500) return 'retry';
    return 'fail'; // 400, 401, 403, 404, 422 ...: sending the same document again will not help
};

const sameInstant = (a: string, b: string) => new Date(a).getTime() === new Date(b).getTime();

const sendProjectSave = async (projectId: string, { get, set }: TProjectStoreAccess) => {
    if (get().id !== projectId) throw new ProjectChangedError();

    // Is the server copy the one we last saw? include_provenance=false keeps this request small.
    const { data: server } = await API.NeurosynthServices.ProjectsService.projectsIdGet(projectId, undefined, false);
    const heldUpdatedAt = get().updated_at;
    if (server.updated_at && heldUpdatedAt && !sameInstant(server.updated_at, heldUpdatedAt)) {
        throw new ProjectOutOfSyncError();
    }

    // Read the store only now, after the awaits above, so edits made while we were checking are included
    const latest = get();
    if (latest.id !== projectId) throw new ProjectChangedError();
    const update: INeurosynthProject = {
        name: latest.name,
        description: latest.description,
        public: latest.public,
        neurostore_studyset_id: latest.neurostore_studyset_id,
        neurostore_annotation_id: latest.neurostore_annotation_id,
        provenance: { ...latest.provenance },
    };

    const res = await API.NeurosynthServices.ProjectsService.projectsIdPut(projectId, true, update);

    // an edit made during the PUT is untouched by this: it only moves updated_at
    set({ updated_at: res.data.updated_at });

    // For now, updating the project public status will also update the public status of all meta-analyses in the project
    const queryClient = get().metadata.queryClient;
    if (queryClient) {
        queryClient.setQueryData(['projects', res.data.id], res);
        queryClient.invalidateQueries({ queryKey: ['projects'] });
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

const queues = new Map<string, SaveQueue<TProjectSaveOp>>();

/** One queue per project. Lives outside React and the store, so it survives re-renders and remounts. */
export const getProjectSaveQueue = (projectId: string, access: TProjectStoreAccess) => {
    let queue = queues.get(projectId);
    if (!queue) {
        queue = new SaveQueue<TProjectSaveOp>({
            send: () => sendProjectSave(projectId, access),
            coalesce: () => ['save'],
            classifyError: classifyProjectSaveError,
            onError: (error) => reportProjectSaveError(projectId, access, error),
        });
        // Warn before the tab closes whenever there is anything unsent, including while retrying or after a failure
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

/** Drops the queue, but only when it holds nothing: a queue with unsent edits must stay. */
export const disposeProjectSaveQueueIfIdle = (projectId: string | undefined) => {
    if (!projectId) return;
    const queue = queues.get(projectId);
    if (queue && queue.getSnapshot().status === 'idle') {
        queue.dispose();
        queues.delete(projectId);
    }
};

/** Drops every queue, unsent edits included. For tests and logout only. */
export const disposeAllProjectSaveQueues = () => {
    queues.forEach((queue) => queue.dispose());
    queues.clear();
};
