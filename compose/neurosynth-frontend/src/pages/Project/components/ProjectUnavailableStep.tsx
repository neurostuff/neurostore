import { Box, Step, StepContent, StepLabel, StepProps, Typography } from '@mui/material';
import ProjectComponentsStyles from './Project.styles';

interface IUnavailableStep {
    title: string;
    description: string;
}

const ProjectUnavailableStep = ({
    title,
    description,
    children,
    ...stepProps
}: IUnavailableStep & Omit<StepProps, 'title'>) => (
    <Step {...stepProps} completed={false} disabled expanded sx={ProjectComponentsStyles.step}>
        <StepLabel>
            <Typography sx={{ color: 'muted.main' }} variant="h6">
                <b>{title}</b>: {description}
            </Typography>
        </StepLabel>
        {children && (
            <StepContent>
                <Box sx={{ marginLeft: '2rem' }}>{children}</Box>
            </StepContent>
        )}
    </Step>
);

export default ProjectUnavailableStep;
