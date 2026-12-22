import { SaveQueueStatus } from 'helpers/SaveQueue';

export const isInsideProject = (pathname: string, projectId: string) =>
    pathname === `/projects/${projectId}` || pathname.startsWith(`/projects/${projectId}/`);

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
