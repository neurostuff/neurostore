import { ChangeHistory, Lock, Public } from '@mui/icons-material';
import { Box, Chip, Link as MuiLink, Stepper, Typography } from '@mui/material';
import { useGetMetaAnalysesByIds, useGetStudysetNonNestedById } from 'hooks';
import { INeurosynthProjectReturn } from 'hooks/projects/Project.types';
import { getCurationSummary } from 'hooks/useGetCurationSummary';
import { getExtractionSummary } from 'hooks/useGetExtractionSummary';
import { MetaAnalysis, ProjectReturnTypeEnum } from 'neurosynth-compose-typescript-sdk';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { getMetaAnalysisIds, hasSkippedCuration, withDefaultProvenance } from 'stores/projects/ProjectStore.helpers';
import ProjectsPageCardStep from './ProjectsPageCardStep';
import ProjectsPageCardSummaryCuration from './ProjectsPageCardSummaryCuration';
import ProjectsPageCardExtractionSummary from './ProjectsPageCardSummaryExtraction';
import ProjectsPageCardSummaryMetaAnalyses from './ProjectsPageCardSummaryMetaAnalyses';

const isToday = (date: Date) => {
    const today = new Date();
    return (
        date.getDate() === today.getDate() &&
        date.getMonth() === today.getMonth() &&
        date.getFullYear() === today.getFullYear()
    );
};

const ProjectsPageCard = (props: INeurosynthProjectReturn) => {
    const {
        name,
        description,
        provenance,
        updated_at,
        created_at,
        type,
        id,
        public: isPublic, // public is a reserved keyword
        meta_analyses,
    } = props;

    const metaAnalysisIds = getMetaAnalysisIds(meta_analyses);
    const skippedCuration = hasSkippedCuration(props);

    const { studysetId } = withDefaultProvenance(props).extractionMetadata;
    const { data: studyset } = useGetStudysetNonNestedById(studysetId);
    const { data: metaAnalyses = [] } = useGetMetaAnalysesByIds(metaAnalysisIds);

    const lastUpdateDate = useMemo(() => {
        const lastUpdated = new Date(updated_at || '');
        if (isToday(lastUpdated)) {
            return 'Today';
        }
        return `${lastUpdated.toLocaleDateString()}`;
    }, [updated_at]);

    const createdDate = useMemo(() => {
        const created = new Date(created_at || '');
        if (isToday(created)) {
            return 'Today';
        }
        return `${created.toLocaleDateString()}`;
    }, [created_at]);

    const curationSummary = useMemo(() => {
        if (!provenance?.curationMetadata?.columns || provenance.curationMetadata.columns.length === 0) return;

        return getCurationSummary(provenance?.curationMetadata?.columns);
    }, [provenance?.curationMetadata?.columns]);

    const extractionSummary = useMemo(() => {
        if (!studysetId) return;

        const studysetStudies = studyset?.studies ?? [];
        const studyStatusesList = provenance?.extractionMetadata?.studyStatusList ?? [];
        return getExtractionSummary(studysetStudies, studyStatusesList);
    }, [provenance?.extractionMetadata?.studyStatusList, studysetId, studyset?.studies]);

    const activeStep = useMemo(() => {
        if (!skippedCuration) {
            if (!curationSummary) return -1;
            if (!extractionSummary) return 0;
            if (!provenance?.metaAnalysisMetadata?.canEditMetaAnalyses) return 1;
        }

        const metaAnalysesWithResults = ((metaAnalyses || []) as Array<MetaAnalysis>).filter(
            (analysis) => (analysis.results?.length || 0) > 0
        );
        if (metaAnalyses?.length === 0 || metaAnalysesWithResults.length === 0) return 2;
        return 3; // getting here means that at least one meta-analysis has been run
    }, [
        skippedCuration,
        curationSummary,
        extractionSummary,
        metaAnalyses,
        provenance?.metaAnalysisMetadata?.canEditMetaAnalyses,
    ]);

    const extractionOptionalText = useMemo(() => {
        if (skippedCuration) {
            if (!studysetId) return 'Not available';
            return studyset && extractionSummary
                ? `${extractionSummary.completed}/${extractionSummary.total} studies complete`
                : '';
        }
        if (activeStep < 1) return 'Not started';
        return activeStep === 1 ? 'In progress' : '';
    }, [activeStep, extractionSummary, skippedCuration, studyset, studysetId]);

    const extractionIsComplete =
        !!extractionSummary && extractionSummary.total > 0 && extractionSummary.completed === extractionSummary.total;

    const metaAnalysisOptionalText = useMemo(() => {
        if (!metaAnalyses || metaAnalyses.length === 0) {
            return 'Not started';
        }
        const metaAnalysesWithResultsList = ((metaAnalyses || []) as Array<MetaAnalysis>).filter(
            (analysis) => (analysis.results?.length || 0) > 0
        );
        if (metaAnalysesWithResultsList.length === 0) {
            return 'In progress.';
        } else {
            return `Ran ${metaAnalysesWithResultsList.length}/${metaAnalyses.length} meta-analyses`;
        }
    }, [metaAnalyses]);

    return (
        <Box sx={{ display: 'flex', padding: '1rem', marginBottom: '0.5rem' }}>
            <Box
                sx={{
                    width: '250px',
                    maxWidth: '250px',
                    minWidth: '250px',
                    position: 'sticky',
                    top: '1rem',
                    height: '100%',
                    marginRight: '20px',
                }}
            >
                <Stepper
                    orientation="vertical"
                    activeStep={activeStep}
                    sx={{
                        '.MuiStepConnector-lineVertical': {
                            minHeight: '0px !important',
                            height: '0px !important',
                        },
                    }}
                >
                    <ProjectsPageCardStep
                        title="Curation"
                        {...(skippedCuration ? { completed: false, disabled: true } : {})}
                        optionalText={
                            skippedCuration
                                ? 'Not available'
                                : activeStep < 0
                                  ? 'Not started'
                                  : activeStep === 0
                                    ? 'In progress'
                                    : ''
                        }
                        isActive={activeStep === 0}
                    />
                    <ProjectsPageCardStep
                        title="Extraction"
                        {...(skippedCuration ? { completed: extractionIsComplete, disabled: !studysetId } : {})}
                        optionalText={extractionOptionalText}
                        isActive={activeStep === 1}
                    />
                    <ProjectsPageCardStep
                        title="Meta Analyses"
                        optionalText={metaAnalysisOptionalText}
                        isActive={activeStep === 2}
                    />
                </Stepper>
            </Box>
            <Box sx={{ flexGrow: 1 }}>
                <Box mb="0.5rem" sx={{ width: '100%', display: 'flex' }}>
                    <Chip
                        label={type === ProjectReturnTypeEnum.Ibma ? 'IBMA' : 'CBMA'}
                        size="small"
                        variant="outlined"
                        color="info"
                        sx={{ mr: '6px' }}
                    />
                    <Chip
                        label={isPublic ? 'Public' : 'Private'}
                        icon={isPublic ? <Public /> : <Lock />}
                        variant="outlined"
                        size="small"
                        sx={{ mr: '6px' }}
                    />
                    {provenance?.curationMetadata?.prismaConfig?.isPrisma && (
                        <Chip
                            label="PRISMA"
                            icon={<ChangeHistory />}
                            variant="outlined"
                            size="small"
                            sx={{ mr: '6px', pl: '2px' }}
                        />
                    )}
                    {studyset && (
                        <Chip size="small" label={`${(studyset.studies || []).length} studies`} sx={{ mr: '6px' }} />
                    )}
                    {created_at && <Chip label={`Created: ${createdDate}`} size="small" sx={{ mr: '6px' }} />}
                    {updated_at && (
                        <Box sx={{ marginLeft: 'auto' }}>
                            <Typography variant="body2" color="muted.main" sx={{ marginRight: '6px' }}>
                                Last updated: {lastUpdateDate}
                            </Typography>
                        </Box>
                    )}
                </Box>
                <MuiLink
                    component={Link}
                    to={
                        skippedCuration || provenance?.metaAnalysisMetadata?.canEditMetaAnalyses
                            ? `/projects/${id}/meta-analyses`
                            : `/projects/${id}`
                    }
                    underline="hover"
                    sx={{
                        wordBreak: 'break-all',
                        wordWrap: 'break-word',
                    }}
                >
                    <Typography
                        sx={{
                            wordBreak: 'break-all',
                            wordWrap: 'break-word',
                        }}
                        color="primary"
                        variant="h5"
                    >
                        {name || ''}
                    </Typography>
                </MuiLink>
                <Typography
                    sx={{
                        color: description ? 'muted.main' : 'warning.dark',
                        wordBreak: 'break-all',
                        wordWrap: 'break-word',
                    }}
                    my="0.4rem"
                >
                    {description || ''}
                </Typography>
                <Box>
                    {activeStep < 0 ? (
                        <Box sx={{ color: 'warning.dark' }}>
                            This project has not been initialized. Click the name of this project (above) to get started
                        </Box>
                    ) : activeStep === 0 && curationSummary ? (
                        <ProjectsPageCardSummaryCuration projectId={id || ''} {...curationSummary} />
                    ) : activeStep === 1 && extractionSummary ? (
                        <ProjectsPageCardExtractionSummary projectId={id || ''} {...extractionSummary} />
                    ) : (
                        <ProjectsPageCardSummaryMetaAnalyses projectId={id || ''} metaAnalysisIds={metaAnalysisIds} />
                    )}
                </Box>
            </Box>
        </Box>
    );
};

export default ProjectsPageCard;
