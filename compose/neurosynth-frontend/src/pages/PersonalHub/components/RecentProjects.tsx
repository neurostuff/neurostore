import { useAuth0 } from '@auth0/auth0-react';
import CreateProjectButton from 'components/Buttons/CreateProjectButton';
import ProjectOriginChip from 'components/ProjectOriginChip';
import { useAgentActivitySummaries } from 'hooks/agentActivity/useAgentActivity';
import { projectHomePath } from 'hooks/projects/projectHomePath';
import useGetProjects, { ProjectSearchCriteria } from 'hooks/projects/useGetProjects';
import { SortBy } from 'pages/Study/Study.types';
import ProjectStepIndicator from './ProjectStepIndicator';
import { RECENT_ITEMS_COUNT } from '../PersonalHub.consts';
import RecentItemsRow from './RecentItemsRow';

const RECENT_PROJECTS_CRITERIA = new ProjectSearchCriteria(
    1,
    RECENT_ITEMS_COUNT,
    undefined,
    undefined,
    undefined,
    SortBy.LASTUPDATED,
    true
);

const RecentProjects = () => {
    const { user } = useAuth0();
    const {
        data: projects,
        isLoading,
        isError,
        refetch,
    } = useGetProjects(RECENT_PROJECTS_CRITERIA, user?.sub, !!user?.sub);
    // One request for the agent chips of every card, as on the projects page.
    const projectIds = (projects || []).map((project) => project.id).filter(Boolean) as string[];
    const { data: agentSummaries, isSuccess: agentSummariesLoaded } = useAgentActivitySummaries('projects', projectIds);

    return (
        <RecentItemsRow
            title="Recent projects"
            isLoading={isLoading}
            isError={isError}
            errorMessage="Couldn't load your projects."
            onRetry={() => refetch()}
            viewAll={{ label: 'View all projects', href: '/projects' }}
            headerAction={<CreateProjectButton />}
            emptyMessage="No projects yet"
            items={(projects || []).map((project) => ({
                id: project.id || '',
                name: project.name || '',
                updatedAt: project.updated_at || project.created_at,
                href: projectHomePath(project),
                details: (
                    <>
                        <ProjectOriginChip
                            recordId={project.id}
                            origin={project.provenance?.origin}
                            summary={agentSummariesLoaded ? (agentSummaries.get(project.id || '') ?? null) : null}
                        />
                        <ProjectStepIndicator project={project} />
                    </>
                ),
            }))}
        />
    );
};

export default RecentProjects;
