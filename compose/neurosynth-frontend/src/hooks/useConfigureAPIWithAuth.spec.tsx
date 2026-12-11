import { useAuth0 } from '@auth0/auth0-react';
import { renderHook } from '@testing-library/react';
import { initAPIAuthSettled, initAPISetAccessTokenFunc, initAPISetLogoutFunc } from 'api';
import { vi, type Mock } from 'vitest';
import useConfigureAPIWithAuth from './useConfigureAPIWithAuth';

vi.mock('@auth0/auth0-react', () => ({ useAuth0: vi.fn() }));
vi.mock('api', () => ({
    initAPIAuthSettled: vi.fn(),
    initAPISetAccessTokenFunc: vi.fn(),
    initAPISetLogoutFunc: vi.fn(),
}));

const auth = (state: { isLoading: boolean; isAuthenticated: boolean }) => {
    const getAccessTokenSilently = vi.fn();
    (useAuth0 as Mock).mockReturnValue({ ...state, getAccessTokenSilently, logout: vi.fn() });
    return getAccessTokenSilently;
};

describe('useConfigureAPIWithAuth', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('keeps requests waiting while the session is loading', () => {
        auth({ isLoading: true, isAuthenticated: false });

        renderHook(() => useConfigureAPIWithAuth());

        expect(initAPIAuthSettled).not.toHaveBeenCalled();
        expect(initAPISetAccessTokenFunc).not.toHaveBeenCalled();
    });

    it('hands the API the token function before releasing requests for a signed-in user', () => {
        const getAccessTokenSilently = auth({ isLoading: false, isAuthenticated: true });

        renderHook(() => useConfigureAPIWithAuth());

        expect(initAPISetAccessTokenFunc).toHaveBeenCalledWith(getAccessTokenSilently);
        expect(initAPISetLogoutFunc).toHaveBeenCalled();
        expect((initAPISetAccessTokenFunc as Mock).mock.invocationCallOrder[0]).toBeLessThan(
            (initAPIAuthSettled as Mock).mock.invocationCallOrder[0]
        );
    });

    it('releases requests without a token when nobody is signed in', () => {
        auth({ isLoading: false, isAuthenticated: false });

        renderHook(() => useConfigureAPIWithAuth());

        expect(initAPIAuthSettled).toHaveBeenCalledOnce();
        expect(initAPISetAccessTokenFunc).not.toHaveBeenCalled();
    });
});
