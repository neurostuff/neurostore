import { fileColor } from './fileColor';
import type { Fit, ShareUpload, ShareView } from './types';

export type AlertColor = 'success' | 'warning' | 'info' | 'error';

/** What the author sees about a map: a clickable label that opens its description. The
 * colour is the only place the word "warning" lives. One issue raises one alert. */
export interface Alert {
    id: string;
    label: string;
    description: string;
    color: AlertColor;
    /** The analysis it is about, when it is about one. */
    analysisKey?: string;
    /** On the chip saying the file sits on several analyses: the colour of that file, shown as a
     * dot, and the file's name. */
    swatch?: string;
    fileName?: string;
    /** Starts open, where the author should read it without asking. Only one alert shows at a time. */
    open?: boolean;
    /** Analyses the description points to, each shown as a link that scrolls to it. */
    links?: { key: string; name: string }[];
}

export interface Alerts {
    /** Every alert on a map's row. */
    map: Record<string, Alert[]>;
    /** The fit alert beside each analysis in a map's move menu. */
    analysisOption: Record<string, Record<string, Alert>>;
    /** Reminders for the submit step. */
    submit: Alert[];
}

/** How one map reads against one analysis. ``alsoMatchesStraight``: the map is also on an analysis
 * it matches straight, so its negative values are the reverse contrast, as meant. */
function fitAlert(
    upload: ShareUpload,
    analysisKey: string,
    analysisName: string,
    fit: Fit,
    alsoMatchesStraight: boolean,
): Alert {
    const quotedName = `“${analysisName}”`;
    const base = { id: `${upload.id}:fit:${analysisKey}`, analysisKey };
    switch (fit.outcome) {
        case 'match':
            return {
                ...base,
                label: 'Peaks match',
                color: 'success',
                description: `The peaks of ${quotedName} line up with this map.`,
            };
        case 'reversed_sign':
            return {
                ...base,
                label: 'Matches negative values',
                color: alsoMatchesStraight ? 'success' : 'info',
                description: `The peaks of ${quotedName} match the negative values of this map.`,
            };
        case 'lr_flip':
            return {
                ...base,
                label: 'Left/right swapped',
                color: 'warning',
                description: `Left and right look swapped compared with ${quotedName}.`,
            };
        case 'no_match':
            return {
                ...base,
                label: 'Peaks not found',
                color: 'warning',
                description: `We couldn't find the peaks of ${quotedName} in this file. Is it the right file?`,
            };
        case 'cannot_assess':
            return {
                ...base,
                label: "Can't check",
                color: 'warning',
                description: `We couldn't check this map against ${quotedName}.${fit.reason ? ` ${fit.reason}` : ''}`,
            };
    }
}

/** A usable t or z map sits on the analysis. An F map is no effect map's partner. */
const hasStatistic = (view: ShareView, analysisKey: string) =>
    view.uploads.some(
        (upload) =>
            (upload.map_type === 't' || upload.map_type === 'z') &&
            upload.check_status !== 'problem' &&
            upload.analysis_keys.includes(analysisKey),
    );

const createAnalysisKeyToNameMap = (view: ShareView) =>
    new Map(view.analyses.map((analysis) => [analysis.key, analysis.name]));

/** The map is also on an analysis it matches straight, so its negative values are the
 * reverse contrast, as meant. */
const matchesStraight = (upload: ShareUpload) =>
    upload.analysis_keys.some((assignedKey) => upload.fits[assignedKey]?.outcome === 'match');

/** Every alert on each map's row, by upload id. */
export function buildMapAlerts(view: ShareView): Record<string, Alert[]> {
    const analysisNames = createAnalysisKeyToNameMap(view);
    const uploadsById = new Map(view.uploads.map((upload) => [upload.id, upload]));
    const byUpload: Record<string, Alert[]> = {};
    for (const upload of view.uploads) {
        if (upload.check_status === 'problem') {
            // Nothing else about an unreadable file is worth the author's time.
            byUpload[upload.id] = [
                {
                    id: `${upload.id}:unreadable`,
                    label: 'Unreadable',
                    color: 'error',
                    open: true,
                    description: upload.problem ?? 'This file cannot be used.',
                },
            ];
            continue;
        }
        const mapAlerts: Alert[] = [];
        const partnerUpload = upload.kind === 'effect' ? uploadsById.get(upload.partner_id ?? '') : undefined;
        // A variance map matches nothing by design, and an effect map with a t/z map is
        // tested through that map.
        if (upload.kind !== 'variance' && !partnerUpload)
            for (const analysisKey of upload.analysis_keys) {
                const fit = upload.fits[analysisKey];
                if (fit)
                    mapAlerts.push(
                        fitAlert(
                            upload,
                            analysisKey,
                            analysisNames.get(analysisKey) ?? analysisKey,
                            fit,
                            matchesStraight(upload),
                        ),
                    );
            }
        // A file on several analyses is one map, shown as the same row on each. Every row carries
        // a chip in the file's colour, naming the file's other analyses.
        const placed = upload.analysis_keys.filter((key) => analysisNames.has(key));
        const color = fileColor(view, upload.id);
        if (color && placed.length > 1)
            for (const key of placed)
                mapAlerts.unshift({
                    id: `${upload.id}:same-file:${key}`,
                    label: `Same map assigned to ${placed.length} analyses`,
                    color: 'info',
                    description: 'This is one map, assigned to multiple analyses.\nThis map is also assigned to:',
                    links: placed
                        .filter((other) => other !== key)
                        .map((other) => ({ key: other, name: analysisNames.get(other) ?? other })),
                    analysisKey: key,
                    swatch: color,
                    fileName: upload.filename,
                });
        if (upload.thresholded)
            mapAlerts.push({
                id: `${upload.id}:thresholded`,
                label: 'Thresholded',
                color: 'warning',
                description:
                    'This map looks thresholded. If you have the unthresholded one, please upload that instead.',
            });
        if (partnerUpload && upload.reversed)
            mapAlerts.push({
                id: `${upload.id}:opposite`,
                label: 'Opposite to its t/z map',
                color: 'warning',
                description: `This effect map runs opposite to ${partnerUpload.filename}. Is one of them the reverse contrast?`,
            });
        if (upload.kind === 'effect' || upload.kind === 'variance')
            for (const analysisKey of upload.analysis_keys)
                if (!hasStatistic(view, analysisKey))
                    mapAlerts.push({
                        id: `${upload.id}:needs-statistic:${analysisKey}`,
                        label: 'Needs a t/z map',
                        color: 'warning',
                        description: 'Which T or Z map does this go with? Add or upload it to this analysis.',
                        analysisKey,
                    });
        byUpload[upload.id] = mapAlerts;
    }
    return byUpload;
}

/** The fit alert beside each analysis in a map's move menu, by upload id then analysis. A
 * variance map matches nothing by design, so it has none. */
export function buildAnalysisOptionAlerts(view: ShareView): Record<string, Record<string, Alert>> {
    const analysisKeyToName = createAnalysisKeyToNameMap(view);
    const byUpload: Record<string, Record<string, Alert>> = {};
    for (const upload of view.uploads) {
        if (upload.kind === 'variance') continue;
        const analysisKeyToAlert: Record<string, Alert> = {};
        for (const [analysisKey, fit] of Object.entries(upload.fits))
            if (fit && analysisKeyToName.has(analysisKey))
                analysisKeyToAlert[analysisKey] = fitAlert(
                    upload,
                    analysisKey,
                    analysisKeyToName.get(analysisKey)!,
                    fit,
                    matchesStraight(upload),
                );
        byUpload[upload.id] = analysisKeyToAlert;
    }
    return byUpload;
}

/** What is still open before submitting: readable maps on no analysis, analyses with no map. */
export function buildSubmitAlerts(view: ShareView): Alert[] {
    const submit: Alert[] = [];
    const unassigned = view.uploads.filter(
        (upload) => upload.analysis_keys.length === 0 && upload.check_status !== 'problem',
    ).length;
    if (unassigned > 0)
        submit.push({
            id: 'unassigned',
            label:
                unassigned === 1
                    ? '1 map above is not part of an analysis yet.'
                    : `${unassigned} maps above are not part of an analysis yet.`,
            color: 'info',
            description: `This is nonblocking - you can submit anyway.`,
        });
    const empty = view.analyses.filter(
        (analysis) => !view.uploads.some((upload) => upload.analysis_keys.includes(analysis.key)),
    );
    if (empty.length > 0) {
        const names = empty.map((analysis) => `“${analysis.name}”`);
        submit.push({
            id: 'no-map',
            label:
                empty.length === 1
                    ? `No map for ${names[0]} yet.`
                    : `${empty.length} analyses above have no map yet: ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}.`,
            color: 'info',
            description: 'This is nonblocking. You can submit anyway.',
        });
    }
    return submit;
}

/** How many maps carry at least one warning or error chip, fit chips included. Success and
 * info chips never count. */
export function countMapsWithWarning(mapAlerts: Record<string, Alert[]>): number {
    return Object.values(mapAlerts).filter((found) =>
        found.some((alert) => alert.color === 'warning' || alert.color === 'error'),
    ).length;
}

export function alerts(view: ShareView): Alerts {
    return {
        map: buildMapAlerts(view),
        analysisOption: buildAnalysisOptionAlerts(view),
        submit: buildSubmitAlerts(view),
    };
}
