import { Style } from 'index';

const RecentItemsRowStyles: Style = {
    root: {
        paddingBottom: { xs: '1.5rem', md: '2rem' },
        marginBottom: { xs: '1.5rem', md: '2rem' },
        borderBottom: '1px solid',
        borderColor: 'divider',
    },
    header: {
        display: 'flex',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '0.5rem',
        marginBottom: '0.9rem',
    },
    title: {
        fontSize: '1.08rem',
        fontWeight: 800,
        letterSpacing: '-0.01em',
    },
    headerActions: {
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '0.75rem',
    },
    viewAll: {
        fontWeight: 600,
        textTransform: 'none',
    },
    error: {
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '0.75rem',
    },
    statusMessage: {
        color: 'text.secondary',
        fontSize: '0.9rem',
    },
    cards: {
        display: 'grid',
        gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))', md: 'repeat(4, minmax(0, 1fr))' },
        gap: '0.75rem',
    },
    card: {
        display: 'flex',
        flexDirection: 'column',
        minWidth: 0,
        borderRadius: '10px',
        border: '1px solid',
        borderColor: 'divider',
        backgroundColor: 'common.white',
        transition: 'border-color 140ms, background-color 140ms',
        '&:has(> button:hover)': {
            borderColor: 'primary.main',
            backgroundColor: 'rgba(0,0,0,0.02)',
        },
    },
    cardButton: {
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
        gap: '0.35rem',
        flexGrow: 1,
        width: '100%',
        minWidth: 0,
        padding: '0.9rem 1rem',
        border: 'none',
        borderRadius: 'inherit',
        backgroundColor: 'transparent',
        color: 'inherit',
        textAlign: 'left',
        font: 'inherit',
        cursor: 'pointer',
    },
    cardButtonAboveFooter: {
        flexGrow: 0,
        paddingBottom: '0.3rem',
    },
    cardFooter: {
        minWidth: 0,
        padding: '0 1rem 0.9rem',
    },
    cardName: {
        width: '100%',
        fontWeight: 700,
        fontSize: '0.95rem',
        lineHeight: 1.35,
        color: 'primary.main',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
    },
    cardUpdated: {
        fontSize: '0.78rem',
        color: 'text.secondary',
    },
    skeletonCard: {
        borderRadius: '10px',
        height: '74px',
    },
};

export default RecentItemsRowStyles;
