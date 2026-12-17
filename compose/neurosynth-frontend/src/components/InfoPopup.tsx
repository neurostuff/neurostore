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
                            Synthesizer screened these studies. Each study is in the column for its final screening
                            stage. Synthesizer tagged each excluded study with the criterion it failed.
                        </Typography>
                        <Typography mb={2}>
                            Open a study to see its abstract and the details NeuroStore extracted. The{' '}
                            <Link component={RouterLink} to={`/projects/${projectId}/review`} onClick={handleClose}>
                                Review tab
                            </Link>{' '}
                            lists every decision with its rationale and supporting quotes.
                        </Typography>
                        <Typography>
                            To revise decisions, update your criteria in Synthesizer and push the review again.
                        </Typography>
                    </>
                ) : (
                    <>
                        <Typography mb={2}>
                            For each study, the board shows details NeuroStore extracted from the full text, such as
                            participants, study design, and tasks. In PRISMA projects, these details appear from the
                            Screening step on.
                        </Typography>
                        <Typography>
                            A coding agent can screen studies for you.{' '}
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
