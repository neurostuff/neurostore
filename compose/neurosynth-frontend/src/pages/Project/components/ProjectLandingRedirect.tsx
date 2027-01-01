import { Navigate, useParams } from 'react-router-dom';
import { useProjectHasSkippedCuration, useProjectId } from 'stores/projects/ProjectStore';

const ProjectLandingRedirect = () => {
    const { projectId } = useParams<{ projectId: string }>();
    const projectIdFromProject = useProjectId();
    const projectHasSkippedCuration = useProjectHasSkippedCuration();

    if (projectId !== projectIdFromProject) return null;

    return <Navigate replace to={projectHasSkippedCuration ? 'meta-analyses' : 'project'} />;
};

export default ProjectLandingRedirect;
