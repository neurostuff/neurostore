import { Psychology } from '@mui/icons-material';
import { Chip, ChipProps, Tooltip } from '@mui/material';
import { IProjectOrigin } from 'hooks/projects/Project.types';

const ORIGIN_LABELS: Record<string, string> = {
    synthesizer: 'Synthesizer',
};

const describeProjectOrigin = (origin: IProjectOrigin): string => {
    const label = ORIGIN_LABELS[origin.source];
    const judges = origin.judges?.model ? ` Judged by ${origin.judges.model}.` : '';
    const pushed = origin.pushed_at ? new Date(origin.pushed_at) : undefined;
    const pushedOn = pushed && !isNaN(pushed.getTime()) ? ` Pushed ${pushed.toLocaleDateString()}.` : '';
    return `Screened and extracted by an AI agent with ${label}, then pushed here.${judges}${pushedOn}`;
};

/**
 * Marks a project that an AI agent made with Synthesizer and pushed here. Renders nothing
 * for a project made in this app, or for a source this app does not know.
 */
const ProjectOriginChip = ({ origin, ...chipProps }: { origin?: IProjectOrigin } & ChipProps) => {
    if (!origin || !ORIGIN_LABELS[origin.source]) return null;

    return (
        <Tooltip title={describeProjectOrigin(origin)} placement="top">
            <Chip
                label={ORIGIN_LABELS[origin.source]}
                icon={<Psychology />}
                variant="outlined"
                size="small"
                {...chipProps}
                sx={{
                    color: '#50b9db',
                    borderColor: '#50b9db',
                    '.MuiChip-icon': { color: '#50b9db' },
                    ...chipProps.sx,
                }}
            />
        </Tooltip>
    );
};

export default ProjectOriginChip;
