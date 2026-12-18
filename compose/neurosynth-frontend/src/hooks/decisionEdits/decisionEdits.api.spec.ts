import { vi } from 'vitest';
import { IDecisionEditInput } from './decisionEdits.helpers';

const edit = (n: number): IDecisionEditInput => ({
    kind: 'analysis',
    item: { analysis_id: `a${n}`, column: 'included' },
    before: { included: true },
    after: { included: false },
});

const refused = (status?: number) => Object.assign(new Error('failed'), status ? { response: { status } } : {});

describe('decision edits api', () => {
    let post: ReturnType<typeof vi.spyOn>;
    let get: ReturnType<typeof vi.spyOn>;
    let api: typeof import('./decisionEdits.api');

    beforeEach(async () => {
        vi.useFakeTimers();
        vi.resetModules();
        const { axiosInstance } = await import('api/api.state');
        post = vi.spyOn(axiosInstance, 'post').mockResolvedValue({ data: { results: [] } });
        get = vi.spyOn(axiosInstance, 'get');
        api = await import('./decisionEdits.api');
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('sends a burst of edits in one request, a moment later', async () => {
        const onSent = vi.fn();
        api.recordDecisionEdits('p1', [edit(1)], { onSent });
        api.recordDecisionEdits('p1', [edit(2), edit(3)], { onSent });
        expect(post).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(1000);

        expect(post).toHaveBeenCalledTimes(1);
        expect(post.mock.calls[0][0]).toMatch(/\/projects\/p1\/decision-edits$/);
        expect(post.mock.calls[0][1]).toEqual({ edits: [edit(1), edit(2), edit(3)] });
        expect(onSent).toHaveBeenCalledTimes(1);
    });

    it('sends what is queued at once when the page is hidden', async () => {
        api.recordDecisionEdits('p1', [edit(1)]);
        api.recordDecisionEdits('p2', [edit(2)]);

        api.flushAllDecisionEdits();
        await vi.advanceTimersByTimeAsync(0);

        expect(post).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(5000);
        expect(post).toHaveBeenCalledTimes(2);
    });

    it('sends nothing for no edits', async () => {
        api.recordDecisionEdits('p1', []);
        await vi.advanceTimersByTimeAsync(5000);
        expect(post).not.toHaveBeenCalled();
    });

    it('splits more than 500 edits into batches', async () => {
        api.recordDecisionEdits(
            'p1',
            Array.from({ length: 1201 }, (_, i) => edit(i))
        );
        await vi.advanceTimersByTimeAsync(1000);

        expect(post.mock.calls.map((call: unknown[]) => (call[1] as { edits: unknown[] }).edits.length)).toEqual([
            500, 500, 201,
        ]);
    });

    it('retries a batch that failed for a passing reason', async () => {
        post.mockRejectedValueOnce(refused(503)).mockRejectedValueOnce(refused());
        const onSent = vi.fn();
        api.recordDecisionEdits('p1', [edit(1)], { onSent });

        await vi.advanceTimersByTimeAsync(1000 + 2000 + 2000);

        expect(post).toHaveBeenCalledTimes(3);
        expect(onSent).toHaveBeenCalledTimes(1);
    });

    it('drops a batch the server refuses, without retrying', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        post.mockRejectedValueOnce(refused(422));
        const onSent = vi.fn();
        api.recordDecisionEdits('p1', [edit(1)], { onSent });

        await vi.advanceTimersByTimeAsync(10_000);

        expect(post).toHaveBeenCalledTimes(1);
        expect(onSent).not.toHaveBeenCalled();
        expect(error).toHaveBeenCalledWith(expect.stringContaining('1 decision edit(s)'));

        api.recordDecisionEdits('p1', [edit(2)], { onSent });
        await vi.advanceTimersByTimeAsync(1000);
        expect(post.mock.calls[1][1]).toEqual({ edits: [edit(2)] });
    });

    it('keeps each project in its own queue', async () => {
        api.recordDecisionEdits('p1', [edit(1)]);
        api.recordDecisionEdits('p2', [edit(2)]);
        await vi.advanceTimersByTimeAsync(1000);

        expect(post.mock.calls.map((call: unknown[]) => [String(call[0]).split('/').at(-2), call[1]])).toEqual([
            ['p1', { edits: [edit(1)] }],
            ['p2', { edits: [edit(2)] }],
        ]);
    });

    it('reads every page of a project’s edits', async () => {
        const page = (n: number, from: number) =>
            Array.from({ length: n }, (_, i) => ({ ...edit(from + i), id: from + i }));
        get.mockResolvedValueOnce({
            data: { results: page(1000, 0), metadata: { total_count: 1003 } },
        }).mockResolvedValueOnce({ data: { results: page(3, 1000), metadata: { total_count: 1003 } } });

        const edits = await api.fetchDecisionEdits('p1');

        expect(edits).toHaveLength(1003);
        expect(get.mock.calls.map((call: unknown[]) => call[1])).toEqual([
            { params: { page: 1, page_size: 1000 } },
            { params: { page: 2, page_size: 1000 } },
        ]);
    });
});
