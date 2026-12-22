import { ErrorBoundary } from '@sentry/react';
import { act, render, screen } from '@testing-library/react';
import { Suspense, type ComponentType } from 'react';
import { clearUnloadHandlers, setUnloadHandler } from './BeforeUnload.helpers';
import {
    CHUNK_RELOAD_AT_KEY,
    handleVitePreloadError,
    installVitePreloadErrorHandler,
    lazyWithReload,
    resolveLazyModule,
} from './vitePreloadError.helpers';

function createPreloadErrorEvent(): Event {
    return new Event('vite:preloadError', { cancelable: true });
}

describe('vite preload error', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        window.sessionStorage.clear();
    });

    afterEach(() => {
        vi.runAllTimers();
        vi.useRealTimers();
        clearUnloadHandlers();
    });

    it('reloads on the first preload failure and cancels the error', () => {
        const reload = vi.fn();
        const event = createPreloadErrorEvent();

        handleVitePreloadError(event, reload);

        expect(reload).toHaveBeenCalledOnce();
        expect(event.defaultPrevented).toBe(true);
        expect(window.sessionStorage.getItem(CHUNK_RELOAD_AT_KEY)).not.toBeNull();
    });

    it('does not reload or cancel the error when a preload failed moments ago', () => {
        window.sessionStorage.setItem(CHUNK_RELOAD_AT_KEY, String(Date.now()));
        const reload = vi.fn();
        const event = createPreloadErrorEvent();

        handleVitePreloadError(event, reload);

        expect(reload).not.toHaveBeenCalled();
        expect(event.defaultPrevented).toBe(false);
    });

    it('reloads again after the guard window has passed', () => {
        window.sessionStorage.setItem(CHUNK_RELOAD_AT_KEY, String(Date.now() - 60_000));
        const reload = vi.fn();
        const event = createPreloadErrorEvent();

        handleVitePreloadError(event, reload);

        expect(reload).toHaveBeenCalledOnce();
        expect(event.defaultPrevented).toBe(true);
    });

    it('cancels further failures without reloading again while the reload is under way', () => {
        const reload = vi.fn();
        handleVitePreloadError(createPreloadErrorEvent(), reload);

        const secondEvent = createPreloadErrorEvent();
        handleVitePreloadError(secondEvent, reload);

        expect(reload).toHaveBeenCalledOnce();
        expect(secondEvent.defaultPrevented).toBe(true);
    });

    it('stops cancelling failures 5 seconds after a reload the user could have cancelled', () => {
        setUnloadHandler('project');
        const reload = vi.fn();
        handleVitePreloadError(createPreloadErrorEvent(), reload);

        vi.advanceTimersByTime(5_000);
        const lateEvent = createPreloadErrorEvent();
        handleVitePreloadError(lateEvent, reload);

        expect(reload).toHaveBeenCalledOnce();
        expect(lateEvent.defaultPrevented).toBe(false);
    });

    it('keeps cancelling failures during a slow reload when there are no unsaved changes', () => {
        const reload = vi.fn();
        handleVitePreloadError(createPreloadErrorEvent(), reload);

        vi.advanceTimersByTime(20_000);
        const lateEvent = createPreloadErrorEvent();
        handleVitePreloadError(lateEvent, reload);

        expect(reload).toHaveBeenCalledOnce();
        expect(lateEvent.defaultPrevented).toBe(true);
    });

    it('reloads once and cancels every vite:preloadError the installed listener gets during the reload', () => {
        const reload = vi.fn();
        vi.stubGlobal('location', { ...window.location, reload });
        let listener: EventListener | undefined;
        const addEventListenerSpy = vi.spyOn(window, 'addEventListener').mockImplementation((type, callback) => {
            if (type === 'vite:preloadError' && typeof callback === 'function') {
                listener = callback;
            }
        });

        installVitePreloadErrorHandler();
        addEventListenerSpy.mockRestore();

        const firstEvent = createPreloadErrorEvent();
        listener?.(firstEvent);

        expect(reload).toHaveBeenCalledOnce();
        expect(firstEvent.defaultPrevented).toBe(true);

        const secondEvent = createPreloadErrorEvent();
        listener?.(secondEvent);

        expect(reload).toHaveBeenCalledOnce();
        expect(secondEvent.defaultPrevented).toBe(true);
        vi.unstubAllGlobals();
    });
});

describe('resolveLazyModule', () => {
    it('resolves with the module when the dynamic import succeeded', async () => {
        const moduleObject = { default: () => null };

        await expect(resolveLazyModule(moduleObject)).resolves.toBe(moduleObject);
    });

    it('stays pending when a cancelled preload error resolved the import with undefined', async () => {
        const onSettled = vi.fn();
        resolveLazyModule(undefined).then(onSettled, onSettled);

        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(onSettled).not.toHaveBeenCalled();
    });
});

describe('lazyWithReload', () => {
    type PageModule = { default: ComponentType<object> };

    async function renderPage(factory: () => Promise<PageModule>) {
        const Page = lazyWithReload(factory);
        await act(async () => {
            render(
                <ErrorBoundary fallback={<div>error page</div>}>
                    <Suspense fallback={<div>loading</div>}>
                        <Page />
                    </Suspense>
                </ErrorBoundary>
            );
        });
    }

    const cancelledImport = () => Promise.resolve(undefined as unknown as PageModule);

    beforeEach(() => {
        vi.useFakeTimers();
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        clearUnloadHandlers();
    });

    it('renders the page when its chunk loads', async () => {
        await renderPage(() => Promise.resolve({ default: () => <div>page</div> }));

        expect(screen.getByText('page')).toBeInTheDocument();
    });

    it('shows the error page when the chunk fails and no reload was started', async () => {
        await renderPage(() => Promise.reject(new Error('chunk missing')));

        expect(screen.getByText('error page')).toBeInTheDocument();
    });

    it('shows the error page 5 seconds after a reload the user could have cancelled', async () => {
        setUnloadHandler('project');
        await renderPage(cancelledImport);

        await act(async () => vi.advanceTimersByTimeAsync(4_999));
        expect(screen.getByText('loading')).toBeInTheDocument();

        await act(async () => vi.advanceTimersByTimeAsync(1));
        expect(screen.getByText('error page')).toBeInTheDocument();
    });

    it('waits 30 seconds for a slow reload when there are no unsaved changes', async () => {
        await renderPage(cancelledImport);

        await act(async () => vi.advanceTimersByTimeAsync(29_999));
        expect(screen.getByText('loading')).toBeInTheDocument();

        await act(async () => vi.advanceTimersByTimeAsync(1));
        expect(screen.getByText('error page')).toBeInTheDocument();
    });
});
