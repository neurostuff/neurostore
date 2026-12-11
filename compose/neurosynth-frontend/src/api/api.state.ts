import { LogoutOptions } from '@auth0/auth0-react';
import axios from 'axios';
import { Configuration as NeurostoreConfiguration } from 'neurostore-typescript-sdk';
import { Configuration as NeurosynthConfiguration } from 'neurosynth-compose-typescript-sdk';

const env = import.meta.env.VITE_APP_ENV as 'DEV' | 'STAGING' | 'PROD';
const NEUROSTORE_API_DOMAIN = import.meta.env.VITE_APP_NEUROSTORE_API_DOMAIN as string;
const NEUROSYNTH_API_DOMAIN = import.meta.env.VITE_APP_NEUROSYNTH_API_DOMAIN as string;

export const neurostoreConfig: NeurostoreConfiguration = new NeurostoreConfiguration({
    basePath: NEUROSTORE_API_DOMAIN,
    accessToken: '',
});

export const neurosynthConfig: NeurosynthConfiguration = new NeurosynthConfiguration({
    basePath: NEUROSYNTH_API_DOMAIN,
    accessToken: '',
});

export const axiosInstance = axios.create({
    headers: {
        'Content-Type': 'application/json; charset=utf-8',
        Accept: 'application/json',
    },
});

/**
 * Only for usage within the api folder.
 * For external usage, use the initAPISetAccessTokenFunc function.
 */
export let _getAccessTokenSilentlyFunc: (() => Promise<string>) | null = null;
export const _setAccessTokenSilentlyFunc = (getAccessTokenSilently: () => Promise<string>) => {
    _getAccessTokenSilentlyFunc = getAccessTokenSilently;
    _setAuthSettled();
};

/**
 * Resolves once Auth0 has said whether anyone is signed in. Requests wait for it, so that
 * one made while the session is still loading (a page opened at a project's link) is not
 * sent without the user's token. The API serves a record's owner only to that owner, so an
 * anonymous answer about the user's own private project reads as "not yours".
 */
let _resolveAuthSettled: () => void = () => {};
export const _authSettled: Promise<void> = new Promise((resolve) => {
    _resolveAuthSettled = resolve;
});
export const _setAuthSettled = () => _resolveAuthSettled();

export let _logoutFunc: ((opts?: LogoutOptions) => void) | null = null;
export const _setLogoutFunc = (logout: (opts?: LogoutOptions) => void) => {
    _logoutFunc = logout;
};
