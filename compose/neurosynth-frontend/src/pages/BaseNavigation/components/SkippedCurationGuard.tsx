import { useGuard } from 'hooks';
import type { ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import {
    useProjectExtractionStudysetId,
    useProjectHasSkippedCuration,
    useProjectId,
} from 'stores/projects/ProjectStore';
import { getSkippedCurationMessage } from 'stores/projects/ProjectStore.helpers';

const SkippedCurationGuard = ({
    allowWithStudyset = false,
    children,
}: {
    allowWithStudyset?: boolean;
    children?: ReactNode;
}) => {
    const { projectId } = useParams<{ projectId: string }>();
    const projectIdFromProject = useProjectId();
    const projectHasSkippedCuration = useProjectHasSkippedCuration();
    const hasStudyset = !!useProjectExtractionStudysetId();
    const isBlocked =
        projectId === projectIdFromProject && projectHasSkippedCuration && !(allowWithStudyset && hasStudyset);

    useGuard(`/projects/${projectId}/project`, getSkippedCurationMessage(hasStudyset), isBlocked, false, true);

    if (isBlocked) return null;

    return <>{children}</>;
};

export default SkippedCurationGuard;
