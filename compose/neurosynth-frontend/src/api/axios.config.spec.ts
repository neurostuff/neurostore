import { vi, type Mock } from 'vitest';

vi.mock('notistack');
vi.mock('helpers/BeforeUnload.helpers', () => ({
    clearUnloadHandlers: vi.fn(),
}));

const configureInterceptors = async (getAccessTokenSilently: () => Promise<string>) => {
    const { axiosInstance, _setAccessTokenSilentlyFunc, _setLogoutFunc, _markAuthReady } = await import('./api.state');
    const logout = vi.fn();

    _setAccessTokenSilentlyFunc(getAccessTokenSilently);
    _setLogoutFunc(logout);
    _markAuthReady();
    await import('./axios.config');

    const { enqueueSnackbar } = await import('notistack');
    const { clearUnloadHandlers } = await import('helpers/BeforeUnload.helpers');
    return {
        axiosInstance,
        clearUnloadHandlers: clearUnloadHandlers as Mock,
        enqueueSnackbar: enqueueSnackbar as Mock,
        logout,
    };
};

const sentAuthorization = async (request: Promise<{ config: { headers: Record<string, unknown> } }>) =>
    (await request).config.headers['Authorization'];

describe('requests made while the session is still loading', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.resetModules();
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    const loadInterceptors = async () => {
        const state = await import('./api.state');
        await import('./axios.config');
        const adapter = vi.fn(async (config) => ({ data: {}, status: 200, statusText: 'OK', headers: {}, config }));
        state.axiosInstance.defaults.adapter = adapter;
        return { ...state, adapter };
    };

    it("wait for the session, then carry the user's token", async () => {
        const { axiosInstance, adapter, _setAccessTokenSilentlyFunc, _markAuthReady } = await loadInterceptors();

        const request = axiosInstance.get('/projects/abc');
        await vi.advanceTimersByTimeAsync(500);
        expect(adapter).not.toHaveBeenCalled();

        _setAccessTokenSilentlyFunc(vi.fn().mockResolvedValue('token'));
        _markAuthReady();

        expect(await sentAuthorization(request)).toBe('Bearer token');
    });

    it('go out without a token once nobody turns out to be signed in', async () => {
        const { axiosInstance, _markAuthReady } = await loadInterceptors();

        const request = axiosInstance.get('/projects/abc');
        _markAuthReady();

        expect(await sentAuthorization(request)).toBeUndefined();
    });

    it('go out without a token if the session never loads', async () => {
        const { axiosInstance, adapter, AUTH_READY_TIMEOUT_MS } = await loadInterceptors();

        const request = axiosInstance.get('/projects/abc');
        await vi.advanceTimersByTimeAsync(AUTH_READY_TIMEOUT_MS - 1);
        expect(adapter).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);

        expect(await sentAuthorization(request)).toBeUndefined();
    });

    it('go out at once after the session has failed to load in time', async () => {
        const { axiosInstance, adapter, AUTH_READY_TIMEOUT_MS } = await loadInterceptors();
        await vi.advanceTimersByTimeAsync(AUTH_READY_TIMEOUT_MS);

        axiosInstance.get('/projects/abc');
        await vi.advanceTimersByTimeAsync(0);

        expect(adapter).toHaveBeenCalledOnce();
    });
});

describe('axios auth interceptors', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.resetModules();
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it.each(['login_required', 'missing_refresh_token', 'invalid_grant'])(
        'logs out when token renewal fails with %s',
        async (authErrorCode) => {
            const authError = { error: authErrorCode };
            const { axiosInstance, clearUnloadHandlers, enqueueSnackbar, logout } = await configureInterceptors(
                vi.fn().mockRejectedValue(authError)
            );

            await expect(axiosInstance.get('/test')).rejects.toEqual(
                new Error('Error getting access token', { cause: authError })
            );
            expect(enqueueSnackbar).toHaveBeenCalledOnce();

            await vi.advanceTimersByTimeAsync(2500);

            expect(clearUnloadHandlers).toHaveBeenCalledOnce();
            expect(logout).toHaveBeenCalledWith({
                logoutParams: {
                    returnTo: window.location.origin,
                },
            });
        }
    );
});
