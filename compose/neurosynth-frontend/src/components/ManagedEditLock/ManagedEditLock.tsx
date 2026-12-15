import { Alert, Box, Button } from '@mui/material';
import { toolOf } from 'components/AgentOrigin/agentRegistry';
import { ManagedPart } from 'hooks/projects/Project.types';
import { ReactNode, useCallback, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useProjectManaged, useProjectOrigin } from 'stores/projects/ProjectStore';
import { EditLockContext, editUnlockedStorageKey, managerOf, useEditLock } from './ManagedEditLock.context';

/**
 * A tool that pushes a project (Synthesizer) may declare, in provenance.managed, the parts its next
 * push replaces: curation, the studyset, the annotation. Edits made here to those parts would be
 * undone without warning, so they are read-only until the owner chooses to edit anyway.
 *
 * The lock works through useUserCanEdit: inside a locked area it answers false, so every control
 * that already hides or disables itself for a visitor does the same for the owner. It is only a
 * guard in this app; the API takes the owner's writes as always.
 */

export const ManagedEditLockProvider = ({
    children,
    part,
    inertWhenLocked = false,
    area,
}: {
    children: ReactNode;
    /** The part of the project this page edits. */
    part: ManagedPart;
    /** For pages that only edit (search, the study editor): block them whole while locked. */
    inertWhenLocked?: boolean;
    /** Shown above the page when set; leave unset to place ManagedEditNotice yourself. */
    area?: string;
}) => {
    const { projectId } = useParams<{ projectId: string }>();
    const manager = managerOf(part, useProjectManaged(), useProjectOrigin());
    const managed = !!manager;
    const by = manager ? toolOf(manager)?.label : undefined;
    const [unlocked, setUnlockedState] = useState(
        () => sessionStorage.getItem(editUnlockedStorageKey(projectId)) === 'true'
    );

    const setUnlocked = useCallback(
        (value: boolean) => {
            if (value) sessionStorage.setItem(editUnlockedStorageKey(projectId), 'true');
            else sessionStorage.removeItem(editUnlockedStorageKey(projectId));
            setUnlockedState(value);
        },
        [projectId]
    );

    const value = useMemo(
        () => ({ managed, by, locked: managed && !unlocked, setUnlocked }),
        [managed, by, unlocked, setUnlocked]
    );

    return (
        <EditLockContext.Provider value={value}>
            {area && <ManagedEditNotice area={area} sx={{ marginBottom: '1rem' }} />}
            {inertWhenLocked && value.locked ? (
                <Box inert sx={{ opacity: 0.6 }}>
                    {children}
                </Box>
            ) : (
                children
            )}
        </EditLockContext.Provider>
    );
};

export const ManagedEditNotice = ({ area, sx }: { area: string; sx?: object }) => {
    const { managed, locked, by, setUnlocked } = useEditLock();
    if (!managed) return null;

    return locked ? (
        <Alert
            severity="info"
            sx={sx}
            action={
                <Button color="inherit" size="small" onClick={() => setUnlocked(true)}>
                    Edit here anyway
                </Button>
            }
        >
            {by} manages this {area}, so it is read-only here to keep your edits from being overwritten on the next
            push. To update it, make your changes in {by} and push again.
        </Alert>
    ) : (
        <Alert
            severity="warning"
            sx={sx}
            action={
                <Button color="inherit" size="small" onClick={() => setUnlocked(false)}>
                    Make read-only
                </Button>
            }
        >
            Editing is enabled. The next push from {by} will overwrite this {area} and discard any edits made here.
        </Alert>
    );
};
