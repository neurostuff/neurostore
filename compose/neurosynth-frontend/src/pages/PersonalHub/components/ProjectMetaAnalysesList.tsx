import { Box, Link } from '@mui/material';
import { INeurosynthProjectReturn } from 'hooks/projects/Project.types';
import useProjectActiveStep from 'hooks/projects/useProjectActiveStep';
import { Link as RouterLink } from 'react-router-dom';
import ProjectMetaAnalysesListStyles from './ProjectMetaAnalysesList.styles';

const LISTED_COUNT = 3;

const ProjectMetaAnalysesList = ({ project }: { project: INeurosynthProjectReturn }) => {
    // The same meta-analyses the card's step indicator counts.
    const { metaAnalyses } = useProjectActiveStep(project);
    if (metaAnalyses.length === 0) return null;

    const unlistedCount = metaAnalyses.length - LISTED_COUNT;

    return (
        <Box component="ul" aria-label={`Meta-analyses in ${project.name}`} sx={ProjectMetaAnalysesListStyles.list}>
            {metaAnalyses.slice(0, LISTED_COUNT).map((metaAnalysis) => (
                <li key={metaAnalysis.id}>
                    <Link
                        component={RouterLink}
                        to={`/projects/${project.id}/meta-analyses/${metaAnalysis.id}`}
                        underline="hover"
                        title={metaAnalysis.name || undefined}
                        sx={ProjectMetaAnalysesListStyles.link}
                    >
                        {metaAnalysis.name || 'Untitled meta-analysis'}
                    </Link>
                </li>
            ))}
            {unlistedCount > 0 && (
                <li>
                    <Link
                        component={RouterLink}
                        to={`/projects/${project.id}/meta-analyses`}
                        underline="hover"
                        sx={ProjectMetaAnalysesListStyles.more}
                    >
                        +{unlistedCount} more
                    </Link>
                </li>
            )}
        </Box>
    );
};

export default ProjectMetaAnalysesList;
