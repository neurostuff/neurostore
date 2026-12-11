import { createContext, useContext } from 'react';

export interface IEditLock {
    managed: boolean;
    locked: boolean;
    setUnlocked: (unlocked: boolean) => void;
}

export const EditLockContext = createContext<IEditLock>({ managed: false, locked: false, setUnlocked: () => {} });

/** Whether this part of a Synthesizer project is read-only right now (always unlocked elsewhere). */
export const useEditLock = () => useContext(EditLockContext);

export const editUnlockedStorageKey = (projectId: string | undefined) => `synthesizer-edit-unlocked:${projectId}`;

export const isSynthesizerOrigin = (origin: { source?: string } | undefined | null) => origin?.source === 'synthesizer';
