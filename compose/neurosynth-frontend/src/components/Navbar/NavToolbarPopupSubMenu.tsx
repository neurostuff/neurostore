import { Box, Button, ButtonProps, ListItem, ListItemButton, ListItemText, Menu } from '@mui/material';
import ComingSoonChip from 'components/ComingSoonChip/ComingSoonChip';
import ComingSoonChipStyles from 'components/ComingSoonChip/ComingSoonChip.styles';
import { ReactNode, useState } from 'react';

type NavMenuOption = {
    label: string | React.ReactNode;
    secondary?: string;
} & ({ onClick: () => void; comingSoon?: never } | { comingSoon: true; onClick?: never });

export interface INavToolbarPopupSubMenu {
    buttonProps: ButtonProps;
    buttonLabel: ReactNode;
    compactOptions?: boolean;
    options: NavMenuOption[];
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
                                        <Box sx={ComingSoonChipStyles.labelWithChip}>
                                            {option.label}
                                            <ComingSoonChip tone="light" />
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
