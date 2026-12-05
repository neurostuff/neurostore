import { SaveQueueStatus } from 'helpers/SaveQueue';

export const isInsideProject = (pathname: string, projectId: string) =>
    pathname === `/projects/${projectId}` || pathname.startsWith(`/projects/${projectId}/`);

/**
 * Hold a navigation only when it leaves the project's pages while there is something unsent.
 * Moving between pages of the same project does not need a save: the store and queue persist.
 */
export const shouldBlockProjectNavigation = (args: {
    projectId: string | undefined;
    queueStatus: SaveQueueStatus | undefined;
    currentPathname: string;
    nextPathname: string;
}) => {
    const { projectId, queueStatus, currentPathname, nextPathname } = args;
    if (!projectId || !queueStatus || queueStatus === 'idle') return false;
    if (!isInsideProject(currentPathname, projectId)) return false;
    return !isInsideProject(nextPathname, projectId);
};
