import { Alert, Stepper } from '@mui/material';
import { useGetCurationSummary, useGetStudysetNonNestedById } from 'hooks';
import useGetExtractionSummary from 'hooks/useGetExtractionSummary';
import ProjectPageStyles from 'pages/Project/ProjectPage.styles';
import {
    useProjectCurationColumns,
    useProjectExtractionMetadata,
    useProjectHasSkippedCuration,
    useProjectUser,
} from 'stores/projects/ProjectStore';
import { getSkippedCurationMessage } from 'stores/projects/ProjectStore.helpers';
import { useParams } from 'react-router-dom';
import DangerZone from 'pages/Project/components/ProjectDangerZone';
import useUserCanEdit from 'hooks/useUserCanEdit';
import ProjectCurationStep from 'pages/Project/components/ProjectCurationStep';
import ProjectExtractionStep from 'pages/Project/components/ProjectExtractionStep';
import ProjectSpecificationStep from 'pages/Project/components/ProjectSpecificationStep';
import ProjectUnavailableStep from 'pages/Project/components/ProjectUnavailableStep';

const ProjectEditMetaAnalyses = () => {
    const projectUser = useProjectUser();
    const canEdit = useUserCanEdit(projectUser || undefined);
    const { projectId } = useParams<{ projectId: string }>();
    const extractionMetadata = useProjectExtractionMetadata();
    const { data: studyset } = useGetStudysetNonNestedById(extractionMetadata?.studysetId);

    const projectHasSkippedCuration = useProjectHasSkippedCuration();
    const curationStepHasBeenInitialized = useProjectCurationColumns().length > 0;

    const hasStudyset = !!extractionMetadata.studysetId;
    const extractionStepHasBeenInitialized =
        hasStudyset &&
        (projectHasSkippedCuration || (!!extractionMetadata.annotationId && (studyset?.studies?.length || 0) > 0));

    const { total, included, uncategorized } = useGetCurationSummary();
    const disableExtractionStep =
        (total === 0 || included === 0 || uncategorized > 0) && !extractionStepHasBeenInitialized;

    const extractionSummary = useGetExtractionSummary(projectId);
    const extractionIsComplete = extractionSummary.total > 0 && extractionSummary.total === extractionSummary.completed;
    const disableSpecificationStep = !projectHasSkippedCuration && !extractionIsComplete;

    // activeStep is 0 indexed.
    const activeStep = projectHasSkippedCuration ? 2 : +!disableExtractionStep + +!disableSpecificationStep;

    return (
        <>
            {projectHasSkippedCuration && (
                <Alert severity="info" sx={{ marginBottom: '1.5rem' }}>
                    {getSkippedCurationMessage(hasStudyset)}
                </Alert>
            )}
            <Stepper activeStep={activeStep} orientation="vertical" sx={[ProjectPageStyles.stepper]}>
                {projectHasSkippedCuration ? (
                    <ProjectUnavailableStep
                        title="Search & Curate"
                        description="Import, exclude, and include studies of interest"
                    />
                ) : (
                    <ProjectCurationStep
                        disabled={!canEdit}
                        curationStepHasBeenInitialized={curationStepHasBeenInitialized}
                    />
                )}
                {projectHasSkippedCuration && !hasStudyset ? (
                    <ProjectUnavailableStep title="Extract & Annotate" description="Add relevant study data" />
                ) : (
                    <ProjectExtractionStep
                        completed={projectHasSkippedCuration ? extractionIsComplete : undefined}
                        extractionStepHasBeenInitialized={extractionStepHasBeenInitialized}
                        disabled={!canEdit || disableExtractionStep}
                    />
                )}
                <ProjectSpecificationStep disabled={!canEdit || disableSpecificationStep} />
                <DangerZone />
            </Stepper>
        </>
    );
};

export default ProjectEditMetaAnalyses;
