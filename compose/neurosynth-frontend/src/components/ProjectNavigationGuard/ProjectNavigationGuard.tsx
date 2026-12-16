import {
    Box,
    Button,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Typography,
} from '@mui/material';
import { useCallback, useEffect, useState } from 'react';
import { useBlocker } from 'react-router-dom';
import { SaveQueueError } from 'helpers/SaveQueue';
import { shouldBlockProjectNavigation } from 'components/ProjectNavigationGuard/ProjectNavigationGuard.helpers';
import { peekProjectSaveQueue } from 'stores/projects/ProjectStore.saveQueue';
import { useProjectSaveQueueSnapshot, useProjectStore } from 'stores/projects/ProjectStore';

type TPhase = 'saving' | 'failed' | 'conflict';

const ProjectNavigationGuard = () => {
    const blocker = useBlocker(({ currentLocation, nextLocation }) => {
        const projectId = useProjectStore.getState().id;
        return shouldBlockProjectNavigation({
            projectId,
            queueStatus: peekProjectSaveQueue(projectId)?.getSnapshot().status,
            currentPathname: currentLocation.pathname,
            nextPathname: nextLocation.pathname,
        });
    });

    const { status } = useProjectSaveQueueSnapshot();
    const [phase, setPhase] = useState<TPhase>('saving');
    const [attempt, setAttempt] = useState(0);

    const isBlocked = blocker.state === 'blocked';
    const { proceed } = blocker;

    useEffect(() => {
        if (!isBlocked) return;

        let cancelled = false;
        setPhase('saving');
        const queue = peekProjectSaveQueue(useProjectStore.getState().id);

        (queue ? queue.flush() : Promise.resolve())
            .then(() => {
                if (!cancelled) proceed?.();
            })
            .catch((e: unknown) => {
                if (cancelled) return;
                setPhase(e instanceof SaveQueueError && e.kind === 'conflict' ? 'conflict' : 'failed');
            });

        return () => {
            cancelled = true;
        };
    }, [isBlocked, attempt, proceed]);

    const handleStay = useCallback(() => blocker.reset?.(), [blocker]);
    const handleTryAgain = useCallback(() => setAttempt((a) => a + 1), []);

    return (
        <Dialog open={isBlocked} disableEscapeKeyDown onClose={() => undefined} aria-labelledby="save-guard-title">
            <DialogTitle id="save-guard-title">
                {phase === 'saving' ? 'Saving your changes' : 'Your changes could not be saved'}
            </DialogTitle>
            <DialogContent>
                {phase === 'saving' && (
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                        <CircularProgress size="2rem" />
                        <Typography>
                            {status === 'retrying'
                                ? 'There was a problem saving. Trying again…'
                                : 'Please wait, we will take you there as soon as they are saved.'}
                        </Typography>
                    </Box>
                )}
                {phase === 'failed' && (
                    <Typography>
                        We tried several times but could not save them. Your changes are still here and have not been
                        lost. You can try again, or stay on this page.
                    </Typography>
                )}
                {phase === 'conflict' && (
                    <Typography>
                        This project was changed somewhere else, so your changes cannot be saved. Stay on this page and
                        refresh to get the latest version.
                    </Typography>
                )}
            </DialogContent>
            {phase !== 'saving' && (
                <DialogActions>
                    <Button onClick={handleStay}>Stay on this page</Button>
                    {phase === 'failed' && (
                        <Button variant="contained" onClick={handleTryAgain}>
                            Try again
                        </Button>
                    )}
                </DialogActions>
            )}
        </Dialog>
    );
};

export default ProjectNavigationGuard;
