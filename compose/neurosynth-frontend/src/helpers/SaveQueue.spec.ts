import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SaveQueue, SaveQueueError, SaveQueueErrorClass } from 'helpers/SaveQueue';

const deferred = () => {
    let resolve!: () => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<void>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
};

describe('SaveQueue', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    const make = (
        send: (ops: string[]) => Promise<void>,
        extra: Partial<ConstructorParameters<typeof SaveQueue<string>>[0]> = {}
    ) => new SaveQueue<string>({ send, debounceMs: 2500, retryDelayMs: 2000, maxRetries: 3, ...extra });

    describe('debounce', () => {
        it('sends once, after the last edit', async () => {
            const send = vi.fn().mockResolvedValue(undefined);
            const q = make(send, { coalesce: (_p, op) => [op] });
            q.enqueue('a');
            await vi.advanceTimersByTimeAsync(2000);
            q.enqueue('b');
            await vi.advanceTimersByTimeAsync(2000);
            expect(send).not.toHaveBeenCalled();
            expect(q.getSnapshot().status).toBe('scheduled');

            await vi.advanceTimersByTimeAsync(500);
            expect(send).toHaveBeenCalledTimes(1);
            expect(send).toHaveBeenCalledWith(['b']);
            expect(q.getSnapshot()).toMatchObject({ status: 'idle', pendingCount: 0 });
        });

        it('appends ops when no coalesce function is given', async () => {
            const send = vi.fn().mockResolvedValue(undefined);
            const q = make(send);
            q.enqueue('a');
            q.enqueue('b');
            await q.flush();
            expect(send).toHaveBeenCalledWith(['a', 'b']);
        });
    });

    describe('flush', () => {
        it('sends immediately, cancels the debounce, and resolves after the send', async () => {
            const d = deferred();
            const send = vi.fn().mockReturnValue(d.promise);
            const q = make(send);
            q.enqueue('a');

            let done = false;
            const p = q.flush().then(() => {
                done = true;
            });
            await vi.advanceTimersByTimeAsync(0);
            expect(send).toHaveBeenCalledTimes(1);
            expect(done).toBe(false);

            d.resolve();
            await p;
            expect(done).toBe(true);

            await vi.advanceTimersByTimeAsync(10_000);
            expect(send).toHaveBeenCalledTimes(1);
        });

        it('resolves immediately when there is nothing to send', async () => {
            const send = vi.fn();
            const q = make(send);
            await expect(q.flush()).resolves.toBeUndefined();
            expect(send).not.toHaveBeenCalled();
        });

        it('shares one promise between concurrent calls', async () => {
            const d = deferred();
            const send = vi.fn().mockReturnValue(d.promise);
            const q = make(send);
            q.enqueue('a');
            const p1 = q.flush();
            const p2 = q.flush();
            expect(p1).toBe(p2);
            d.resolve();
            await p1;
            expect(send).toHaveBeenCalledTimes(1);
        });

        it('joins a flush that the debounce timer started', async () => {
            const d = deferred();
            const send = vi.fn().mockReturnValue(d.promise);
            const q = make(send);
            q.enqueue('a');
            await vi.advanceTimersByTimeAsync(2500);
            expect(q.getSnapshot().status).toBe('flushing');

            const p = q.flush();
            d.resolve();
            await p;
            expect(send).toHaveBeenCalledTimes(1);
        });
    });

    describe('single flight', () => {
        it('sends edits made during a send afterwards, in the same flush', async () => {
            const first = deferred();
            const send = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(undefined);
            const q = make(send);
            q.enqueue('a');
            const p = q.flush();
            await vi.advanceTimersByTimeAsync(0);

            q.enqueue('b');
            expect(q.getSnapshot().pendingCount).toBe(2);
            expect(send).toHaveBeenCalledTimes(1);

            first.resolve();
            await p;
            expect(send).toHaveBeenCalledTimes(2);
            expect(send).toHaveBeenNthCalledWith(1, ['a']);
            expect(send).toHaveBeenNthCalledWith(2, ['b']);
            expect(q.getSnapshot()).toMatchObject({ status: 'idle', pendingCount: 0 });
        });

        it('never runs two sends at once', async () => {
            let active = 0;
            let maxActive = 0;
            const send = vi.fn().mockImplementation(async () => {
                active += 1;
                maxActive = Math.max(maxActive, active);
                await new Promise((r) => setTimeout(r, 100));
                active -= 1;
            });
            const q = make(send);
            q.enqueue('a');
            const p = q.flush();
            await vi.advanceTimersByTimeAsync(50);
            q.enqueue('b');
            q.flush();
            await vi.advanceTimersByTimeAsync(1000);
            await p;
            expect(maxActive).toBe(1);
        });
    });

    describe('nextBatch', () => {
        it('sends the pending ops in the slices it picks, one after another, in one flush', async () => {
            const send = vi.fn().mockResolvedValue(undefined);
            const q = make(send, { nextBatch: (pending) => (pending[0] === 'x' ? 1 : pending.length) });
            q.enqueue('a');
            q.enqueue('x');
            q.enqueue('b');
            q.enqueue('c');
            await q.flush();
            expect(send.mock.calls).toEqual([[['a', 'x', 'b', 'c']]]);

            send.mockClear();
            q.enqueue('x');
            q.enqueue('b');
            await q.flush();
            expect(send.mock.calls).toEqual([[['x']], [['b']]]);
            expect(q.getSnapshot()).toMatchObject({ status: 'idle', pendingCount: 0 });
        });

        it('keeps sent slices saved and puts only the failed slice back, in front of the rest', async () => {
            const send = vi
                .fn()
                .mockResolvedValueOnce(undefined)
                .mockRejectedValueOnce(new Error('boom'))
                .mockResolvedValue(undefined);
            const q = make(send, { nextBatch: () => 1, classifyError: () => 'fail' });
            q.enqueue('a');
            q.enqueue('b');
            q.enqueue('c');
            await expect(q.flush()).rejects.toBeInstanceOf(SaveQueueError);
            expect(q.getSnapshot()).toMatchObject({ status: 'failed', pendingCount: 2 });

            await q.flush();
            expect(send.mock.calls.slice(2)).toEqual([[['b']], [['c']]]);
        });

        it('sends at least one op when it picks none', async () => {
            const send = vi.fn().mockResolvedValue(undefined);
            const q = make(send, { nextBatch: () => 0 });
            q.enqueue('a');
            q.enqueue('b');
            await q.flush();
            expect(send.mock.calls).toEqual([[['a']], [['b']]]);
        });
    });

    describe('errors and retries', () => {
        it('retries 3 times, 2 s apart, then fails and keeps the ops', async () => {
            const onError = vi.fn();
            const send = vi.fn().mockRejectedValue(new Error('network'));
            const q = make(send, { onError });
            q.enqueue('a');
            const p = q.flush();
            const assertion = expect(p).rejects.toMatchObject({ kind: 'failed' });

            await vi.advanceTimersByTimeAsync(0);
            expect(send).toHaveBeenCalledTimes(1);
            expect(q.getSnapshot().status).toBe('retrying');

            await vi.advanceTimersByTimeAsync(1999);
            expect(send).toHaveBeenCalledTimes(1);
            await vi.advanceTimersByTimeAsync(1);
            expect(send).toHaveBeenCalledTimes(2);

            await vi.advanceTimersByTimeAsync(2000);
            await vi.advanceTimersByTimeAsync(2000);
            await assertion;

            expect(send).toHaveBeenCalledTimes(4);
            expect(onError).toHaveBeenCalledTimes(1);
            expect(q.getSnapshot()).toMatchObject({ status: 'failed', pendingCount: 1 });
            expect(q.getSnapshot().error).toBeInstanceOf(SaveQueueError);
        });

        it('recovers if a retry succeeds', async () => {
            const send = vi.fn().mockRejectedValueOnce(new Error('blip')).mockResolvedValue(undefined);
            const q = make(send);
            q.enqueue('a');
            const p = q.flush();
            await vi.advanceTimersByTimeAsync(2000);
            await p;
            expect(send).toHaveBeenCalledTimes(2);
            expect(send).toHaveBeenLastCalledWith(['a']);
            expect(q.getSnapshot()).toMatchObject({ status: 'idle', pendingCount: 0 });
        });

        it('does not retry errors classified as fail', async () => {
            const send = vi.fn().mockRejectedValue(new Error('422'));
            const q = make(send, { classifyError: () => 'fail' });
            q.enqueue('a');
            await expect(q.flush()).rejects.toMatchObject({ kind: 'failed' });
            expect(send).toHaveBeenCalledTimes(1);
        });

        it('keeps failed ops in front of ops enqueued during the failed send', async () => {
            const d = deferred();
            const send = vi.fn().mockReturnValueOnce(d.promise).mockResolvedValue(undefined);
            const q = make(send, { classifyError: () => 'fail' });
            q.enqueue('a');
            const p = q.flush();
            const assertion = expect(p).rejects.toBeInstanceOf(SaveQueueError);
            await vi.advanceTimersByTimeAsync(0);
            q.enqueue('b');
            d.reject(new Error('boom'));
            await assertion;

            expect(q.getSnapshot().pendingCount).toBe(2);
            await q.flush();
            expect(send).toHaveBeenLastCalledWith(['a', 'b']);
        });

        it('retries a failed queue on the next edit', async () => {
            const send = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue(undefined);
            const q = make(send, { classifyError: () => 'fail' });
            q.enqueue('a');
            await expect(q.flush()).rejects.toBeInstanceOf(SaveQueueError);
            expect(q.getSnapshot().status).toBe('failed');

            q.enqueue('b');
            expect(q.getSnapshot().status).toBe('scheduled');
            await vi.advanceTimersByTimeAsync(2500);
            expect(send).toHaveBeenLastCalledWith(['a', 'b']);
            expect(q.getSnapshot().status).toBe('idle');
        });

        it('retries a failed queue on a manual flush', async () => {
            const send = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue(undefined);
            const q = make(send, { classifyError: () => 'fail' });
            q.enqueue('a');
            await expect(q.flush()).rejects.toBeInstanceOf(SaveQueueError);
            await expect(q.flush()).resolves.toBeUndefined();
            expect(send).toHaveBeenCalledTimes(2);
        });

        it('does not leak an unhandled rejection when the timer-started flush fails', async () => {
            const unhandled = vi.fn();
            process.on('unhandledRejection', unhandled);
            const send = vi.fn().mockRejectedValue(new Error('x'));
            const q = make(send, { classifyError: () => 'fail' });
            q.enqueue('a');
            await vi.advanceTimersByTimeAsync(2500);
            await vi.advanceTimersByTimeAsync(0);
            process.off('unhandledRejection', unhandled);
            expect(unhandled).not.toHaveBeenCalled();
            expect(q.getSnapshot().status).toBe('failed');
        });
    });

    describe('conflict', () => {
        const conflicting = (): SaveQueueErrorClass => 'conflict';

        it('stops the queue, keeps the ops, and rejects flushes until disposed', async () => {
            const onError = vi.fn();
            const send = vi.fn().mockRejectedValue(new Error('409'));
            const q = make(send, { classifyError: conflicting, onError });
            q.enqueue('a');
            await expect(q.flush()).rejects.toMatchObject({ kind: 'conflict' });
            expect(onError).toHaveBeenCalledTimes(1);
            expect(q.getSnapshot()).toMatchObject({ status: 'conflict', pendingCount: 1 });

            q.enqueue('b');
            await vi.advanceTimersByTimeAsync(10_000);
            expect(send).toHaveBeenCalledTimes(1);
            expect(q.getSnapshot()).toMatchObject({ status: 'conflict', pendingCount: 2 });
            await expect(q.flush()).rejects.toMatchObject({ kind: 'conflict' });
            expect(send).toHaveBeenCalledTimes(1);
        });
    });

    describe('subscribe', () => {
        it('notifies on change and keeps the snapshot stable between changes', async () => {
            const send = vi.fn().mockResolvedValue(undefined);
            const q = make(send);
            const listener = vi.fn();
            const unsubscribe = q.subscribe(listener);

            const before = q.getSnapshot();
            expect(q.getSnapshot()).toBe(before);

            q.enqueue('a');
            expect(listener).toHaveBeenCalled();
            expect(q.getSnapshot()).not.toBe(before);

            await q.flush();
            const calls = listener.mock.calls.length;
            unsubscribe();
            q.enqueue('b');
            expect(listener.mock.calls.length).toBe(calls);
        });
    });

    describe('dispose', () => {
        it('cancels timers and rejects a flush that is waiting to retry', async () => {
            const send = vi.fn().mockRejectedValue(new Error('x'));
            const q = make(send);
            q.enqueue('a');
            const p = q.flush();
            const assertion = expect(p).rejects.toMatchObject({ kind: 'disposed' });
            await vi.advanceTimersByTimeAsync(0);
            q.dispose();
            await assertion;
            await vi.advanceTimersByTimeAsync(10_000);
            expect(send).toHaveBeenCalledTimes(1);
        });

        it('ignores enqueue after dispose', async () => {
            const send = vi.fn();
            const q = make(send);
            q.dispose();
            q.enqueue('a');
            await vi.advanceTimersByTimeAsync(10_000);
            expect(send).not.toHaveBeenCalled();
        });
    });
});
