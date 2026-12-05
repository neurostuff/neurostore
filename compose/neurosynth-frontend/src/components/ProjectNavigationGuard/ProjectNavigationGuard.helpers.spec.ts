import { describe, expect, it } from 'vitest';
import { isInsideProject, shouldBlockProjectNavigation } from 'components/ProjectNavigationGuard/ProjectNavigationGuard.helpers';

describe('isInsideProject', () => {
    it.each([
        ['/projects/p1', true],
        ['/projects/p1/curation', true],
        ['/projects/p1/extraction/studies/s1/edit', true],
        ['/projects', false],
        ['/projects/p10', false], // a different project whose id starts the same
        ['/', false],
    ])('%s -> %s', (path, expected) => {
        expect(isInsideProject(path, 'p1')).toBe(expected);
    });
});

describe('shouldBlockProjectNavigation', () => {
    const base = {
        projectId: 'p1',
        queueStatus: 'scheduled' as const,
        currentPathname: '/projects/p1/curation',
        nextPathname: '/projects',
    };

    it('blocks leaving the project while anything is unsent', () => {
        for (const queueStatus of ['scheduled', 'flushing', 'retrying', 'failed', 'conflict'] as const) {
            expect(shouldBlockProjectNavigation({ ...base, queueStatus })).toBe(true);
        }
    });

    it('does not block when the queue is idle or missing', () => {
        expect(shouldBlockProjectNavigation({ ...base, queueStatus: 'idle' })).toBe(false);
        expect(shouldBlockProjectNavigation({ ...base, queueStatus: undefined })).toBe(false);
    });

    it('does not block moves within the project', () => {
        expect(shouldBlockProjectNavigation({ ...base, nextPathname: '/projects/p1/extraction' })).toBe(false);
    });

    it('does not block when no project is loaded or the user is already outside it', () => {
        expect(shouldBlockProjectNavigation({ ...base, projectId: undefined })).toBe(false);
        expect(shouldBlockProjectNavigation({ ...base, currentPathname: '/projects' })).toBe(false);
    });
});
