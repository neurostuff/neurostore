import { Step, StepLabel, StepProps, Typography } from '@mui/material';
import ProjectComponentsStyles from './Project.styles';

interface IUnavailableStep {
    title: string;
    description: string;
}

const ProjectUnavailableStep = ({ title, description, ...stepProps }: IUnavailableStep & Omit<StepProps, 'title'>) => (
    <Step {...stepProps} completed={false} disabled sx={ProjectComponentsStyles.step}>
        <StepLabel>
            <Typography sx={{ color: 'muted.main' }} variant="h6">
                <b>{title}</b>: {description}
            </Typography>
        </StepLabel>
    </Step>
);

export default ProjectUnavailableStep;
