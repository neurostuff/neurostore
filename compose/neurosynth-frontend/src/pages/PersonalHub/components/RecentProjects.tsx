import { useAuth0 } from '@auth0/auth0-react';
import { ArrowForward } from '@mui/icons-material';
import { Box, Button, Skeleton, Typography } from '@mui/material';
import { INeurosynthProjectReturn } from 'hooks/projects/Project.types';
import useGetProjects, { ProjectSearchCriteria } from 'hooks/projects/useGetProjects';
import { SortBy } from 'pages/Study/Study.types';
import { useNavigate } from 'react-router-dom';
import RecentProjectsStyles from './RecentProjects.styles';

const RECENT_PROJECTS_COUNT = 4;

const RECENT_PROJECTS_CRITERIA = new ProjectSearchCriteria(
    1,
    RECENT_PROJECTS_COUNT,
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

const formatUpdatedDate = (updatedAt: string | null | undefined) =>
    new Date(updatedAt || '').toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

const RecentProjects = () => {
    const { user } = useAuth0();
    const navigate = useNavigate();
    const { data: projects, isLoading } = useGetProjects(RECENT_PROJECTS_CRITERIA, user?.sub);

    if (!isLoading && (projects || []).length === 0) return null;

    return (
        <Box component="section" sx={RecentProjectsStyles.root}>
            <Box sx={RecentProjectsStyles.header}>
                <Typography component="h2" sx={RecentProjectsStyles.title}>
                    Recent projects
                </Typography>
                <Button
                    size="small"
                    endIcon={<ArrowForward />}
                    onClick={() => navigate('/projects')}
                    sx={RecentProjectsStyles.viewAll}
                >
                    View all projects
                </Button>
            </Box>
            {isLoading ? (
                <Box sx={RecentProjectsStyles.cards} data-testid="recent-projects-skeleton">
                    {Array.from({ length: RECENT_PROJECTS_COUNT }, (_, index) => (
                        <Skeleton key={index} variant="rectangular" sx={RecentProjectsStyles.skeletonCard} />
                    ))}
                </Box>
            ) : (
                <Box sx={RecentProjectsStyles.cards}>
                    {(projects || []).map((project) => (
                        <Box
                            key={project.id}
                            component="button"
                            type="button"
                            onClick={() => navigate(projectPath(project))}
                            sx={RecentProjectsStyles.card}
                        >
                            <Typography sx={RecentProjectsStyles.cardName}>{project.name}</Typography>
                            <Typography sx={RecentProjectsStyles.cardUpdated}>
                                Updated {formatUpdatedDate(project.updated_at)}
                            </Typography>
                        </Box>
                    ))}
                </Box>
            )}
        </Box>
    );
};

export default RecentProjects;
