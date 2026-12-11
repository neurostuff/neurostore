import { Style } from 'index';

const NavToolbarStyles: Style = {
    menuItemColor: {
        color: 'primary.contrastText',
        '&:hover': { backgroundColor: '#00689f' },
    },
    menuItemPadding: {
        paddingLeft: {
            md: '10px',
            lg: '15px',
        },
        paddingRight: {
            md: '10px',
            lg: '15px',
        },
    },
    menuItem: {
        fontSize: {
            xs: '0.7rem',
            lg: '1rem',
        },
    },
    comingSoonWrapper: {
        display: 'flex',
    },
    comingSoonMenuItem: {
        '&.Mui-disabled': { color: 'rgba(255, 255, 255, 0.5)' },
    },
    exploreGroup: {
        '& .MuiButtonGroup-grouped': { minWidth: 0 },
        '& .MuiButtonGroup-firstButton, & .MuiButtonGroup-firstButton.Mui-disabled': {
            borderColor: 'rgba(255, 255, 255, 0.3)',
        },
    },
    exploreArrow: {
        paddingLeft: '2px',
        paddingRight: '2px',
    },
    createProjectButton: {
        width: {
            sm: '136px',
            lg: '170px',
        },
    },
};

export default NavToolbarStyles;
