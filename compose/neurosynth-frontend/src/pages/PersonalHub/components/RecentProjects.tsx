import { useAuth0 } from '@auth0/auth0-react';
import CreateProjectButton from 'components/Buttons/CreateProjectButton';
import { INeurosynthProjectReturn } from 'hooks/projects/Project.types';
import useGetProjects, { ProjectSearchCriteria } from 'hooks/projects/useGetProjects';
import { SortBy } from 'pages/Study/Study.types';
import ProjectMetaAnalysesList from './ProjectMetaAnalysesList';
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

const projectPath = (project: INeurosynthProjectReturn) =>
    project.provenance?.metaAnalysisMetadata?.canEditMetaAnalyses
        ? `/projects/${project.id}/meta-analyses`
        : `/projects/${project.id}`;

const RecentProjects = () => {
    const { user } = useAuth0();
    const {
        data: projects,
        isLoading,
        isError,
        refetch,
    } = useGetProjects(RECENT_PROJECTS_CRITERIA, user?.sub, !!user?.sub);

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
                href: projectPath(project),
                details: <ProjectStepIndicator project={project} />,
                footer: <ProjectMetaAnalysesList project={project} />,
            }))}
        />
    );
};

export default RecentProjects;
