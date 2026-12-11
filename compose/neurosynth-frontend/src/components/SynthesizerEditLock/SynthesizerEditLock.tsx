import { Alert, Box, Button } from '@mui/material';
import { ReactNode, useCallback, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useProjectOrigin } from 'stores/projects/ProjectStore';
import {
    EditLockContext,
    editUnlockedStorageKey,
    isSynthesizerOrigin,
    useEditLock,
} from './SynthesizerEditLock.context';

/**
 * A project pushed by Synthesizer is rebuilt from the review every time the review is pushed
 * again: curation, studyset and annotation are replaced. Edits made here would be undone without
 * warning, so those parts of the project are read-only until the owner chooses to edit anyway.
 *
 * The lock works through useUserCanEdit: inside a locked area it answers false, so every control
 * that already hides or disables itself for a visitor does the same for the owner.
 */

export const SynthesizerEditLockProvider = ({
    children,
    inertWhenLocked = false,
    area,
}: {
    children: ReactNode;
    /** For pages that only edit (search, the study editor): block them whole while locked. */
    inertWhenLocked?: boolean;
    /** Shown above the page when set; leave unset to place SynthesizerEditNotice yourself. */
    area?: string;
}) => {
    const { projectId } = useParams<{ projectId: string }>();
    const managed = isSynthesizerOrigin(useProjectOrigin());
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
        () => ({ managed, locked: managed && !unlocked, setUnlocked }),
        [managed, unlocked, setUnlocked]
    );

    return (
        <EditLockContext.Provider value={value}>
            {area && <SynthesizerEditNotice area={area} sx={{ marginBottom: '1rem' }} />}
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

export const SynthesizerEditNotice = ({ area, sx }: { area: string; sx?: object }) => {
    const { managed, locked, setUnlocked } = useEditLock();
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
            Synthesizer made this {area}, so it is read-only here. Pushing the review again replaces it, which would
            undo any change made here. To change a decision, amend the review's protocol in Synthesizer and push again.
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
            Editing is on. The next push from Synthesizer will replace this {area} and undo the changes made here.
        </Alert>
    );
};
