import { Box, Step, StepLabel, Stepper } from '@mui/material';
import { visuallyHidden } from '@mui/utils';
import { INeurosynthProjectReturn } from 'hooks/projects/Project.types';
import useProjectActiveStep from 'hooks/projects/useProjectActiveStep';
import ProjectStepIndicatorStyles from './ProjectStepIndicator.styles';

const PROJECT_STEPS = ['Curation', 'Extraction', 'Meta Analyses'];
const META_ANALYSES_STEP = 2;

const stepStatus = (stepIndex: number, activeStep: number) => {
    if (stepIndex < activeStep) return 'done';
    if (stepIndex === activeStep) return 'current step';
    return 'not started';
};

const ProjectStepIndicator = ({ project }: { project: INeurosynthProjectReturn }) => {
    const { activeStep, metaAnalyses } = useProjectActiveStep(project);

    return (
        <Stepper orientation="vertical" activeStep={activeStep} sx={ProjectStepIndicatorStyles.stepper}>
            {PROJECT_STEPS.map((title, index) => (
                <Step key={title}>
                    <StepLabel>
                        {title}
                        {/* The project's meta-analyses, which the hub no longer lists in a row of their own. */}
                        {index === META_ANALYSES_STEP && metaAnalyses.length > 0 && ` (${metaAnalyses.length})`}
                        <Box component="span" sx={visuallyHidden}>
                            , {stepStatus(index, activeStep)}
                        </Box>
                    </StepLabel>
                </Step>
            ))}
        </Stepper>
    );
};

export default ProjectStepIndicator;
