import { Style } from 'index';

const GlobalStyles: Style = {
    colorPulseAnimation: {
        animation: 'pulse 2s infinite',
        '@keyframes pulse': {
            '0%': {
                backgroundColor: 'success.light',
                color: 'white',
            },
            '50%': {
                backgroundColor: 'success.dark',
                color: 'white',
            },
            '100%': {
                backgroundColor: 'success.light',
                color: 'white',
            },
        },
    },
};

export const TYPE_SCALE = {
    title: '1.125rem',
    heading: '1.0625rem',
    body: '0.9375rem',
    meta: '0.8125rem',
} as const;

export default GlobalStyles;
