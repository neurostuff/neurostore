/** Small builders for the scenario views. Everything is typed against src/share/types.ts, so a
 * change to the page's API shape fails `npm run typecheck` here too. A scenario is what the
 * server would show, written out by hand: the suggestions (analysis_keys, key_by, fits) are
 * fixed data, and nothing in the tests or the fake works out a match. */
import type { Fit, MapType, ShareAnalysis, ShareUpload, ShareView } from '../../../src/share/types';

export interface Scenario {
    /** What the page shows. Omitted when the link itself is refused. */
    view?: ShareView;
    /** Set to refuse the link (an expired or unknown one): the status every call answers. */
    refused?: 401 | 500;
    /** What the server would answer for each file the author sends, by `path ?? filename`: the
     * upload as it would come back, with its suggested placement already in it. A file with no
     * entry arrives as a readable map on no analysis. */
    arriving?: Record<string, Partial<ShareUpload>>;
}

export const A1: ShareAnalysis = { key: 'a1', name: 'Faces > Houses', description: null, points: 14 };
export const A2: ShareAnalysis = { key: 'a2', name: 'Houses > Faces', description: null, points: 9 };
export const A3: ShareAnalysis = { key: 'a3', name: 'Working memory load', description: null, points: 21 };

export const fit = (outcome: Fit['outcome'], score: number | null = 0.9, reason: string | null = null): Fit => ({
    outcome,
    score,
    reason,
});

const KIND: Record<MapType, ShareUpload['kind']> = {
    t: 'statistic',
    z: 'statistic',
    f: 'statistic',
    effect: 'effect',
    variance: 'variance',
    other: 'other',
};

/** A placement on analyses, for an arriving file: who placed it on each defaults to the system. */
export const placed = (
    keys: string[],
    by: ShareUpload['key_by'] = {}
): Pick<ShareUpload, 'analysis_keys' | 'key_by'> => ({
    analysis_keys: keys,
    key_by: Object.fromEntries(keys.map((key) => [key, by[key] ?? 'suggestion'])),
});

/** One uploaded map. By default a readable z map on no analysis. ``on`` places it on analyses as
 * the system's suggestion; ``by`` says who placed it (per analysis key), default "suggestion". */
export function upload(
    id: string,
    filename: string,
    more: Partial<ShareUpload> & { on?: string[]; by?: ShareUpload['key_by'] } = {}
): ShareUpload {
    const { on = [], by = {}, ...rest } = more;
    const placement = placed(on, by);
    const type = rest.map_type === undefined ? 'z' : rest.map_type;
    return {
        id,
        filename,
        path: null,
        kind: type ? KIND[type] : 'other',
        map_type_by: 'header',
        partner_id: null,
        partner_r: null,
        partner_by: null,
        reversed: false,
        size_bytes: 120 * 1024,
        check_status: 'ok',
        problem: null,
        thresholded: false,
        ...placement,
        map_type: type,
        fits: {},
        ...rest,
    };
}

export function draft(more: Partial<ShareView> = {}): ShareView {
    return {
        preview: false,
        status: 'opened',
        open: true,
        closed_reason: null,
        paper: {
            title: 'Neural responses to faces and houses',
            journal: 'Journal of Imaging Examples',
            year: 2021,
            authors: 'Ada Example, Bo Sample',
            doi: '10.1000/example',
            pmid: '12345678',
            pmcid: null,
        },
        analyses: [A1, A2],
        collection: { name: 'Neural responses to faces and houses' },
        software: { packages: ['FSL'], source: 'paper', texts: [] },
        uploads: [],
        issues: [],
        submitter_name: null,
        submitter_orcid: null,
        limits: { max_files: 100, max_file_bytes: 200 * 1024 * 1024, extensions: ['.nii.gz', '.nii'], map_types: ['t', 'z', 'f', 'effect', 'variance', 'other'] },
        ...more,
    };
}

/** The same scenario as the author sees it once they have pressed Get started. */
export const started = (scenario: Scenario): Scenario => ({
    ...scenario,
    view: scenario.view && { ...scenario.view, status: 'opened' },
});
