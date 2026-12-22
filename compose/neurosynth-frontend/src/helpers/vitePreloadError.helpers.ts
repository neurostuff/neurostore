import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import { hasUnsavedChanges } from './BeforeUnload.helpers';

export const CHUNK_RELOAD_AT_KEY = 'chunk-reload-at';

const CHUNK_RELOAD_GUARD_MS = 10_000;

const CANCELLABLE_RELOAD_TIMEOUT_MS = 5_000;

const SLOW_RELOAD_TIMEOUT_MS = 30_000;

let isReloadUnderWay = false;

function getReloadTimeoutMs(): number {
    return hasUnsavedChanges() ? CANCELLABLE_RELOAD_TIMEOUT_MS : SLOW_RELOAD_TIMEOUT_MS;
}

/**
 * Vite rethrows the load error unless the event is cancelled. One page can fire several
 * events: one per failed CSS preload, and one if the import itself fails.
 */
export function handleVitePreloadError(
    event: Pick<Event, 'preventDefault'>,
    reload: () => void = () => window.location.reload()
): void {
    if (isReloadUnderWay) {
        event.preventDefault();
        return;
    }

    const lastReloadAt = Number(window.sessionStorage.getItem(CHUNK_RELOAD_AT_KEY) ?? '0');
    const reloadedRecently = Number.isFinite(lastReloadAt) && Date.now() - lastReloadAt < CHUNK_RELOAD_GUARD_MS;
    if (reloadedRecently) return;

    window.sessionStorage.setItem(CHUNK_RELOAD_AT_KEY, String(Date.now()));
    event.preventDefault();
    isReloadUnderWay = true;
    reload();
    setTimeout(() => {
        isReloadUnderWay = false;
    }, getReloadTimeoutMs());
}

/**
 * Vite resolves a failed import with undefined when its vite:preloadError event was cancelled.
 * The user can also cancel the reload, but only when unsaved changes make the browser prompt.
 */
export function resolveLazyModule<T>(moduleObject: T | undefined): Promise<T> {
    if (moduleObject === undefined || moduleObject === null) {
        return new Promise<T>((_, reject) => {
            setTimeout(
                () => reject(new Error('Page did not reload after a chunk failed to load')),
                getReloadTimeoutMs()
            );
        });
    }
    return Promise.resolve(moduleObject);
}

export function lazyWithReload<P extends object>(
    factory: () => Promise<{ default: ComponentType<P> }>
): LazyExoticComponent<ComponentType<P>> {
    return lazy(() => factory().then(resolveLazyModule));
}

export function installVitePreloadErrorHandler(): void {
    window.addEventListener('vite:preloadError', (event) => {
        handleVitePreloadError(event);
    });
}
