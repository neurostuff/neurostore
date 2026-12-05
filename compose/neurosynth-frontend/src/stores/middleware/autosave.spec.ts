import { describe, expect, it, vi } from 'vitest';
import { create } from 'zustand';
import { autosave } from 'stores/middleware/autosave';

type TStore = {
    value: number;
    setValue: (v: number) => void;
    bump: () => void;
    load: (v: number) => void;
    boom: () => void;
};

const makeStore = (onSave = vi.fn()) => {
    const useStore = create<TStore>()(
        autosave(
            (set, get) => ({
                value: 0,
                setValue: (v) => set({ value: v }),
                bump: () => get().setValue(get().value + 1),
                load: (v) => set({ value: v }),
                boom: () => {
                    throw new Error('boom');
                },
            }),
            { actions: ['setValue', 'bump', 'boom'], onSave }
        )
    );
    return { useStore, onSave };
};

describe('autosave middleware', () => {
    it('calls onSave after a listed action, once the state has changed', () => {
        const seen: number[] = [];
        const { useStore, onSave } = makeStore(vi.fn(({ get }) => seen.push(get().value)));
        useStore.getState().setValue(5);
        expect(onSave).toHaveBeenCalledTimes(1);
        expect(seen).toEqual([5]);
    });

    it('does not call onSave for actions that are not listed', () => {
        const { useStore, onSave } = makeStore();
        useStore.getState().load(3);
        expect(useStore.getState().value).toBe(3);
        expect(onSave).not.toHaveBeenCalled();
    });

    it('wraps actions that other actions call through get()', () => {
        const { useStore, onSave } = makeStore();
        useStore.getState().bump(); // bump and the setValue it calls are both listed
        expect(useStore.getState().value).toBe(1);
        expect(onSave).toHaveBeenCalledTimes(2);
    });

    it('does not save when the action throws', () => {
        const { useStore, onSave } = makeStore();
        expect(() => useStore.getState().boom()).toThrow('boom');
        expect(onSave).not.toHaveBeenCalled();
    });

    it('rejects a listed name that is not an action', () => {
        expect(() =>
            create<{ n: number }>()(
                autosave(() => ({ n: 1 }), { actions: ['n'], onSave: vi.fn() })
            )
        ).toThrow(/not an action/);
    });
});
