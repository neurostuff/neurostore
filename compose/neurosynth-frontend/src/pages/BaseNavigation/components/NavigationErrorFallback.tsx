import { Box, Link, Typography } from '@mui/material';
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import BaseNavigationStyles from '../BaseNavigation.styles';

const NavigationErrorFallback = ({ resetError }: { resetError: () => void }) => {
    const { pathname } = useLocation();
    const [failedPathname] = useState(pathname);

    useEffect(() => {
        if (pathname !== failedPathname) resetError();
    }, [pathname, failedPathname, resetError]);

    return (
        <Box sx={BaseNavigationStyles.pagesContainer}>
            <Typography color="error">
                There was an error.{' '}
                <Link style={{ cursor: 'pointer' }} href="/" underline="hover">
                    Click here
                </Link>{' '}
                to go back to the home page.
            </Typography>
        </Box>
    );
};

export default NavigationErrorFallback;
