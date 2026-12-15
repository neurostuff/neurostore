import { IProjectManaged, IProjectOrigin, ManagedPart } from 'hooks/projects/Project.types';
import { createContext, useContext } from 'react';

export interface IEditLock {
    managed: boolean;
    locked: boolean;
    /** The tool that will replace this part on its next push, as the registry labels it. */
    by?: string;
    /** The tool keeps a person's edits on its next push (neurostore ADR 0026), so there is no lock. */
    keeps?: boolean;
    /** The tool learns from edits to this part: curation and the annotation, not the studyset. */
    learns?: boolean;
    setUnlocked: (unlocked: boolean) => void;
}

export const EditLockContext = createContext<IEditLock>({ managed: false, locked: false, setUnlocked: () => {} });

/** Whether this part of a tool-managed project is read-only right now (always unlocked elsewhere). */
export const useEditLock = () => useContext(EditLockContext);

export const editUnlockedStorageKey = (projectId: string | undefined) => `managed-edit-unlocked:${projectId}`;

export const isSynthesizerOrigin = (origin: { source?: string } | undefined | null) => origin?.source === 'synthesizer';

/**
 * The tool that manages `part` of a project, from the provenance.managed the tool declared. A
 * Synthesizer project pushed before that field existed (origin schema 1) manages all three parts.
 */
export const managerOf = (
    part: ManagedPart,
    managed: IProjectManaged | undefined | null,
    origin: IProjectOrigin | undefined | null
): string | undefined => {
    if (managed?.by && Array.isArray(managed.parts)) {
        return managed.parts.includes(part) ? managed.by : undefined;
    }
    return isSynthesizerOrigin(origin) ? 'synthesizer' : undefined;
};
