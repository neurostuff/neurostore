import { useQuery } from '@tanstack/react-query';
import { axiosInstance, neurosynthConfig } from 'api/api.state';
import { AxiosError } from 'axios';
import { IDecisionEdit, IDecisionEditInput } from './decisionEdits.helpers';

const MAX_BATCH = 500;
const PAGE_SIZE = 1000;

const url = (projectId: string) => `${neurosynthConfig.basePath}/projects/${projectId}/decision-edits`;

export const decisionEditsQueryKey = (projectId: string | undefined) => ['decision-edits', projectId] as const;

export const postDecisionEdits = (projectId: string, edits: IDecisionEditInput[]) =>
    axiosInstance.post<{ results: IDecisionEdit[] }>(url(projectId), { edits });

/** Every decision edit of a project, oldest first. Only its owner can read them. */
export const fetchDecisionEdits = async (projectId: string): Promise<IDecisionEdit[]> => {
    const out: IDecisionEdit[] = [];
    for (let page = 1; ; page++) {
        const res = await axiosInstance.get<{ results: IDecisionEdit[]; metadata: { total_count: number } }>(
            url(projectId),
            { params: { page, page_size: PAGE_SIZE } }
        );
        out.push(...res.data.results);
        if (res.data.results.length < PAGE_SIZE || out.length >= res.data.metadata.total_count) return out;
    }
};

export const useDecisionEdits = (projectId: string | undefined, enabled = true) =>
    useQuery({
        queryKey: decisionEditsQueryKey(projectId),
        queryFn: () => fetchDecisionEdits(projectId as string),
        enabled: !!projectId && enabled,
        staleTime: 30_000,
    });

interface IQueue {
    edits: IDecisionEditInput[];
    timer?: ReturnType<typeof setTimeout>;
    sending: boolean;
    onSent?: () => void;
}

const queues = new Map<string, IQueue>();

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A refused request (other than a timeout or rate limit) would be refused again. */
const worthRetrying = (error: unknown) => {
    const status = (error as AxiosError)?.response?.status;
    return status === undefined || status === 408 || status === 429 || status >= 500;
};

/**
 * Sends a project's queued edits, 500 at a time, retrying a batch that failed for a transient
 * reason. A batch that still fails is dropped: what the person did is in the board or the
 * annotation either way, and the tool keeps it on its next push, only without saying who or when.
 */
export const flushDecisionEdits = async (projectId: string, { retries = 3, retryMs = 2000 } = {}) => {
    const queue = queues.get(projectId);
    if (!queue || queue.sending || queue.edits.length === 0) return;
    queue.sending = true;
    try {
        while (queue.edits.length > 0) {
            const batch = queue.edits.slice(0, MAX_BATCH);
            let sent = false;
            for (let attempt = 0; attempt <= retries && !sent; attempt++) {
                try {
                    await postDecisionEdits(projectId, batch);
                    sent = true;
                } catch (error) {
                    if (!worthRetrying(error)) break;
                    if (attempt < retries) await wait(retryMs);
                }
            }
            queue.edits.splice(0, batch.length);
            if (sent) queue.onSent?.();
            else console.error(`Could not record ${batch.length} decision edit(s) for project ${projectId}`);
        }
    } finally {
        queue.sending = false;
    }
};

/**
 * Queues edits to send a moment later, so the edits of one save (the board's and the
 * annotation's) go in one request. The edits come from saves that already succeeded, so the
 * wait is short: a page closed in it loses the record, not the change.
 */
export const recordDecisionEdits = (
    projectId: string,
    edits: IDecisionEditInput[],
    { delayMs = 250, onSent }: { delayMs?: number; onSent?: () => void } = {}
) => {
    if (edits.length === 0) return;
    const queue = queues.get(projectId) ?? { edits: [], sending: false };
    queues.set(projectId, queue);
    queue.edits.push(...edits);
    if (onSent) queue.onSent = onSent;
    if (queue.timer) clearTimeout(queue.timer);
    queue.timer = setTimeout(() => void flushDecisionEdits(projectId), delayMs);
};

/** Sends every project's queued edits now (when the page is being hidden or closed). */
export const flushAllDecisionEdits = () => {
    queues.forEach((queue, projectId) => {
        if (queue.timer) clearTimeout(queue.timer);
        queue.timer = undefined;
        void flushDecisionEdits(projectId, { retries: 0 });
    });
};

/** Drops every queue, unsent edits included. For tests. */
export const resetDecisionEditQueues = () => {
    queues.forEach((queue) => queue.timer && clearTimeout(queue.timer));
    queues.clear();
    pendingNotes.clear();
};

/**
 * Notes supplied by an inline Override action in the Review tab, keyed by decision-edit key
 * (`study:<pmid|stubId>` or `analysis:<id>:<col>` / `analysis-name:<pmid>:<name>:<col>`).
 * DecisionEditRecorder consumes them once the underlying board or annotation save succeeds, so the
 * single recorded edit carries the user's note without double-posting.
 */
const pendingNotes = new Map<string, string>();

export const setPendingDecisionNote = (keys: string[], note: string | null | undefined) => {
    const trimmed = note?.trim();
    if (!trimmed) return;
    for (const key of keys) pendingNotes.set(key, trimmed);
};

export const consumePendingDecisionNote = (keys: string[]): string | undefined => {
    let found: string | undefined;
    for (const key of keys) {
        if (!found && pendingNotes.has(key)) found = pendingNotes.get(key);
        pendingNotes.delete(key);
    }
    return found;
};
