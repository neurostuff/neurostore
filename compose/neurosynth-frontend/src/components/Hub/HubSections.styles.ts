import { Style } from 'index';

const HubSectionsStyles: Style = {
    sections: {
        display: 'grid',
        gridAutoFlow: { xs: 'row', lg: 'column' },
        gridAutoColumns: 'minmax(0, 1fr)',
        gridTemplateRows: { lg: 'auto auto' },
        columnGap: '1.5rem',
        rowGap: '0.55rem',
    },
    sectionTitle: {
        fontWeight: 700,
        fontSize: '0.92rem',
        letterSpacing: '-0.01em',
        paddingBottom: '0.6rem',
        marginBottom: '0.25rem',
        marginTop: { xs: '1rem', lg: 0 },
        borderBottom: '2px solid',
    },
    sectionTiles: {
        display: 'flex',
        flexDirection: 'column',
        gap: '0.45rem',
    },
    tile: {
        display: 'flex',
        alignItems: 'flex-start',
        gap: '0.65rem',
        padding: '0.8rem 0.85rem',
        borderRadius: '10px',
        border: '1px solid',
        textAlign: 'left',
        font: 'inherit',
        cursor: 'pointer',
        transition: 'background-color 140ms, border-color 140ms',
    },
    tileDisabled: {
        cursor: 'default',
        opacity: 0.75,
    },
    tileLabelRow: {
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '0.4rem',
    },
    tileLabel: {
        fontWeight: 700,
        fontSize: '0.85rem',
        lineHeight: 1.35,
    },
    tileDescription: {
        fontSize: '0.75rem',
        lineHeight: 1.45,
        marginTop: '0.15rem',
    },
    comingSoonTag: {
        height: '18px',
        fontSize: '0.62rem',
        fontWeight: 700,
        letterSpacing: '0.04em',
    },
    darkTitle: { color: 'primary.contrastText' },
    darkDescription: { color: 'rgba(255,255,255,0.72)' },
    darkComingSoonTag: { backgroundColor: 'rgba(255,255,255,0.2)', color: 'rgba(255,255,255,0.88)' },
    lightTitle: { color: 'text.primary' },
    lightDescription: { color: 'text.secondary' },
    lightComingSoonTag: { backgroundColor: 'rgba(0,0,0,0.06)', color: 'text.secondary' },
};

export default HubSectionsStyles;
