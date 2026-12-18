import { useQueries } from '@tanstack/react-query';
import { LANDING_BRAIN_MAP_CONCEPTS, LANDING_BRAIN_MAP_COUNT } from 'pages/LandingPage/LandingPage.consts';
import { useEffect, useState } from 'react';
import fetchLandingBrainMap from 'pages/LandingPage/LandingBrainMap.helpers';
import { LandingBrainMapFile } from 'pages/LandingPage/LandingPage.types';

type LandingBrainMapConcept = (typeof LANDING_BRAIN_MAP_CONCEPTS)[number];

export type LandingBrainMap = LandingBrainMapConcept & LandingBrainMapFile;

const shuffle = <T>(items: T[]): T[] => {
    const shuffled = [...items];
    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
};

const conceptsToRequest = (candidates: LandingBrainMapConcept[], failedIds: string[]) => {
    const requested: LandingBrainMapConcept[] = [];
    let healthy = 0;
    for (const candidate of candidates) {
        if (healthy === LANDING_BRAIN_MAP_COUNT) break;
        requested.push(candidate);
        if (!failedIds.includes(candidate.metaAnalysisId)) healthy++;
    }
    return requested;
};

const useLandingBrainMaps = () => {
    const [candidates] = useState(() => shuffle(LANDING_BRAIN_MAP_CONCEPTS));
    const [failedIds, setFailedIds] = useState<string[]>([]);
    const [arrivedIds, setArrivedIds] = useState<string[]>([]);
    const requested = conceptsToRequest(candidates, failedIds);

    const results = useQueries({
        queries: requested.map((concept) => ({
            queryKey: ['landing-brain-map', concept.metaAnalysisId],
            queryFn: () => fetchLandingBrainMap(concept.metaAnalysisId),
            staleTime: Infinity,
            gcTime: Infinity,
            retry: false,
        })),
    });

    const newlyFailedKey = requested
        .filter((concept, index) => results[index].isError && !failedIds.includes(concept.metaAnalysisId))
        .map((concept) => concept.metaAnalysisId)
        .join(',');

    useEffect(() => {
        if (!newlyFailedKey) return;
        setFailedIds((current) => [...current, ...newlyFailedKey.split(',')]);
    }, [newlyFailedKey]);

    const newlyArrivedKey = requested
        .filter((concept, index) => results[index].data && !arrivedIds.includes(concept.metaAnalysisId))
        .map((concept) => concept.metaAnalysisId)
        .join(',');

    useEffect(() => {
        if (!newlyArrivedKey) return;
        setArrivedIds((current) => [...current, ...newlyArrivedKey.split(',')]);
    }, [newlyArrivedKey]);

    const maps: LandingBrainMap[] = arrivedIds.flatMap((metaAnalysisId) => {
        const index = requested.findIndex((concept) => concept.metaAnalysisId === metaAnalysisId);
        const data = results[index]?.data;
        return data ? [{ ...requested[index], ...data }] : [];
    });
    const allFailed = failedIds.length === candidates.length;
    const isLoading = requested.some(
        ({ metaAnalysisId }) => !arrivedIds.includes(metaAnalysisId) && !failedIds.includes(metaAnalysisId)
    );

    return { maps, allFailed, isLoading };
};

export default useLandingBrainMaps;
