import { Style } from 'index';

const LandingSearchBarStyles: Style = {
    root: {
        backgroundColor: 'common.white',
        borderRadius: 1.5,
        boxShadow: '0 10px 30px rgba(0, 40, 70, 0.18)',
        '& .MuiOutlinedInput-root': {
            borderRadius: 1.5,
            fontSize: '1.05rem',
            backgroundColor: 'common.white',
            '& fieldset': { borderColor: 'transparent' },
            '&:hover fieldset': { borderColor: 'transparent' },
            '&.Mui-focused fieldset': { borderColor: 'rgba(255,255,255,0.55)' },
        },
    },
};

export default LandingSearchBarStyles;
