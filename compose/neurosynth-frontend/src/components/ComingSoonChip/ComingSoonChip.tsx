import { Chip } from '@mui/material';
import ComingSoonChipStyles from './ComingSoonChip.styles';

const ComingSoonChip = ({ tone }: { tone: 'dark' | 'light' }) => (
    <Chip label="Coming soon" size="small" sx={[ComingSoonChipStyles.chip, ComingSoonChipStyles[tone]]} />
);

export default ComingSoonChip;
