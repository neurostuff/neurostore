import { useAuth0 } from '@auth0/auth0-react';
import { useEffect } from 'react';
import { initAPIAuthSettled, initAPISetAccessTokenFunc, initAPISetLogoutFunc } from 'api';

const useConfigureAPIWithAuth = () => {
    const { getAccessTokenSilently, logout, isAuthenticated, isLoading } = useAuth0();

    // Pass the getAccessTokenSilently function to use in a non react context (e.g. HTTP request interception)
    // Requests wait until this has run with the session loaded: see _authSettled.
    useEffect(() => {
        if (isLoading) return;
        if (isAuthenticated) {
            initAPISetAccessTokenFunc(getAccessTokenSilently);
            initAPISetLogoutFunc(logout);
        }
        initAPIAuthSettled();
    }, [getAccessTokenSilently, logout, isAuthenticated, isLoading]);
};

export default useConfigureAPIWithAuth;
