import { useAuth0 } from '@auth0/auth0-react';
import { Box, Button, Checkbox, FormControlLabel, Link, Typography } from '@mui/material';
import { useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { useProjectSynthesizerReview } from 'stores/projects/ProjectStore';
import BaseDialog from './Dialogs/BaseDialog';

/**
 * Shown when a curation board opens. A project made in Compose gets a short note on the
 * information NeuroStore extracts from each paper; a project Synthesizer pushed gets a note on
 * checking its decisions. Each has its own "don't show again", so someone who hid the first still
 * sees the second the first time they open a pushed project. Closing it hides it for the rest of
 * the browser session.
 */
const InfoPopup = () => {
    const { user } = useAuth0();
    const { projectId } = useParams<{ projectId: string }>();
    const kind = useProjectSynthesizerReview() ? 'synthesizer' : 'compose';
    const localStorageKey =
        kind === 'synthesizer'
            ? `${user?.sub || ''}-hide-synthesizer-curation-popup`
            : `${user?.sub || ''}-hide-info-popup`;

    const [closed, setClosed] = useState(false);
    const [checked, setIsChecked] = useState(false);
    const hide = closed || !!sessionStorage.getItem(localStorageKey) || !!localStorage.getItem(localStorageKey);

    const handleCloseDialog = () => {
        sessionStorage.setItem(localStorageKey, 'true');
        setClosed(true);
    };

    const handleClose = () => {
        if (checked) localStorage.setItem(localStorageKey, 'true');
        handleCloseDialog();
    };

    return (
        <BaseDialog
            dialogTitle={kind === 'synthesizer' ? "Reviewing Synthesizer's decisions" : 'Screening your studies'}
            isOpen={!hide}
            onCloseDialog={handleCloseDialog}
        >
            <Box>
                {kind === 'synthesizer' ? (
                    <>
                        <Typography mb={2}>
                            These studies were screened by Synthesizer. Each study appears in the column for its final
                            screening stage, and excluded studies are tagged with the criterion they failed.
                        </Typography>
                        <Typography mb={2}>
                            Open any study to inspect its abstract and NeuroStore's extracted metadata, or open the{' '}
                            <Link component={RouterLink} to={`/projects/${projectId}/review`} onClick={handleClose}>
                                Review tab
                            </Link>{' '}
                            to browse every decision with its rationale and supporting quotes.
                        </Typography>
                        <Typography>
                            To revise decisions, update your criteria in Synthesizer and push the review again.
                        </Typography>
                    </>
                ) : (
                    <>
                        <Typography mb={2}>
                            For each study, NeuroStore displays key details extracted from the full text—such as
                            participants, study design, and tasks—to help you decide what to include. In PRISMA
                            projects, these details appear starting at the Screening step.
                        </Typography>
                        <Typography>
                            Want an agent to handle screening for you?{' '}
                            <Link component={RouterLink} to="/synthesizer" onClick={handleClose}>
                                Try Synthesizer
                            </Link>
                            .
                        </Typography>
                    </>
                )}
                <Box sx={{ marginTop: '1rem', marginBottom: '0.5rem' }}>
                    <FormControlLabel
                        control={<Checkbox checked={checked} onChange={(e) => setIsChecked(e.target.checked)} />}
                        label="Don't show this again"
                    />
                </Box>
                <Button fullWidth onClick={handleClose} variant="contained" color="primary" disableElevation>
                    Continue
                </Button>
            </Box>
        </BaseDialog>
    );
};

export default InfoPopup;
