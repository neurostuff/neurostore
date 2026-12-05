import { StateCreator } from 'zustand';

type Fn = (...args: unknown[]) => unknown;

export type AutosaveOptions<TState, TActionName extends keyof TState> = {
    /** The actions that change saved data. After each of these runs, `onSave` is called. */
    actions: readonly TActionName[];
    /** Typically enqueues a save. Not called for actions that throw. */
    onSave: (api: { get: () => TState; set: (partial: Partial<TState>) => void }) => void;
};

/**
 * zustand middleware: wraps the listed actions so that a save is requested after each one, instead of every
 * action calling the save function itself. Actions not in the list (loading, clearing, metadata) never save.
 */
export const autosave =
    <TState extends object, TActionName extends keyof TState>(
        config: StateCreator<TState, [], []>,
        options: AutosaveOptions<TState, TActionName>
    ): StateCreator<TState, [], []> =>
    (set, get, api) => {
        const state = config(set, get, api);
        const wrapped = { ...state };

        for (const name of options.actions) {
            const original = state[name];
            if (typeof original !== 'function') {
                throw new Error(`autosave: "${String(name)}" is not an action`);
            }
            (wrapped as Record<keyof TState, unknown>)[name] = (...args: unknown[]) => {
                const result = (original as Fn)(...args);
                options.onSave({ get, set: set as (partial: Partial<TState>) => void });
                return result;
            };
        }

        return wrapped;
    };
