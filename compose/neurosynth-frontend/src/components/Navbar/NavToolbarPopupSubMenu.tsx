import { Box, Button, ButtonProps, Chip, ListItem, ListItemButton, ListItemText, Menu } from '@mui/material';
import HubSectionsStyles from 'components/Hub/HubSections.styles';
import { ReactNode, useState } from 'react';

export interface INavToolbarPopupSubMenu {
    buttonProps: ButtonProps;
    buttonLabel: ReactNode;
    compactOptions?: boolean;
    options: {
        label: string | React.ReactNode;
        secondary?: string;
        comingSoon?: boolean;
        onClick?: () => void;
    }[];
}

const NavToolbarPopupSubMenu = (props: INavToolbarPopupSubMenu) => {
    const [anchorEl, setAnchorEl] = useState<null | HTMLButtonElement>(null);
    const open = Boolean(anchorEl);

    const handleButtonPress = (event: React.MouseEvent<HTMLButtonElement>) => {
        setAnchorEl(event.currentTarget);
    };

    const handleCloseNavMenu = () => {
        setAnchorEl(null);
    };

    return (
        <>
            <Button {...props.buttonProps} onClick={handleButtonPress}>
                {props.buttonLabel}
            </Button>
            <Menu
                open={open}
                onClose={handleCloseNavMenu}
                anchorEl={anchorEl}
                MenuListProps={props.compactOptions ? { dense: true, sx: { py: 0.25 } } : undefined}
            >
                {props.options.map((option, index) => (
                    <ListItem key={index} disablePadding={props.compactOptions}>
                        <ListItemButton
                            dense={props.compactOptions}
                            disabled={option.comingSoon}
                            sx={props.compactOptions ? { py: 0.35, px: 1.25 } : undefined}
                            onClick={() => {
                                option.onClick?.();
                                handleCloseNavMenu();
                            }}
                        >
                            <ListItemText
                                primary={
                                    option.comingSoon ? (
                                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                            {option.label}
                                            <Chip
                                                label="Coming soon"
                                                size="small"
                                                sx={[
                                                    HubSectionsStyles.comingSoonTag,
                                                    HubSectionsStyles.lightComingSoonTag,
                                                ]}
                                            />
                                        </Box>
                                    ) : (
                                        option.label
                                    )
                                }
                                secondary={option?.secondary || ''}
                                primaryTypographyProps={props.compactOptions ? { variant: 'body2' } : undefined}
                                secondaryTypographyProps={props.compactOptions ? { variant: 'caption' } : undefined}
                            />
                        </ListItemButton>
                    </ListItem>
                ))}
            </Menu>
        </>
    );
};

export default NavToolbarPopupSubMenu;
