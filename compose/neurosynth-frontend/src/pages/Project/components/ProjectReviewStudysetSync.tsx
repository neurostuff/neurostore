import { SyncOutlined } from '@mui/icons-material';
import { Alert, Button } from '@mui/material';
import { TYPE_SCALE } from 'global.styles';
import useSyncStudysetWithCuration from 'hooks/studysets/useSyncStudysetWithCuration';
import { useSnackbar } from 'notistack';
import { formatCount } from './ProjectReview.helpers';
import { IStudysetSyncStatus } from './ProjectReview.model';

const describeSync = (sync: IStudysetSyncStatus) => {
    const parts: string[] = [];
    if (sync.excludedStillInStudyset > 0) {
        const n = sync.excludedStillInStudyset;
        parts.push(`${formatCount(n)} excluded ${n === 1 ? 'study is' : 'studies are'} still in the studyset`);
    }
    if (sync.includedNotInStudyset > 0) {
        const n = sync.includedNotInStudyset;
        parts.push(`${formatCount(n)} included ${n === 1 ? 'study is' : 'studies are'} not in the studyset yet`);
    }
    return parts.length ? `${parts.join(', and ')}.` : '';
};

const StudysetSyncAlert = ({ sync, canEdit }: { sync: IStudysetSyncStatus; canEdit: boolean }) => {
    const { enqueueSnackbar } = useSnackbar();
    const { syncStudyset, isSyncing } = useSyncStudysetWithCuration();

    const handleSyncStudyset = async () => {
        try {
            if (await syncStudyset()) enqueueSnackbar('The studyset now matches curation.', { variant: 'success' });
        } catch (err) {
            console.error(err);
            enqueueSnackbar('Could not update the studyset.', { variant: 'error' });
        }
    };

    if (!sync.isOutOfSync) return null;

    return (
        <Alert
            severity="warning"
            data-testid="studyset-sync-warning"
            action={
                canEdit ? (
                    <Button
                        color="inherit"
                        size="small"
                        variant="outlined"
                        disabled={isSyncing}
                        startIcon={<SyncOutlined sx={{ fontSize: '0.95rem !important' }} />}
                        onClick={handleSyncStudyset}
                        sx={{
                            textTransform: 'none',
                            fontSize: TYPE_SCALE.meta,
                            fontWeight: 600,
                            whiteSpace: 'nowrap',
                        }}
                    >
                        {isSyncing ? 'Updating…' : 'Update studyset'}
                    </Button>
                ) : undefined
            }
            sx={{ alignItems: 'center', fontSize: TYPE_SCALE.meta }}
        >
            {describeSync(sync)}
        </Alert>
    );
};

export default StudysetSyncAlert;
