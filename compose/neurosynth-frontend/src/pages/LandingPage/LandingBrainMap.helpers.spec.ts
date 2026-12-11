import * as Sentry from '@sentry/react';
import API from 'api/api.config';
import axios from 'axios';
import { vi } from 'vitest';
import fetchLandingBrainMap from 'pages/LandingPage/LandingBrainMap.helpers';

vi.mock('api/api.config', () => ({
    default: {
        NeurosynthServices: {
            MetaAnalysisService: {
                metaAnalysesIdGet: vi.fn(),
                metaAnalysisResultsIdGet: vi.fn(),
            },
        },
    },
}));
vi.mock('axios');
vi.mock('@sentry/react', () => ({ captureException: vi.fn() }));

const NEUROVAULT_LISTING_URL = 'https://neurovault.org/api/collections/26934/images/?limit=100';
const MAP_URL = 'https://neurovault.org/media/images/26934/z_desc-association_level-voxel_corr-FDR_method-indep.nii.gz';

describe('fetchLandingBrainMap', () => {
    const mapBytes = new ArrayBuffer(16);

    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(API.NeurosynthServices.MetaAnalysisService.metaAnalysesIdGet).mockResolvedValue({
            data: { id: 'SXx7F9Dgjxdo', run_key: 'secret', results: ['older-result', 'hGKpQnbquJq9'] },
        } as never);
        vi.mocked(API.NeurosynthServices.MetaAnalysisService.metaAnalysisResultsIdGet).mockResolvedValue({
            data: { id: 'hGKpQnbquJq9', neurovault_collection: { collection_id: '26934' } },
        } as never);
        vi.mocked(axios.get).mockImplementation(async (url: string) => {
            if (url === NEUROVAULT_LISTING_URL) {
                return {
                    data: {
                        results: [
                            {
                                name: 'z_desc-uniformity.nii.gz',
                                file: 'http://neurovault.org/media/images/26934/z_desc-uniformity.nii.gz',
                            },
                            {
                                name: 'z_desc-association_level-voxel_corr-FDR_method-indep.nii.gz',
                                file: MAP_URL.replace('https', 'http'),
                            },
                            {
                                name: 'p_desc-association.nii.gz',
                                file: 'http://neurovault.org/media/images/26934/p_desc-association.nii.gz',
                            },
                        ],
                    },
                };
            }
            if (url === MAP_URL) return { data: mapBytes };
            throw new Error(`unexpected url ${url}`);
        });
    });

    it('resolves a meta-analysis to the bytes of its first results map over https', async () => {
        const map = await fetchLandingBrainMap('SXx7F9Dgjxdo');

        expect(API.NeurosynthServices.MetaAnalysisService.metaAnalysesIdGet).toHaveBeenCalledWith(
            'SXx7F9Dgjxdo',
            false
        );
        expect(API.NeurosynthServices.MetaAnalysisService.metaAnalysisResultsIdGet).toHaveBeenCalledWith(
            'hGKpQnbquJq9'
        );
        expect(axios.get).toHaveBeenCalledWith(MAP_URL, { responseType: 'arraybuffer' });
        expect(map).toEqual({
            fileName: 'z_desc-association_level-voxel_corr-FDR_method-indep.nii.gz',
            buffer: mapBytes,
        });
    });

    it('fails without exposing the compose response when the meta-analysis has no results', async () => {
        vi.mocked(API.NeurosynthServices.MetaAnalysisService.metaAnalysesIdGet).mockResolvedValue({
            data: { id: 'SXx7F9Dgjxdo', run_key: 'secret', results: [] },
        } as never);

        const error = await fetchLandingBrainMap('SXx7F9Dgjxdo').catch((e: unknown) => e);

        expect(error).toBeInstanceOf(Error);
        expect(JSON.stringify(error)).not.toContain('secret');
        expect(String(error)).not.toContain('secret');
    });

    it('fails with a plain error that does not carry the compose request when a request fails', async () => {
        const requestError = Object.assign(new Error('Request failed'), { response: { data: { run_key: 'secret' } } });
        vi.mocked(API.NeurosynthServices.MetaAnalysisService.metaAnalysisResultsIdGet).mockRejectedValue(requestError);

        const error = await fetchLandingBrainMap('SXx7F9Dgjxdo').catch((e: unknown) => e);

        expect(error).toBeInstanceOf(Error);
        expect(error).not.toHaveProperty('response');
        expect(error).not.toHaveProperty('cause');
    });

    const httpError = (status: number) =>
        Object.assign(new Error('Request failed'), { response: { status, data: { run_key: 'secret' } } });

    const reportedReason = () => {
        expect(Sentry.captureException).toHaveBeenCalledTimes(1);
        const serialized = JSON.stringify(vi.mocked(Sentry.captureException).mock.calls[0], (_key, value) =>
            value instanceof Error ? { ...value, message: value.message } : value
        );
        expect(serialized).not.toContain('secret');
        return serialized;
    };

    it('reports a failed compose meta-analysis request with its status', async () => {
        vi.mocked(API.NeurosynthServices.MetaAnalysisService.metaAnalysesIdGet).mockRejectedValue(httpError(404));

        await fetchLandingBrainMap('SXx7F9Dgjxdo').catch(() => undefined);

        const reason = reportedReason();
        expect(reason).toContain('compose meta-analysis');
        expect(reason).toContain('404');
    });

    it('reports a failed compose result request with its status', async () => {
        vi.mocked(API.NeurosynthServices.MetaAnalysisService.metaAnalysisResultsIdGet).mockRejectedValue(
            httpError(500)
        );

        await fetchLandingBrainMap('SXx7F9Dgjxdo').catch(() => undefined);

        const reason = reportedReason();
        expect(reason).toContain('compose result');
        expect(reason).toContain('500');
    });

    it('reports a failed NeuroVault listing request with its status', async () => {
        vi.mocked(axios.get).mockRejectedValue(httpError(429));

        await fetchLandingBrainMap('SXx7F9Dgjxdo').catch(() => undefined);

        const reason = reportedReason();
        expect(reason).toContain('neurovault listing');
        expect(reason).toContain('429');
    });

    it('reports a collection with no map in it', async () => {
        vi.mocked(axios.get).mockResolvedValue({ data: { results: [] } });

        await fetchLandingBrainMap('SXx7F9Dgjxdo').catch(() => undefined);

        expect(reportedReason()).toContain('no map in collection');
    });

    it('reports a failed map download with its status', async () => {
        const listing = vi.mocked(axios.get).getMockImplementation();
        vi.mocked(axios.get).mockImplementation(async (url: string, config?: unknown) => {
            if (url === MAP_URL) throw httpError(503);
            return listing?.(url, config as never);
        });

        await fetchLandingBrainMap('SXx7F9Dgjxdo').catch(() => undefined);

        const reason = reportedReason();
        expect(reason).toContain('map download');
        expect(reason).toContain('503');
    });

    it('reports nothing when the map loads', async () => {
        await fetchLandingBrainMap('SXx7F9Dgjxdo');

        expect(Sentry.captureException).not.toHaveBeenCalled();
    });
});
