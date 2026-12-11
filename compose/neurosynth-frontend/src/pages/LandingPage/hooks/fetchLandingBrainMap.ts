import API from 'api/api.config';
import axios from 'axios';
import { getLatestMetaAnalysisResultId } from 'helpers/MetaAnalysis.helpers';
import { sortNimareFiles } from 'pages/MetaAnalysis/Nimare.helpers';

export type LandingBrainMapFile = { fileName: string; buffer: ArrayBuffer };

type NeurovaultImageListing = { results: { name: string | null; file: string | null }[] };

// The Compose meta-analysis response carries a run_key, so it is read for its result id and never kept, logged or rethrown.
const fetchLatestResultId = async (metaAnalysisId: string): Promise<string> => {
    const { data } = await API.NeurosynthServices.MetaAnalysisService.metaAnalysesIdGet(metaAnalysisId, false);
    const latestResultId = getLatestMetaAnalysisResultId(data);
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

    const { data: buffer } = await axios.get<ArrayBuffer>(firstMap.file.replace(/^http:/, 'https:'), {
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
