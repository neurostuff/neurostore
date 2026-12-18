import { CurationChangeset } from 'neurosynth-compose-typescript-sdk';
import { ICurationStubStudy } from 'pages/Curation/Curation.types';

/**
 * One change waiting to be saved. Stub ops are sent as a curation-stubs changeset; `settings` is sent as a PUT
 * of the project's current state, read from the store at send time.
 */
export type TSaveOp =
    | { kind: 'settings' }
    | { kind: 'remove'; id: string }
    | { kind: 'add'; stub: ICurationStubStudy; columnId: string; index?: number }
    | { kind: 'update'; id: string; fields: Partial<ICurationStubStudy> }
    | { kind: 'move'; id: string; columnId: string; index: number };

export const MAX_OPS_PER_CHANGESET = 15_000;

const SERVER_APPLY_ORDER = { remove: 0, add: 1, update: 2, move: 3 } as const;

const opStubId = (op: TSaveOp) => {
    if (op.kind === 'settings') return undefined;
    return op.kind === 'add' ? op.stub.id : op.id;
};

/** Changes `pending` in place and returns it. */
export const coalesce = (pending: TSaveOp[], incoming: TSaveOp): TSaveOp[] => {
    if (incoming.kind === 'settings' && pending[pending.length - 1]?.kind === 'settings') return pending;

    if (incoming.kind === 'update') {
        for (let i = pending.length - 1; i >= 0; i--) {
            const op = pending[i];
            if (op.kind === 'settings') break;
            if (opStubId(op) !== incoming.id) continue;
            if (op.kind === 'remove' || op.kind === 'add') break;
            if (op.kind === 'update') {
                pending[i] = { ...op, fields: { ...op.fields, ...incoming.fields } };
                return pending;
            }
        }
    }

    pending.push(incoming);
    return pending;
};

export const nextBatch = (pending: TSaveOp[]): number => {
    if (pending[0]?.kind === 'settings') return 1;

    let size = 0;
    let rank = 0;
    for (const op of pending) {
        if (op.kind === 'settings' || SERVER_APPLY_ORDER[op.kind] < rank || size === MAX_OPS_PER_CHANGESET) break;
        rank = SERVER_APPLY_ORDER[op.kind];
        size += 1;
    }
    return size;
};

/** Settings ops are not part of a changeset and are skipped. */
export const toChangeset = (ops: TSaveOp[], updatedAt: string | null): CurationChangeset => {
    const changeset: CurationChangeset = { updated_at: updatedAt };
    const remove: NonNullable<CurationChangeset['remove']> = [];
    const add: NonNullable<CurationChangeset['add']> = [];
    const update: NonNullable<CurationChangeset['update']> = [];
    const move: NonNullable<CurationChangeset['move']> = [];

    for (const op of ops) {
        if (op.kind === 'remove') remove.push(op.id);
        else if (op.kind === 'add')
            add.push({ stub: op.stub, column_id: op.columnId, ...(op.index === undefined ? {} : { index: op.index }) });
        else if (op.kind === 'update') update.push({ ...op.fields, id: op.id });
        else if (op.kind === 'move') move.push({ id: op.id, column_id: op.columnId, index: op.index });
    }

    if (remove.length) changeset.remove = remove;
    if (add.length) changeset.add = add;
    if (update.length) changeset.update = update;
    if (move.length) changeset.move = move;
    return changeset;
};
