import { useAuth0 } from '@auth0/auth0-react';
import { KeyboardArrowDownOutlined, Menu, OpenInNew } from '@mui/icons-material';
import {
    Box,
    Chip,
    Drawer,
    IconButton,
    List,
    ListItem,
    ListItemButton,
    ListItemIcon,
    ListItemText,
    Toolbar,
    Typography,
} from '@mui/material';
import HubSectionsStyles from 'components/Hub/HubSections.styles';
import { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import DrawerToggleMenu from './DrawerToggleSubMenu';
import { INav } from './Navbar';
import NavbarStyles from './Navbar.styles';

const ComingSoonItem = ({ label }: { label: string }) => (
    <ListItem>
        <ListItemButton disabled>
            <ListItemIcon />
            <ListItemText primaryTypographyProps={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                {label}
                <Chip
                    label="Coming soon"
                    size="small"
                    sx={[HubSectionsStyles.comingSoonTag, HubSectionsStyles.lightComingSoonTag]}
                />
            </ListItemText>
        </ListItemButton>
    </ListItem>
);

const NavDrawer = (props: INav) => {
    const { isAuthenticated } = useAuth0();
    const [isOpen, setIsOpen] = useState(false);
    const navigate = useNavigate();

    return (
        <Toolbar>
            <Box
                component={NavLink}
                to="/"
                sx={[NavbarStyles.logoContainer, { flexGrow: 1, justifyContent: 'flex-end' }]}
            >
                <img style={NavbarStyles.logo as any} alt="neurosynth logo" src="/static/synth.png" />
                <Typography sx={NavbarStyles.logoText}>neurosynth</Typography>
            </Box>
            <Box sx={{ flexGrow: 1, justifyContent: 'flex-end', display: 'flex' }}>
                <IconButton onClick={() => setIsOpen(true)}>
                    <Menu />
                </IconButton>
            </Box>
            <Drawer anchor="right" open={isOpen} onClose={() => setIsOpen(false)}>
                <List sx={{ width: '260px' }}>
                    <DrawerToggleMenu labelText="EXPLORE">
                        <List>
                            <ListItem>
                                <ListItemButton onClick={() => navigate('/base-studies')}>
                                    <ListItemIcon />
                                    <ListItemText primary="STUDIES" />
                                </ListItemButton>
                            </ListItem>
                            <ComingSoonItem label="DECODE" />
                            <ComingSoonItem label="LOCATION SEARCH" />
                        </List>
                    </DrawerToggleMenu>
                    {isAuthenticated ? (
                        <DrawerToggleMenu labelText="COMPOSE">
                            <List>
                                <ListItem>
                                    <ListItemButton onClick={() => navigate('/projects')}>
                                        <ListItemIcon />
                                        <ListItemText primary="MY PROJECTS" />
                                    </ListItemButton>
                                </ListItem>
                                <ComingSoonItem label="MY META-ANALYSES" />
                            </List>
                        </DrawerToggleMenu>
                    ) : (
                        <ListItem>
                            <ListItemButton onClick={props.onLogin}>
                                <ListItemIcon>
                                    <KeyboardArrowDownOutlined />
                                </ListItemIcon>
                                <ListItemText primary="COMPOSE" />
                            </ListItemButton>
                        </ListItem>
                    )}
                    <ComingSoonItem label="DATA STORIES" />
                    <ComingSoonItem label="TEAM" />
                    <DrawerToggleMenu labelText="Help">
                        <List>
                            <ListItem>
                                <ListItemButton
                                    onClick={() => window.open('https://neurostuff.github.io/compose-docs/', '_blank')}
                                >
                                    <ListItemIcon />
                                    <ListItemText primaryTypographyProps={{ display: 'flex', alignItems: 'center' }}>
                                        Documentation <OpenInNew fontSize="small" sx={{ ml: 1 }} />
                                    </ListItemText>
                                </ListItemButton>
                            </ListItem>
                            <ListItem>
                                <ListItemButton onClick={() => navigate('/help')}>
                                    <ListItemIcon />
                                    <ListItemText primary="Get Help" />
                                </ListItemButton>
                            </ListItem>
                        </List>
                    </DrawerToggleMenu>
                    {/* <ListItem>
                        <Button
                            sx={{ display: 'flex', padding: '8px 16px', width: '100%' }}
                            target="_blank"
                            rel="noreferrer"
                            href="https://neurostuff.github.io/neurostore/"
                        >
                            <ListItemIcon>
                                <OpenInNewIcon />
                            </ListItemIcon>
                            <ListItemText primary="DOCS" sx={{ color: 'black' }} />
                        </Button>
                    </ListItem> */}
                    <ListItem>
                        <ListItemButton
                            onClick={() => {
                                if (isAuthenticated) {
                                    props.onLogout();
                                } else {
                                    props.onLogin();
                                }
                            }}
                        >
                            <ListItemIcon />
                            <ListItemText
                                sx={{
                                    color: isAuthenticated ? '' : 'warning.dark',
                                }}
                                primary={isAuthenticated ? 'LOGOUT' : 'SIGN IN/SIGN UP'}
                            />
                        </ListItemButton>
                    </ListItem>
                </List>
            </Drawer>
        </Toolbar>
    );
};

export default NavDrawer;
