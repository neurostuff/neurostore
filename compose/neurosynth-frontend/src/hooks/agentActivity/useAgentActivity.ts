import { useQuery } from '@tanstack/react-query';
import { axiosInstance, neurostoreConfig, neurosynthConfig } from 'api/api.state';

/** What a client declared about itself (Neurostore-Agent / Neurostore-Tool); never verified. */
export interface IAgentDeclared {
    name: string;
    version?: string | null;
    commit?: string | null;
}

/** One write, as a summary shows it. `channel` is verified from the token. */
export interface IAgentActivityEntry {
    at: string | null;
    channel: 'agent-app' | 'on-behalf-of' | 'api-key';
    agent: IAgentDeclared | null;
    tool: IAgentDeclared | null;
    push_id: string | null;
}

export interface IAgentActivitySummary {
    record_type: string;
    record_id: string;
    writes: number;
    pushes: number;
    first: IAgentActivityEntry;
    last: IAgentActivityEntry;
}

export interface IAgentActivity extends IAgentActivityEntry {
    id: number;
    method: string;
    path: string;
    status: number;
    record_type: string | null;
    record_id: string | null;
}

type Service = 'compose' | 'store';

const base = (service: Service) =>
    service === 'compose' ? neurosynthConfig.basePath : `${neurostoreConfig.basePath}`.replace(/\/$/, '');
// Store's routes end in a slash, Compose's do not.
const route = (service: Service, path: string) => `${base(service)}/${path}${service === 'store' ? '/' : ''}`;
const repeat = { paramsSerializer: { indexes: null } } as const;

const fetchSummaries = async (recordType: string, ids: string[]) => {
    const res = await axiosInstance.get<{ results: IAgentActivitySummary[] }>(
        route('compose', 'agent-activity-summaries'),
        { params: { record_type: recordType, record_id: ids }, ...repeat }
    );
    return res.data.results;
};

/** When agents wrote one Compose record; undefined while loading, null if no agent wrote it. */
export const useAgentActivitySummary = (recordType: string, id: string | undefined, enabled = true) =>
    useQuery({
        queryKey: ['agent-activity-summary', recordType, id],
        queryFn: async () => (await fetchSummaries(recordType, [id as string]))[0] ?? null,
        enabled: !!id && enabled,
        staleTime: 60_000,
    });

/** For a list: one request for every record on the page, by record id. */
export const useAgentActivitySummaries = (recordType: string, ids: string[]) =>
    useQuery({
        queryKey: ['agent-activity-summaries', recordType, ids.join(',')],
        queryFn: async () => {
            const summaries = await fetchSummaries(recordType, ids.slice(0, 100));
            return new Map(summaries.map((summary) => [summary.record_id, summary]));
        },
        enabled: ids.length > 0,
        staleTime: 60_000,
    });

export interface IAgentPush {
    pushId: string | null;
    at: string | null;
    agent: IAgentDeclared | null;
    tool: IAgentDeclared | null;
    channel: IAgentActivityEntry['channel'];
    writes: { compose: number; store: number };
}

const listActivity = async (service: Service, params: Record<string, string | string[]>) => {
    const res = await axiosInstance.get<{ results: IAgentActivity[] }>(route(service, 'agent-activity'), {
        params: { page_size: '500', ...params },
        ...repeat,
    });
    return res.data.results;
};

/**
 * The owner's agent pushes to a project, newest first: each write to the project, grouped by the
 * push it was part of, with how many writes that push made in Compose and in NeuroStore.
 */
export const useProjectAgentPushes = (projectId: string | undefined, enabled: boolean) =>
    useQuery({
        queryKey: ['agent-activity-pushes', projectId],
        enabled: !!projectId && enabled,
        queryFn: async (): Promise<IAgentPush[]> => {
            const rows = await listActivity('compose', { record_type: 'projects', record_id: projectId as string });
            const pushes = new Map<string, IAgentPush>();
            for (const row of rows) {
                const key = row.push_id ?? `write-${row.id}`;
                if (!pushes.has(key)) {
                    pushes.set(key, {
                        pushId: row.push_id,
                        at: row.at,
                        agent: row.agent,
                        tool: row.tool,
                        channel: row.channel,
                        writes: { compose: 1, store: 0 },
                    });
                }
            }
            await Promise.all(
                [...pushes.values()]
                    .filter((push) => push.pushId)
                    .map(async (push) => {
                        const [compose, store] = await Promise.all([
                            listActivity('compose', { push_id: push.pushId as string }),
                            listActivity('store', { push_id: push.pushId as string }).catch(() => []),
                        ]);
                        push.writes = { compose: compose.length, store: store.length };
                    })
            );
            return [...pushes.values()];
        },
    });
