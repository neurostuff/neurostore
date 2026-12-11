import { UseQueryOptions } from '@tanstack/react-query';
import API from 'api/api.config';
import { MetaAnalysisReturnNonNested } from 'hooks/metaAnalyses/metaAnalysisQueries.types';
import { MetaAnalysisReturn } from 'neurosynth-compose-typescript-sdk';
import { RECENT_ITEMS_COUNT } from 'pages/PersonalHub/PersonalHub.consts';

export const fetchMetaAnalysisNonNested = async (metaAnalysisId: string): Promise<MetaAnalysisReturnNonNested> => {
    const res = await API.NeurosynthServices.MetaAnalysisService.metaAnalysesIdGet(metaAnalysisId, false);
    return res.data as MetaAnalysisReturnNonNested;
};

const metaAnalysisQueries = {
    all: () => ['meta-analyses'] as const,

    details: () => [...metaAnalysisQueries.all(), 'detail'] as const,

    /** GET /meta-analyses/:id with `nested=true`. */
    byIdNonNested: (metaAnalysisId: string | undefined | null): UseQueryOptions<MetaAnalysisReturnNonNested> => ({
        queryKey: [...metaAnalysisQueries.details(), metaAnalysisId] as const,
        queryFn: () => fetchMetaAnalysisNonNested(metaAnalysisId || ''),
        enabled: !!metaAnalysisId,
    }),

    recent: (userId: string | undefined): UseQueryOptions<MetaAnalysisReturn[]> => ({
        queryKey: [...metaAnalysisQueries.all(), 'recent', userId] as const,
        queryFn: async () => {
            const res = await API.NeurosynthServices.MetaAnalysisService.metaAnalysesGet(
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
            );
            return res.data.results || [];
        },
        enabled: !!userId,
    }),
};

export default metaAnalysisQueries;
