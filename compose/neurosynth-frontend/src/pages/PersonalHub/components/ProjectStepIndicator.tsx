import { Box, Step, StepLabel, Stepper } from '@mui/material';
import { visuallyHidden } from '@mui/utils';
import { INeurosynthProjectReturn } from 'hooks/projects/Project.types';
import useProjectActiveStep from 'hooks/projects/useProjectActiveStep';
import ProjectStepIndicatorStyles from './ProjectStepIndicator.styles';

const PROJECT_STEPS = ['Curation', 'Extraction', 'Meta Analyses'];
const CURATION_STEP = 0;
const META_ANALYSES_STEP = 2;

const stepStatus = (stepIndex: number, activeStep: number) => {
    if (stepIndex < activeStep) return 'done';
    if (stepIndex === activeStep) return 'current step';
    return 'not started';
};

const ProjectStepIndicator = ({ project }: { project: INeurosynthProjectReturn }) => {
    const { activeStep, curationSkipped, metaAnalyses, metaAnalysesWithResults } = useProjectActiveStep(project);
    const statusOf = (index: number) => {
        if (index === CURATION_STEP && curationSkipped) return 'skipped';
        // A meta-analysis with results finishes its step, whatever the project says of the steps before it.
        if (index === META_ANALYSES_STEP && metaAnalysesWithResults.length > 0) return 'done';
        return stepStatus(index, activeStep);
    };

    return (
        <Stepper orientation="vertical" activeStep={activeStep} sx={ProjectStepIndicatorStyles.stepper}>
            {PROJECT_STEPS.map((title, index) => (
                <Step key={title} completed={statusOf(index) === 'done'}>
                    <StepLabel>
                        {title}
                        {/* The project's meta-analyses, which the hub no longer lists in a row of their own. */}
                        {index === META_ANALYSES_STEP && metaAnalyses.length > 0 && ` (${metaAnalyses.length})`}
                        {statusOf(index) === 'skipped' ? (
                            ' (skipped)'
                        ) : (
                            <Box component="span" sx={visuallyHidden}>
                                , {statusOf(index)}
                            </Box>
                        )}
                    </StepLabel>
                </Step>
            ))}
        </Stepper>
    );
};

export default ProjectStepIndicator;
