import { useAuth0 } from '@auth0/auth0-react';
import { KeyboardArrowDown, OpenInNew } from '@mui/icons-material';
import { Box, Button, ButtonGroup, Toolbar, Tooltip, Typography } from '@mui/material';
import NeurosynthAvatar from 'components/Navbar/NeurosynthAvatar';
import { NavLink, useNavigate } from 'react-router-dom';
import NavToolbarPopupSubMenu from './NavToolbarPopupSubMenu';
import { INav } from './Navbar';
import NavbarStyles from './Navbar.styles';
import NavToolbarStyles from './NavToolbar.styles';

const MENU_ITEM_SX = [NavToolbarStyles.menuItemColor, NavToolbarStyles.menuItemPadding, NavToolbarStyles.menuItem];

const ComingSoonButton = ({ label }: { label: string }) => (
    <Tooltip title="Coming soon">
        <Box component="span" sx={NavToolbarStyles.comingSoonWrapper}>
            <Button disabled sx={[...MENU_ITEM_SX, NavToolbarStyles.comingSoonMenuItem]}>
                {label}
            </Button>
        </Box>
    </Tooltip>
);

const NavToolbar = (props: INav) => {
    const { isAuthenticated } = useAuth0();
    const navigate = useNavigate();

    return (
        <Toolbar disableGutters>
            <Box sx={NavbarStyles.toolbar}>
                <Box sx={{ display: 'flex', alignItems: 'center' }}>
                    <Box component={NavLink} to="/" sx={NavbarStyles.logoContainer}>
                        <Box component="img" sx={NavbarStyles.logo} alt="neurosynth logo" src="/static/synth.png" />
                        <Typography sx={NavbarStyles.logoText}>neurosynth</Typography>
                    </Box>
                </Box>

                <Box sx={{ display: 'flex', alignItems: 'center' }}>
                    <ButtonGroup variant="text" sx={NavToolbarStyles.exploreGroup}>
                        <ComingSoonButton label="explore" />
                        <NavToolbarPopupSubMenu
                            buttonProps={{
                                'aria-label': 'Open explore menu',
                                sx: [...MENU_ITEM_SX, NavToolbarStyles.exploreArrow],
                            }}
                            options={[
                                { label: 'Studies', onClick: () => navigate('/base-studies') },
                                { label: 'Decode', comingSoon: true },
                                { label: 'Location search', comingSoon: true },
                            ]}
                            buttonLabel={<KeyboardArrowDown />}
                        />
                    </ButtonGroup>

                    {isAuthenticated ? (
                        <NavToolbarPopupSubMenu
                            buttonProps={{ sx: MENU_ITEM_SX, endIcon: <KeyboardArrowDown /> }}
                            options={[
                                { label: 'My projects', onClick: () => navigate('/projects') },
                                { label: 'My meta-analyses', comingSoon: true },
                            ]}
                            buttonLabel="compose"
                        />
                    ) : (
                        <Button sx={MENU_ITEM_SX} endIcon={<KeyboardArrowDown />} onClick={props.onLogin}>
                            compose
                        </Button>
                    )}

                    <ComingSoonButton label="data stories" />
                    <ComingSoonButton label="team" />

                    <NavToolbarPopupSubMenu
                        buttonProps={{ sx: MENU_ITEM_SX, endIcon: <KeyboardArrowDown /> }}
                        options={[
                            {
                                label: (
                                    <Box sx={{ display: 'flex', alignItems: 'center' }}>
                                        Documentation <OpenInNew fontSize="small" sx={{ ml: 1 }} />
                                    </Box>
                                ),
                                onClick: () => window.open('https://neurostuff.github.io/compose-docs/', '_blank'),
                            },
                            {
                                label: 'Get Help',
                                onClick: () => navigate('/help'),
                            },
                        ]}
                        buttonLabel="help"
                    />
                    <NeurosynthAvatar onLogout={props.onLogout} onLogin={props.onLogin} />
                </Box>
            </Box>
        </Toolbar>
    );
};

export default NavToolbar;
