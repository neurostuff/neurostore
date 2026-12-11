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
    comingSoonMenuItem: {
        '&.Mui-disabled': { color: 'rgba(255, 255, 255, 0.5)' },
    },
    exploreGroup: {
        '& .MuiButtonGroup-grouped': { minWidth: 0 },
        '& .MuiButtonGroup-grouped:not(:last-of-type)': { borderColor: 'transparent' },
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
