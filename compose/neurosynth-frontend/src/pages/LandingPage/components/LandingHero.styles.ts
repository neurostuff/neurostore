import { NAVBAR_HEIGHT } from 'components/Navbar/Navbar';
import { Style } from 'index';

const LandingHeroStyles: Style = {
    hero: {
        backgroundColor: 'primary.main',
        display: 'flex',
        alignItems: 'stretch',
        minHeight: { xs: 'auto', md: `max(calc(100vh - ${NAVBAR_HEIGHT}px), 720px)` },
    },
    textColumn: {
        flex: '1 1 62%',
        minWidth: 0,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        paddingX: { xs: '1.5rem', md: 0 },
        paddingLeft: { md: '6vw' },
        paddingRight: { md: '2.5rem' },
        paddingY: { xs: '2.5rem', md: 0 },
        paddingBottom: { md: '2rem' },
    },
    title: {
        color: 'primary.contrastText',
        fontWeight: 800,
        fontSize: '2rem',
        letterSpacing: '-0.02em',
        lineHeight: 1.2,
    },
    subtitle: {
        color: 'primary.contrastText',
        marginTop: 0.5,
        marginBottom: 2,
        opacity: 0.9,
    },
    stats: {
        marginTop: '1.4rem',
    },
    sections: {
        marginTop: { xs: '2.5rem', md: '3.5rem' },
    },
    brainColumn: {
        flex: '0 0 38%',
        alignSelf: 'center',
        height: 'min(60vh, 520px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#000',
        borderTopLeftRadius: '200px',
        borderBottomLeftRadius: '200px',
        paddingLeft: '4rem',
        overflow: 'hidden',
    },
};

export default LandingHeroStyles;
