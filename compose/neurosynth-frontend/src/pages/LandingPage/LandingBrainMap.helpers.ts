import API from 'api/api.config';
import axios from 'axios';
import { getLatestMetaAnalysisResultId } from 'helpers/MetaAnalysis.helpers';
import { toHttpsUrl } from 'helpers/Neurovault.helpers';
import { fetchMetaAnalysisNonNested } from 'hooks/metaAnalyses/metaAnalysisQueries';
import { LandingBrainMapFile } from 'pages/LandingPage/LandingPage.types';
import { sortNimareFiles } from 'pages/MetaAnalysis/Nimare.helpers';

type NeurovaultImageListing = { results: { name: string | null; file: string | null }[] };

const fetchLatestResultId = async (metaAnalysisId: string): Promise<string> => {
    const metaAnalysis = await fetchMetaAnalysisNonNested(metaAnalysisId);
    const latestResultId = getLatestMetaAnalysisResultId(metaAnalysis);
    if (!latestResultId) throw new Error(`Meta-analysis ${metaAnalysisId} has no results`);
    return latestResultId;
};

const fetchMapFile = async (metaAnalysisId: string): Promise<LandingBrainMapFile> => {
    const resultId = await fetchLatestResultId(metaAnalysisId);
    const { data: result } = await API.NeurosynthServices.MetaAnalysisService.metaAnalysisResultsIdGet(resultId);
    const collectionId = result.neurovault_collection?.collection_id;
    if (!collectionId) throw new Error(`Result ${resultId} has no NeuroVault collection`);

    const { data: listing } = await axios.get<NeurovaultImageListing>(
        `https://neurovault.org/api/collections/${collectionId}/images/?limit=100`
    );
    const [firstMap] = sortNimareFiles(listing.results);
    if (!firstMap?.name || !firstMap.file) throw new Error(`Collection ${collectionId} has no maps`);

    const { data: buffer } = await axios.get<ArrayBuffer>(toHttpsUrl(firstMap.file), {
        responseType: 'arraybuffer',
    });
    return { fileName: firstMap.name, buffer };
};

const fetchLandingBrainMap = async (metaAnalysisId: string): Promise<LandingBrainMapFile> => {
    try {
        return await fetchMapFile(metaAnalysisId);
    } catch {
        throw new Error(`Could not load the brain map for meta-analysis ${metaAnalysisId}`);
    }
};

export default fetchLandingBrainMap;
