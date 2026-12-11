import { useAuth0 } from '@auth0/auth0-react';
import useGetRecentMetaAnalyses from 'hooks/metaAnalyses/useGetRecentMetaAnalyses';
import RecentItemsRow from './RecentItemsRow';

const RecentMetaAnalyses = () => {
    const { user } = useAuth0();
    const { data: metaAnalyses, isLoading, isError, refetch } = useGetRecentMetaAnalyses(user?.sub);

    return (
        <RecentItemsRow
            title="Your meta-analyses"
            isLoading={isLoading}
            isError={isError}
            errorMessage="Couldn't load your meta-analyses."
            onRetry={() => refetch()}
            items={(metaAnalyses || []).map((metaAnalysis) => ({
                id: metaAnalysis.id || '',
                name: metaAnalysis.name || '',
                updatedAt: metaAnalysis.updated_at || metaAnalysis.created_at,
                href: metaAnalysis.project
                    ? `/projects/${metaAnalysis.project}/meta-analyses/${metaAnalysis.id}`
                    : `/meta-analyses/${metaAnalysis.id}`,
            }))}
        />
    );
};

export default RecentMetaAnalyses;
