import { useProjectId, useProjectSynthesizerReview } from 'stores/projects/ProjectStore';
import { Navigate, useParams } from 'react-router-dom';

const ProjectIndexRedirect = () => {
    const { projectId } = useParams<{ projectId: string }>();
    const loadedId = useProjectId();
    const hasReview = !!useProjectSynthesizerReview();
    if (loadedId !== projectId) return null;
    return <Navigate replace to={hasReview ? 'review' : 'project'} />;
};

export default ProjectIndexRedirect;
