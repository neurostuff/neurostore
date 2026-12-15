import { useProjectId, useProjectSynthesizerReview } from 'stores/projects/ProjectStore';
import { Navigate, useParams } from 'react-router-dom';

/** /projects/:id opens a project on its Review tab when it has one, otherwise on the project. */
const ProjectIndexRedirect = () => {
    const { projectId } = useParams<{ projectId: string }>();
    const loadedId = useProjectId();
    const hasReview = !!useProjectSynthesizerReview();
    // Wait for this project to be in the store, so the choice is made on its own provenance.
    if (loadedId !== projectId) return null;
    return <Navigate replace to={hasReview ? 'review' : 'project'} />;
};

export default ProjectIndexRedirect;
