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
};

export const AUTH_READY_TIMEOUT_MS = 10000;

let markAuthReady: () => void = () => {};
export const authReady = new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, AUTH_READY_TIMEOUT_MS);
    markAuthReady = () => {
        clearTimeout(timer);
        resolve();
    };
});
export const _markAuthReady = () => markAuthReady();

export let _logoutFunc: ((opts?: LogoutOptions) => void) | null = null;
export const _setLogoutFunc = (logout: (opts?: LogoutOptions) => void) => {
    _logoutFunc = logout;
};
