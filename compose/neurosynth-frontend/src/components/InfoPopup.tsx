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
            dialogTitle={kind === 'synthesizer' ? "Checking Synthesizer's decisions" : 'Screening your studies'}
            isOpen={!hide}
            onCloseDialog={handleCloseDialog}
        >
            <Box>
                {kind === 'synthesizer' ? (
                    <>
                        <Typography mb={2}>
                            Synthesizer screened these studies. Each one sits in the column where its screening stopped,
                            and an excluded study is tagged with the criterion that excluded it.
                        </Typography>
                        <Typography mb={2}>
                            Open a study to read its abstract and what NeuroStore extracted from its full text. The{' '}
                            <Link component={RouterLink} to={`/projects/${projectId}/review`} onClick={handleClose}>
                                Review tab
                            </Link>{' '}
                            lists every decision with Synthesizer's reason.
                        </Typography>
                        <Typography>
                            To change a decision, change the criteria in Synthesizer and push again.
                        </Typography>
                    </>
                ) : (
                    <>
                        <Typography mb={2}>
                            For each study, NeuroStore shows information extracted from its full text, such as the
                            participants, design and tasks, to help you decide what to include. In a PRISMA project it
                            appears from the Screening step on.
                        </Typography>
                        <Typography>
                            Want an agent to screen the studies for you?{' '}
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
