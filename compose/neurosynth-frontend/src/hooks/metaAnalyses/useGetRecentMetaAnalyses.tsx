import { useQuery } from '@tanstack/react-query';
import API from 'api/api.config';

const RECENT_META_ANALYSES_COUNT = 4;

const useGetRecentMetaAnalyses = (userId: string | undefined) =>
    useQuery({
        queryKey: ['meta-analyses', 'recent', userId],
        queryFn: () =>
            API.NeurosynthServices.MetaAnalysisService.metaAnalysesGet(
                false,
                undefined,
                1,
                RECENT_META_ANALYSES_COUNT,
                undefined,
                undefined,
                undefined,
                'updated_at',
                true,
                { params: { user_id: userId } }
            ),
        enabled: !!userId,
        select: (axiosResponse) => axiosResponse.data.results || [],
        refetchOnWindowFocus: false,
    });

export default useGetRecentMetaAnalyses;
