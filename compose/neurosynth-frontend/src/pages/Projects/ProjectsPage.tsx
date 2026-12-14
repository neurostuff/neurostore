import { useAuth0 } from '@auth0/auth0-react';
import { Box, Typography } from '@mui/material';
import CreateProjectButton from 'components/Buttons/CreateProjectButton';
import ProjectsSearchContainer from 'components/Search/ProjectsSearchContainer';
import StateHandlerComponent from 'components/StateHandlerComponent/StateHandlerComponent';
import { useAgentActivitySummaries } from 'hooks/agentActivity/useAgentActivity';
import { INeurosynthProjectReturn } from 'hooks/projects/Project.types';
import useSearchProjects from 'pages/Projects/hooks/useSearchProjects';
import ProjectsPageStyles from './ProjectsPage.styles';
import ProjectsPageCard from './components/ProjectsPageCard';
import ProjectsPageEmptyState from './components/ProjectsPageEmptyState';

const ProjectsPage = () => {
    const { user } = useAuth0();

    const {
        handlePageChange,
        handleRowsPerPageChange,
        handleSearch,
        isError,
        isLoading,
        projectsResponse,
        pageSize,
        pageOfResults,
    } = useSearchProjects(user?.sub);
    const projectIds = (projectsResponse?.results || []).map((project) => project?.id).filter(Boolean) as string[];
    // One request for the agent chips of every card on the page.
    const { data: agentSummaries, isSuccess: agentSummariesLoaded } = useAgentActivitySummaries('projects', projectIds);

    return (
        <Box>
            <Box sx={ProjectsPageStyles.header}>
                <Typography gutterBottom variant="h4">
                    My Projects
                </Typography>
                <CreateProjectButton />
            </Box>

            <ProjectsSearchContainer
                onPageChange={handlePageChange}
                onRowsPerPageChange={handleRowsPerPageChange}
                onSearch={handleSearch}
                totalCount={(projectsResponse?.metadata as any)?.total_count || 0}
                pageSize={pageSize}
                pageOfResults={(projectsResponse?.results || []).length === 0 ? 1 : pageOfResults}
            >
                <StateHandlerComponent isLoading={isLoading} isError={isError}>
                    {(projectsResponse?.results || []).length > 0 ? (
                        (projectsResponse?.results || []).map((project) => (
                            <Box
                                key={project?.id || ''}
                                sx={{
                                    ':nth-of-type(2n)': {
                                        backgroundColor: '#f7f7f7',
                                        borderRadius: '4px',
                                    },
                                }}
                            >
                                <ProjectsPageCard
                                    {...(project as INeurosynthProjectReturn)}
                                    agentSummary={
                                        agentSummariesLoaded ? (agentSummaries.get(project?.id || '') ?? null) : null
                                    }
                                />
                            </Box>
                        ))
                    ) : (
                        <ProjectsPageEmptyState />
                    )}
                </StateHandlerComponent>
            </ProjectsSearchContainer>
        </Box>
    );
};

export default ProjectsPage;
