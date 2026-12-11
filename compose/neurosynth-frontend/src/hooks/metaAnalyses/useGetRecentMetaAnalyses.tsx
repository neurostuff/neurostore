import { useQuery } from '@tanstack/react-query';
import metaAnalysisQueries from 'hooks/metaAnalyses/metaAnalysisQueries';

const useGetRecentMetaAnalyses = (userId: string | undefined) =>
    useQuery({ ...metaAnalysisQueries.recent(userId), refetchOnWindowFocus: false });

export default useGetRecentMetaAnalyses;
