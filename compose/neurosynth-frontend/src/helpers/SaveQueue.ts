/**
 * A debounced, single-flight save queue. It knows nothing about React, zustand or projects:
 * callers inject how a batch is sent and how an error is classified.
 *
 * - `enqueue(op)` adds an op and (re)starts the debounce timer.
 * - `flush()` sends everything now and returns a promise that resolves once the queue is empty. Concurrent calls
 *   share one promise. It rejects with a SaveQueueError if the queue cannot be emptied.
 * - Only one send is in flight at a time. Ops enqueued during a send are sent afterwards, in the same flush.
 * - `nextBatch` can cut the pending ops into several sends, made one after another in the same flush.
 * - A failed batch is never dropped: it is put back in front of newer ops, and the next edit or flush retries it.
 */

export type SaveQueueStatus = 'idle' | 'scheduled' | 'flushing' | 'retrying' | 'failed' | 'conflict';

export type SaveQueueErrorKind = 'failed' | 'conflict' | 'disposed';

export type SaveQueueErrorClass = 'retry' | 'fail' | 'conflict';

export class SaveQueueError extends Error {
    constructor(
        public readonly kind: SaveQueueErrorKind,
        public readonly cause?: unknown
    ) {
        super(`Save queue ${kind}`);
        this.name = 'SaveQueueError';
    }
}

export interface SaveQueueSnapshot {
    status: SaveQueueStatus;
    /** ops waiting or being sent. 0 when idle */
    pendingCount: number;
    /** the last failure while status is `failed` or `conflict` */
    error: SaveQueueError | undefined;
}

export interface SaveQueueOptions<TOp> {
    /** Send a batch. Must reject on failure. A resolved promise means the batch is saved. */
    send: (ops: TOp[]) => Promise<void>;
    /** Merge an incoming op into the pending ops. It may change `pending` in place. Defaults to appending. */
    coalesce?: (pending: TOp[], incoming: TOp) => TOp[];
    /** How many ops from the front of the pending ops go in the next send. Defaults to all of them. */
    nextBatch?: (pending: TOp[]) => number;
    /** Decide what a rejected send means. Defaults to `retry`. */
    classifyError?: (error: unknown) => SaveQueueErrorClass;
    /** Called once each time the queue enters `failed` or `conflict`. */
    onError?: (error: SaveQueueError) => void;
    debounceMs?: number;
    /** Retries after the first attempt, for errors classified `retry`. */
    maxRetries?: number;
    retryDelayMs?: number;
}

export class SaveQueue<TOp> {
    private readonly send: (ops: TOp[]) => Promise<void>;
    private readonly coalesce: (pending: TOp[], incoming: TOp) => TOp[];
    private readonly nextBatch: (pending: TOp[]) => number;
    private readonly classifyError: (error: unknown) => SaveQueueErrorClass;
    private readonly onError: ((error: SaveQueueError) => void) | undefined;
    private readonly debounceMs: number;
    private readonly maxRetries: number;
    private readonly retryDelayMs: number;

    private pending: TOp[] = [];
    private inFlight: TOp[] = [];
    private status: SaveQueueStatus = 'idle';
    private error: SaveQueueError | undefined;
    private debounceTimer: ReturnType<typeof setTimeout> | undefined;
    private retryTimer: ReturnType<typeof setTimeout> | undefined;
    private cancelRetryWait: (() => void) | undefined;
    private flushPromise: Promise<void> | undefined;
    private disposed = false;
    private listeners = new Set<() => void>();
    private snapshot: SaveQueueSnapshot = { status: 'idle', pendingCount: 0, error: undefined };

    constructor(options: SaveQueueOptions<TOp>) {
        this.send = options.send;
        this.coalesce = options.coalesce ?? ((pending, incoming) => [...pending, incoming]);
        this.nextBatch = options.nextBatch ?? ((pending) => pending.length);
        this.classifyError = options.classifyError ?? (() => 'retry');
        this.onError = options.onError;
        this.debounceMs = options.debounceMs ?? 2500;
        this.maxRetries = options.maxRetries ?? 3;
        this.retryDelayMs = options.retryDelayMs ?? 2000;
    }

    // useSyncExternalStore-compatible: getSnapshot returns the same object until something changes
    getSnapshot = (): SaveQueueSnapshot => this.snapshot;

    subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    };

    enqueue(op: TOp): void {
        if (this.disposed) return;
        this.pending = this.coalesce(this.pending, op);

        if (this.status === 'conflict') {
            this.publish();
            return;
        }

        if (this.flushPromise) {
            this.publish();
            return;
        }

        this.status = 'scheduled';
        this.error = undefined;
        this.restartDebounce();
        this.publish();
    }

    flush(): Promise<void> {
        if (this.disposed) return Promise.reject(new SaveQueueError('disposed'));
        if (this.flushPromise) return this.flushPromise;
        if (this.status === 'conflict') return Promise.reject(this.error ?? new SaveQueueError('conflict'));
        if (this.pending.length === 0) return Promise.resolve();

        this.clearDebounce();
        this.flushPromise = this.run().finally(() => {
            this.flushPromise = undefined;
        });
        return this.flushPromise;
    }

    /** Stop timers and reject any waiting flush. Pending ops are discarded. */
    dispose(): void {
        this.disposed = true;
        this.clearDebounce();
        this.cancelRetryWait?.();
        this.pending = [];
        this.inFlight = [];
        this.status = 'idle';
        this.error = undefined;
        this.publish();
        this.listeners.clear();
    }

    private restartDebounce() {
        this.clearDebounce();
        this.debounceTimer = setTimeout(() => {
            this.debounceTimer = undefined;
            this.flush().catch(() => undefined);
        }, this.debounceMs);
    }

    private clearDebounce() {
        if (this.debounceTimer !== undefined) {
            clearTimeout(this.debounceTimer);
            this.debounceTimer = undefined;
        }
    }

    private async run(): Promise<void> {
        while (this.pending.length > 0) {
            const size = Math.max(1, this.nextBatch(this.pending));
            this.inFlight = this.pending.slice(0, size);
            this.pending = this.pending.slice(size);
            this.error = undefined;
            this.setStatus('flushing');

            let retries = 0;
            for (;;) {
                try {
                    await this.send(this.inFlight);
                    this.inFlight = [];
                    break;
                } catch (e) {
                    if (this.disposed) throw new SaveQueueError('disposed', e);

                    const errorClass = this.classifyError(e);
                    if (errorClass === 'retry' && retries < this.maxRetries) {
                        retries += 1;
                        this.setStatus('retrying');
                        await this.waitForRetry();
                        this.setStatus('flushing');
                        continue;
                    }

                    this.restoreInFlight();
                    const error = new SaveQueueError(errorClass === 'conflict' ? 'conflict' : 'failed', e);
                    this.error = error;
                    this.status = error.kind === 'conflict' ? 'conflict' : 'failed';
                    this.publish();
                    this.onError?.(error);
                    throw error;
                }
            }
        }
        this.setStatus('idle');
    }

    private restoreInFlight() {
        const failed = this.inFlight;
        const newer = this.pending;
        this.inFlight = [];
        this.pending = [];
        for (const op of failed) this.pending = this.coalesce(this.pending, op);
        for (const op of newer) this.pending = this.coalesce(this.pending, op);
    }

    private waitForRetry(): Promise<void> {
        return new Promise<void>((resolve, reject) => {
            this.cancelRetryWait = () => {
                if (this.retryTimer !== undefined) clearTimeout(this.retryTimer);
                this.retryTimer = undefined;
                this.cancelRetryWait = undefined;
                reject(new SaveQueueError('disposed'));
            };
            this.retryTimer = setTimeout(() => {
                this.retryTimer = undefined;
                this.cancelRetryWait = undefined;
                resolve();
            }, this.retryDelayMs);
        });
    }

    private setStatus(status: SaveQueueStatus) {
        this.status = status;
        this.publish();
    }

    private publish() {
        const next: SaveQueueSnapshot = {
            status: this.status,
            pendingCount: this.pending.length + this.inFlight.length,
            error: this.error,
        };
        const prev = this.snapshot;
        if (prev.status === next.status && prev.pendingCount === next.pendingCount && prev.error === next.error) return;
        this.snapshot = next;
        this.listeners.forEach((listener) => listener());
    }
}
