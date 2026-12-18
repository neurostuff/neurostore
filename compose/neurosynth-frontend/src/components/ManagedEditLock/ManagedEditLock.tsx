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
    area,
    showNotice = false,
    inertWhenLocked = false,
}: {
    children: ReactNode;
    part: ManagedPart;
    area: string;
    showNotice?: boolean;
    inertWhenLocked?: boolean;
}) => {
    const { projectId } = useParams<{ projectId: string }>();
    const declared = useProjectManaged();
    const manager = managerOf(part, declared, useProjectOrigin());
    const managed = !!manager;
    const toolLabel = manager ? toolOf(manager)?.label : undefined;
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
        () => ({ managed, area, toolLabel, keeps, learns, locked: managed && !keeps && !unlocked, setUnlocked }),
        [managed, area, toolLabel, keeps, learns, unlocked, setUnlocked]
    );

    return (
        <EditLockContext.Provider value={value}>
            {showNotice && <ManagedEditNotice sx={{ marginBottom: '1rem' }} />}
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

export const ManagedEditNotice = ({ sx }: { sx?: object }) => {
    const { managed, locked, area, toolLabel, keeps, learns, setUnlocked } = useEditLock();
    if (!managed) return null;

    if (keeps) {
        return (
            <Alert severity="info" sx={sx}>
                {toolLabel} made this {area}. {toolLabel} keeps your edits here when it pushes again.
                {learns && ` ${toolLabel} can use them to suggest criteria changes.`}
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
            {toolLabel} manages this {area}, so it is read-only here. The next push from {toolLabel} would overwrite
            your edits. To update it, make your edits in {toolLabel} and push again.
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
            Editing is enabled. The next push from {toolLabel} will overwrite this {area}, including your edits.
        </Alert>
    );
};
