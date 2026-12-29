import { Style } from '../..';

const LandingPageStyles: Style = {
    // stuff related to all page sections
    sectionContainer: {
        width: '100%',
        overflow: 'auto',
    },
    sectionContents: {
        width: '80%',
        margin: {
            xs: '2rem auto',
            md: '2rem auto',
            lg: '3rem auto',
            xl: '6rem auto',
        },
    },
    getStartedButton: {
        backgroundColor: 'white',
        color: 'primary.main',
        '&:hover': {
            backgroundColor: 'lightgray',
        },
    },
    // stuff related to card section
    cardsContainer: {
        width: '100%',
        display: 'flex',
        flexDirection: {
            xs: 'column',
            md: 'row',
        },
    },
    card: {
        width: '100%',
        textAlign: 'center',
        color: 'primary.main',
    },
    cardIcon: {
        marginBottom: '1rem',
        color: 'primary.main',
        fontSize: '4rem',
    },
    cardTitle: {
        fontWeight: 'bold',
        wordBreak: 'break-word',
        marginBottom: '1rem',
        textAlign: 'center',
    },
    // stuff related to bottom section logos
    logo: {
        width: '100px',
        height: '100px',
    },
    sponsorsImgContainer: {
        display: 'flex',
        justifyContent: { xs: 'center', lg: 'flex-start' },
        width: '100%',
        flexWrap: 'wrap',
    },
    sponsorLogoContainer: {
        width: {
            xs: '42%',
            lg: '21%',
        },
        padding: {
            xs: '4%',
            lg: '2%',
        },
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
    },
    sponsorLogo: {
        width: {
            xs: '160px',
            md: '200px',
        },
        display: 'block',
    },
};

export default LandingPageStyles;
