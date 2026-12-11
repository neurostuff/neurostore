import { LogoutOptions } from '@auth0/auth0-react';
import './api.config';
import './api.state';
import { _setAccessTokenSilentlyFunc, _setAuthSettled, _setLogoutFunc } from './api.state';
import './axios.config';

export const initAPISetAccessTokenFunc = (getAccessTokenSilently: () => Promise<string>) => {
    _setAccessTokenSilentlyFunc(getAccessTokenSilently);
};

/** Auth0 has finished loading the session, signed in or not: requests need not wait any longer. */
export const initAPIAuthSettled = () => {
    _setAuthSettled();
};

export const initAPISetLogoutFunc = (logout: (opts?: LogoutOptions) => void) => {
    _setLogoutFunc(logout);
};
