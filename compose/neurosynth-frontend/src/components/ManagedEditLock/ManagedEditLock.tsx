import { Alert, Box, Button } from '@mui/material';
import { toolOf } from 'components/AgentOrigin/agentRegistry';
import { ManagedPart } from 'hooks/projects/Project.types';
import { ReactNode, useCallback, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useProjectManaged, useProjectOrigin } from 'stores/projects/ProjectStore';
import { EditLockContext, editUnlockedStorageKey, managerOf, useEditLock } from './ManagedEditLock.context';

export const ManagedEditLockProvider = ({
    children,
    part,
    inertWhenLocked = false,
    area,
}: {
    children: ReactNode;
    part: ManagedPart;
    inertWhenLocked?: boolean;
    area?: string;
}) => {
    const { projectId } = useParams<{ projectId: string }>();
    const declared = useProjectManaged();
    const manager = managerOf(part, declared, useProjectOrigin());
    const managed = !!manager;
    const by = manager ? toolOf(manager)?.label : undefined;
    const keeps = managed && declared?.keeps === 'edits';
    const learns = keeps && part !== 'studyset';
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
        () => ({ managed, by, keeps, learns, locked: managed && !keeps && !unlocked, setUnlocked }),
        [managed, by, keeps, learns, unlocked, setUnlocked]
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
    const { managed, locked, by, keeps, learns, setUnlocked } = useEditLock();
    if (!managed) return null;

    if (keeps) {
        return (
            <Alert severity="info" sx={sx}>
                {by} made this {area}. {by} keeps your edits here when it pushes again.
                {learns && ` ${by} can use them to suggest criteria changes.`}
            </Alert>
        );
    }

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
            {by} manages this {area}, so it is read-only here. The next push from {by} would overwrite your edits. To
            update it, make your edits in {by} and push again.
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
            Editing is enabled. The next push from {by} will overwrite this {area}, including your edits.
        </Alert>
    );
};
