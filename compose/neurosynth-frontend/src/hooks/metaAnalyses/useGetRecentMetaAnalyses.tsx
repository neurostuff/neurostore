import { useQuery } from '@tanstack/react-query';
import API from 'api/api.config';
import { RECENT_ITEMS_COUNT } from 'pages/PersonalHub/PersonalHub.consts';

const useGetRecentMetaAnalyses = (userId: string | undefined) =>
    useQuery({
        queryKey: ['meta-analyses', 'recent', userId],
        queryFn: () =>
            API.NeurosynthServices.MetaAnalysisService.metaAnalysesGet(
                false,
                undefined,
                1,
                RECENT_ITEMS_COUNT,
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
