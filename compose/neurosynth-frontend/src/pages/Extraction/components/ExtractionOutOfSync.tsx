import { ErrorOutline } from '@mui/icons-material';
import { Box, Typography } from '@mui/material';
import { useIsFetching } from '@tanstack/react-query';
import LoadingButton from 'components/Buttons/LoadingButton';
import studysetQueries from 'hooks/studysets/studysetQueries';
import useSyncStudysetWithCuration from 'hooks/studysets/useSyncStudysetWithCuration';
import { useSnackbar } from 'notistack';
import ExtractionOutOfSyncStyles from './ExtractionOutOfSync.styles';

const ExtractionOutOfSync = () => {
    const { syncStudyset, isSyncing } = useSyncStudysetWithCuration();
    const getStudysetIsRefetching = useIsFetching({ queryKey: studysetQueries.all() });
    const { enqueueSnackbar } = useSnackbar();

    const handleResolveOutOfSyncIssue = async () => {
        try {
            if (await syncStudyset())
                enqueueSnackbar('synced curation and studyset successfully', { variant: 'success' });
        } catch (e) {
            console.error(e);
        }
    };

    return (
        <Box sx={ExtractionOutOfSyncStyles.banner}>
            <Box sx={{ display: 'flex', alignItems: 'center' }}>
                <ErrorOutline sx={{ marginRight: '10px', fontSize: '2.5rem' }} />
                <Box>
                    <Typography variant="h6" sx={{ display: 'flex', alignItems: 'center' }}>
                        <b>This studyset is out of sync</b>
                    </Typography>
                    <Typography>
                        The curation phase was updated and no longer reflects what is in the studyset.
                    </Typography>
                    <Typography>
                        Click "FIX THIS ISSUE" in order to update the studyset with the studies included in the curation
                        phase.
                    </Typography>
                </Box>
            </Box>
            <LoadingButton
                text="Fix this issue"
                isLoading={isSyncing || getStudysetIsRefetching > 0}
                loaderColor="secondary"
                sx={{ marginTop: '1rem', width: '200px' }}
                onClick={handleResolveOutOfSyncIssue}
                variant="contained"
            />
        </Box>
    );
};

export default ExtractionOutOfSync;
