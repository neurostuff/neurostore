import { describe, expect, it } from 'vitest';
import { ICurationStubStudy } from 'pages/Curation/Curation.types';
import { coalesce, nextBatch, TSaveOp, TStubOp, toChangeset } from 'stores/projects/ProjectStore.saveOps';

const stub = (id: string) => ({ id, title: `title ${id}` }) as ICurationStubStudy;

const settings: TSaveOp = { kind: 'settings' };
const remove = (id: string): TStubOp => ({ kind: 'remove', id });
const add = (id: string, index?: number): TStubOp => ({ kind: 'add', stub: stub(id), columnId: 'c1', index });
const update = (id: string, fields: Partial<ICurationStubStudy>): TStubOp => ({ kind: 'update', id, fields });
const move = (id: string, index: number): TStubOp => ({ kind: 'move', id, columnId: 'c2', index });

describe('coalesce', () => {
    it('drops a settings op that follows a pending settings op', () => {
        expect(coalesce([settings], settings)).toEqual([settings]);
    });

    it('keeps a settings op when other ops sit after the pending one', () => {
        expect(coalesce([settings, remove('a')], settings)).toEqual([settings, remove('a'), settings]);
    });

    it('merges an update into an earlier update of the same stub, later keys winning', () => {
        const pending = [update('a', { title: 'x', authors: 'y' }), move('b', 0)];
        expect(coalesce(pending, update('a', { title: 'z' }))).toEqual([
            update('a', { title: 'z', authors: 'y' }),
            move('b', 0),
        ]);
    });

    it('does not merge an update across a remove or add of the same stub', () => {
        expect(coalesce([update('a', { title: 'x' }), remove('a')], update('a', { title: 'z' }))).toEqual([
            update('a', { title: 'x' }),
            remove('a'),
            update('a', { title: 'z' }),
        ]);
        expect(coalesce([update('a', { title: 'x' }), add('a')], update('a', { title: 'z' }))).toEqual([
            update('a', { title: 'x' }),
            add('a'),
            update('a', { title: 'z' }),
        ]);
    });

    it('does not merge an update across a settings op, which may add the tag it uses', () => {
        expect(coalesce([update('a', { title: 'x' }), settings], update('a', { title: 'z' }))).toEqual([
            update('a', { title: 'x' }),
            settings,
            update('a', { title: 'z' }),
        ]);
    });

    it('does not merge updates of different stubs', () => {
        expect(coalesce([update('a', { title: 'x' })], update('b', { title: 'z' }))).toEqual([
            update('a', { title: 'x' }),
            update('b', { title: 'z' }),
        ]);
    });

    it('appends a move after a pending update of the same stub', () => {
        expect(coalesce([update('a', { title: 'x' })], move('a', 1))).toEqual([
            update('a', { title: 'x' }),
            move('a', 1),
        ]);
    });

    it('does not merge an update into a pending move of the same stub', () => {
        expect(coalesce([move('a', 1)], update('a', { title: 'x' }))).toEqual([
            move('a', 1),
            update('a', { title: 'x' }),
        ]);
    });

    it('never merges moves', () => {
        expect(coalesce([move('a', 0)], move('a', 3))).toEqual([move('a', 0), move('a', 3)]);
    });
});

describe('nextBatch', () => {
    it('sends a leading settings op on its own', () => {
        expect(nextBatch([settings, settings, remove('a')])).toBe(1);
    });

    it('takes the run whose kinds go remove, add, update, move without going back', () => {
        expect(nextBatch([remove('a'), add('b'), add('c'), update('b', {}), move('c', 0), move('b', 1)])).toBe(6);
    });

    it('stops where a kind goes back in that order', () => {
        expect(nextBatch([add('a'), move('a', 0), update('a', {}), move('a', 1)])).toBe(2);
        expect(nextBatch([update('a', {}), add('b')])).toBe(1);
    });

    it('stops before a settings op', () => {
        expect(nextBatch([remove('a'), remove('b'), settings, remove('c')])).toBe(2);
    });

    it('holds at most 15,000 ops', () => {
        const adds = Array.from({ length: 15_001 }, (_, i) => add(`s${i}`, i));
        expect(nextBatch(adds)).toBe(15_000);
        expect(nextBatch(adds.slice(15_000))).toBe(1);
    });
});

describe('toChangeset', () => {
    it('builds the request body, leaving out empty kinds', () => {
        expect(toChangeset([remove('a'), add('b', 0), add('c'), move('b', 2)], '2026-12-04T10:00:00Z')).toEqual({
            updated_at: '2026-12-04T10:00:00Z',
            remove: ['a'],
            add: [
                { stub: { id: 'b', title: 'title b' }, column_id: 'c1', index: 0 },
                { stub: { id: 'c', title: 'title c' }, column_id: 'c1' },
            ],
            move: [{ id: 'b', column_id: 'c2', index: 2 }],
        });
    });

    it('puts each update as the stub id plus its changed keys', () => {
        expect(toChangeset([update('a', { exclusionTag: 'dup', tags: [] })], '2026-12-04T10:00:00Z')).toEqual({
            updated_at: '2026-12-04T10:00:00Z',
            update: [{ id: 'a', exclusionTag: 'dup', tags: [] }],
        });
    });

    it('leaves index out of an add that has none', () => {
        expect(toChangeset([add('c')], '2026-12-04T10:00:00Z').add).toStrictEqual([
            { stub: { id: 'c', title: 'title c' }, column_id: 'c1' },
        ]);
    });

    it('puts nothing in move for ops that are not moves', () => {
        expect(toChangeset([remove('a'), update('b', { title: 'x' })], '2026-12-04T10:00:00Z')).toStrictEqual({
            updated_at: '2026-12-04T10:00:00Z',
            remove: ['a'],
            update: [{ id: 'b', title: 'x' }],
        });
    });
});
