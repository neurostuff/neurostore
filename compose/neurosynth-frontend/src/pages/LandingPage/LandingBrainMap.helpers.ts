import * as Sentry from '@sentry/react';
import API from 'api/api.config';
import axios from 'axios';
import { getLatestMetaAnalysisResultId } from 'helpers/MetaAnalysis.helpers';
import { toHttpsUrl } from 'helpers/Neurovault.helpers';
import { fetchMetaAnalysisNonNested } from 'hooks/metaAnalyses/metaAnalysisQueries';
import { LandingBrainMapFile } from 'pages/LandingPage/LandingPage.types';
import { sortNimareFiles } from 'pages/MetaAnalysis/Nimare.helpers';

type NeurovaultImageListing = { results: { name: string | null; file: string | null }[] };

type LandingBrainMapStep =
    'compose meta-analysis' | 'compose result' | 'neurovault listing' | 'no map in collection' | 'map download';

class LandingBrainMapStepError extends Error {
    constructor(
        readonly step: LandingBrainMapStep,
        readonly status?: number
    ) {
        super(status ? `${step} failed with HTTP ${status}` : `${step} failed`);
    }
}

const httpStatusOf = (error: unknown): number | undefined => {
    const status = (error as { response?: { status?: unknown } } | null)?.response?.status;
    return typeof status === 'number' ? status : undefined;
};

const runStep = async <T>(step: LandingBrainMapStep, request: () => Promise<T>): Promise<T> => {
    try {
        return await request();
    } catch (error) {
        if (error instanceof LandingBrainMapStepError) throw error;
        throw new LandingBrainMapStepError(step, httpStatusOf(error));
    }
};

const fetchMapFile = async (metaAnalysisId: string): Promise<LandingBrainMapFile> => {
    const resultId = await runStep('compose meta-analysis', async () => {
        const latestResultId = getLatestMetaAnalysisResultId(await fetchMetaAnalysisNonNested(metaAnalysisId));
        if (!latestResultId) throw new LandingBrainMapStepError('compose meta-analysis');
        return latestResultId;
    });

    const collectionId = await runStep('compose result', async () => {
        const { data: result } = await API.NeurosynthServices.MetaAnalysisService.metaAnalysisResultsIdGet(resultId);
        const id = result.neurovault_collection?.collection_id;
        if (!id) throw new LandingBrainMapStepError('compose result');
        return id;
    });

    const { data: listing } = await runStep('neurovault listing', () =>
        axios.get<NeurovaultImageListing>(`https://neurovault.org/api/collections/${collectionId}/images/?limit=100`)
    );
    const [firstMap] = sortNimareFiles(listing.results);
    if (!firstMap?.name || !firstMap.file) throw new LandingBrainMapStepError('no map in collection');

    const mapUrl = toHttpsUrl(firstMap.file);
    const { data: buffer } = await runStep('map download', () =>
        axios.get<ArrayBuffer>(mapUrl, { responseType: 'arraybuffer' })
    );
    return { fileName: firstMap.name, buffer };
};

const fetchLandingBrainMap = (metaAnalysisId: string): Promise<LandingBrainMapFile> =>
    fetchMapFile(metaAnalysisId).catch((error: unknown) => {
        const reason =
            error instanceof LandingBrainMapStepError
                ? error
                : new Error(`Could not load the brain map for meta-analysis ${metaAnalysisId}`);
        console.error(`Landing brain map ${metaAnalysisId}: ${reason.message}`);
        Sentry.captureException(reason, { tags: { metaAnalysisId } });
        throw reason;
    });

export default fetchLandingBrainMap;
