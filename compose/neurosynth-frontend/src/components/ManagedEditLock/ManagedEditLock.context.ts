import { IProjectManaged, IProjectOrigin, ManagedPart } from 'hooks/projects/Project.types';
import { createContext, useContext } from 'react';

export interface IEditLock {
    managed: boolean;
    locked: boolean;
    area?: string;
    toolLabel?: string;
    keeps?: boolean;
    learns?: boolean;
    setUnlocked: (unlocked: boolean) => void;
}

export const EditLockContext = createContext<IEditLock>({ managed: false, locked: false, setUnlocked: () => {} });

export const useEditLock = () => useContext(EditLockContext);

export const editUnlockedStorageKey = (projectId: string | undefined) => `managed-edit-unlocked:${projectId}`;

export const isSynthesizerOrigin = (origin: { source?: string } | undefined | null) => origin?.source === 'synthesizer';

const managerOfPushBeforeManaged = (origin: IProjectOrigin | undefined | null) =>
    isSynthesizerOrigin(origin) ? 'synthesizer' : undefined;

export const managerOf = (
    part: ManagedPart,
    managed: IProjectManaged | undefined | null,
    origin: IProjectOrigin | undefined | null
): string | undefined => {
    if (managed?.by && Array.isArray(managed.parts)) {
        return managed.parts.includes(part) ? managed.by : undefined;
    }
    return managerOfPushBeforeManaged(origin);
};
