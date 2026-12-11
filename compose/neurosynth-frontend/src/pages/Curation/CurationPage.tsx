import { ChangeHistory } from '@mui/icons-material';
import { Box, Button, FormControlLabel, Switch, Tooltip, Typography } from '@mui/material';
import LoadingStateIndicatorProject from 'components/LoadingStateIndicator/LoadingStateIndicatorProject';
import NeurosynthBreadcrumbs from 'components/NeurosynthBreadcrumbs';
import StateHandlerComponent from 'components/StateHandlerComponent/StateHandlerComponent';
import GlobalStyles from 'global.styles';
import { useGetCurationSummary, useGetStudysetNonNestedById } from 'hooks';
import CurationBoardBasic from 'pages/Curation/components/CurationBoardBasic';
import { getCurationSearchPath } from 'pages/CurationImport/CurationSearchPage.helpers';
import {
    useGetProjectIsLoading,
    useProjectAnalysisType,
    useProjectCreatedAt,
    useProjectCurationIsPrisma,
    useProjectExtractionAnnotationId,
    useProjectExtractionStudysetId,
    useProjectName,
} from 'stores/projects/ProjectStore';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import ImportStudiesButton from '../CurationImport/components/ImportStudiesButton';
import CurationBoardAI from './components/CurationBoardAi';
import CurationDownloadSummaryButton from './components/CurationDownloadSummaryButton';
import PrismaDialog from './components/PrismaDialog';
import StartExtractionButton from './components/StartExtractionButton';
import { SynthesizerEditNotice } from 'components/SynthesizerEditLock/SynthesizerEditLock';
import { useEditLock } from 'components/SynthesizerEditLock/SynthesizerEditLock.context';

const localStorageNewUIKey = 'show-new-ui-may-30-2025';

const CurationPage = () => {
    const navigate = useNavigate();
    const studysetId = useProjectExtractionStudysetId();
    const { included, uncategorized } = useGetCurationSummary();
    const annotationId = useProjectExtractionAnnotationId();
    const { data: studyset } = useGetStudysetNonNestedById(studysetId);
    const { projectId } = useParams<{ projectId: string | undefined }>();
    const projectIsLoading = useGetProjectIsLoading();
    const [prismaIsOpen, setPrismaIsOpen] = useState(false);
    const projectCreateDate = useProjectCreatedAt();
    const [useNewUI, setUseNewUI] = useState<boolean>();

    useEffect(() => {
        if (useNewUI === undefined) {
            const localStorageValue = localStorage.getItem(localStorageNewUIKey);
            if (projectCreateDate === undefined) return;
            if (!localStorageValue) {
                setUseNewUI(projectCreateDate >= new Date('2025-05-30')); // arbitrary date representing rollout of this feature
                return;
            }

            setUseNewUI(localStorageValue === 'true');
        }
    }, [projectCreateDate, useNewUI]);

    const isPrisma = useProjectCurationIsPrisma();
    const { locked } = useEditLock();
    const projectName = useProjectName();
    const projectAnalysisType = useProjectAnalysisType();

    const extractionStepInitialized = studysetId && annotationId && (studyset?.studies?.length || 0) > 0;
    const canMoveToExtractionPhase = included > 0 && uncategorized === 0;

    const indicateGoToExtraction = !extractionStepInitialized && canMoveToExtractionPhase;

    return (
        <StateHandlerComponent isError={false} isLoading={projectIsLoading}>
            <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
                <Box
                    sx={{
                        display: 'flex',
                        marginBottom: '0.5rem',
                        justifyContent: 'space-between',
                    }}
                >
                    <Box sx={{ display: 'flex', alignItems: 'center' }}>
                        <NeurosynthBreadcrumbs
                            breadcrumbItems={[
                                {
                                    text: 'Projects',
                                    link: '/projects',
                                    isCurrentPage: false,
                                },
                                {
                                    text: projectName || '',
                                    link: `/projects/${projectId}`,
                                    isCurrentPage: false,
                                },
                                {
                                    text: 'Search & Curate',
                                    link: '',
                                    isCurrentPage: true,
                                },
                            ]}
                        />
                        <LoadingStateIndicatorProject />
                    </Box>
                    <Box>
                        <Tooltip
                            placement="bottom"
                            title={
                                <Box style={{ display: 'flex', alignItems: 'center' }}>
                                    <Typography variant="body2">
                                        Please note that the old curation phase UI will soon be removed and replaced
                                        with the new interface. If you have any feedback on the new interface, please
                                        let us know using the feedback button!
                                    </Typography>
                                </Box>
                            }
                        >
                            <FormControlLabel
                                control={<Switch size="small" checked={!!useNewUI} />}
                                label={useNewUI ? 'Switch to Old Interface' : 'Switch to New Interface'}
                                slotProps={{
                                    typography: { fontSize: '12px' },
                                }}
                                onChange={() => {
                                    localStorage.setItem(localStorageNewUIKey, `${!useNewUI}`);
                                    setUseNewUI((prev) => !prev);
                                }}
                            />
                        </Tooltip>
                        {!useNewUI && !locked && (
                            <>
                                <Button
                                    variant="contained"
                                    disableElevation
                                    size="small"
                                    onClick={() => {
                                        if (!projectId) return;
                                        navigate(getCurationSearchPath(projectId, projectAnalysisType));
                                    }}
                                    sx={{
                                        fontSize: '12px',
                                        borderColor: 'white !important',
                                        minWidth: '145px !important',
                                        marginRight: '0.5rem',
                                    }}
                                >
                                    Search
                                </Button>
                                <ImportStudiesButton />
                            </>
                        )}
                        {isPrisma && !useNewUI && (
                            <>
                                <PrismaDialog onCloseDialog={() => setPrismaIsOpen(false)} isOpen={prismaIsOpen} />
                                <Button
                                    onClick={() => setPrismaIsOpen(true)}
                                    variant="outlined"
                                    size="small"
                                    sx={{ marginLeft: '0.5rem', fontSize: '12px' }}
                                    startIcon={<ChangeHistory />}
                                >
                                    PRISMA diagram
                                </Button>
                            </>
                        )}
                        {!useNewUI && (
                            <CurationDownloadSummaryButton buttonGroupProps={{ sx: { marginLeft: '0.5rem' } }} />
                        )}
                        <StartExtractionButton
                            sx={{
                                ml: '0.5rem',
                                fontSize: '12px',
                                ...(indicateGoToExtraction
                                    ? { ...GlobalStyles.colorPulseAnimation, color: 'success.dark' }
                                    : {}),
                            }}
                        />
                    </Box>
                </Box>
                <SynthesizerEditNotice area="curation" sx={{ marginBottom: '0.5rem' }} />
                <Box sx={{ height: '100%', overflow: 'hidden' }}>
                    {useNewUI ? <CurationBoardAI /> : <CurationBoardBasic />}
                </Box>
            </Box>
        </StateHandlerComponent>
    );
};

export default CurationPage;
