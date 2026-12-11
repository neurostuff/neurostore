import { Style } from 'index';

const ComingSoonChipStyles: Style = {
    chip: {
        height: '18px',
        fontSize: '0.62rem',
        fontWeight: 700,
        letterSpacing: '0.04em',
    },
    dark: { backgroundColor: 'rgba(255,255,255,0.2)', color: 'rgba(255,255,255,0.88)' },
    light: { backgroundColor: 'rgba(0,0,0,0.06)', color: 'text.secondary' },
    labelWithChip: {
        display: 'flex',
        alignItems: 'center',
        gap: 1,
    },
};

export default ComingSoonChipStyles;
