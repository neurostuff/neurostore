import { Style } from 'index';

const LandingBrainViewerStyles: Style = {
    carousel: {
        width: '100%',
    },
    viewport: {
        position: 'relative',
        width: '100%',
        height: 320,
        borderRadius: 2.5,
        overflow: 'hidden',
        backgroundColor: '#000000',
    },
    loading: {
        position: 'absolute',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: 'common.white',
        typography: 'body2',
    },
    arrow: {
        position: 'absolute',
        top: '50%',
        transform: 'translateY(-50%)',
        color: 'common.white',
        backgroundColor: 'rgba(0,0,0,0.35)',
        '&:hover': { backgroundColor: 'rgba(0,0,0,0.5)' },
    },
    dots: {
        display: 'flex',
        justifyContent: 'center',
        gap: 1,
        marginTop: 1.5,
        minHeight: 8,
    },
    dot: {
        width: 8,
        height: 8,
        borderRadius: 4,
        border: 'none',
        padding: 0,
        cursor: 'pointer',
        transition: 'width 200ms ease, background-color 200ms ease',
        backgroundColor: 'rgba(255, 255, 255, 0.35)',
    },
    activeDot: {
        width: 18,
        backgroundColor: 'common.white',
    },
    label: {
        marginTop: 2,
        minHeight: '2rem',
        textAlign: 'center',
        color: 'common.white',
        fontSize: '1.2rem',
        fontWeight: 700,
    },
    staticImage: {
        width: '100%',
        maxWidth: '520px',
        display: 'block',
        margin: '0 auto',
    },
};

export default LandingBrainViewerStyles;
