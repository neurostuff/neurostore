import { originalKey } from "./grouping";
import type { Fit, ShareUpload, ShareView } from "./types";

export type AlertColor = "success" | "warning" | "info" | "error";

/** What the author sees about a map: a clickable label that opens its description. The
 * colour is the only place the word "warning" lives. One issue raises one alert. */
export interface Alert {
    id: string;
    label: string;
    description: string;
    color: AlertColor;
    /** The analysis it is about, when it is about one. */
    analysisKey?: string;
    /** The map it is about, on a submit reminder that is about one. */
    uploadId?: string;
    /** On a fit alert: which side of the map's sign the analysis sits on, when it sits on one. A
     * map's original is the one it matches straight. */
    side?: 'positive' | 'negative';
    /** On the alert saying a map also sits on other analyses; shown with a link icon. */
    linked?: boolean;
    /** Starts open, where the author should read it without asking. Only one alert shows at a time. */
    open?: boolean;
    /** Analyses the description points to, each shown as a link that scrolls to it. */
    links?: { key: string; name: string }[];
    /** What comes before the links, when the description does not already say. */
    linksLabel?: string;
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
        case "match":
            return {
                ...base,
                label: "Peaks match",
                side: "positive",
                color: "success",
                description: `The peaks of ${quotedName} line up with this map.`,
            };
        case "reversed_sign":
            return {
                ...base,
                label: "Matches negative values",
                side: "negative",
                color: alsoMatchesStraight ? "success" : "info",
                description: `The peaks of ${quotedName} match the negative values of this map.`,
            };
        case "lr_flip":
            return {
                ...base,
                label: "Left/right swapped",
                side: "positive",
                color: "warning",
                description: `Left and right look swapped compared with ${quotedName}.`,
            };
        case "no_match":
            return {
                ...base,
                label: "Peaks not found",
                color: "warning",
                description: `We couldn't find the peaks of ${quotedName} in this file. Is it the right file?`,
            };
        case "cannot_assess":
            return {
                ...base,
                label: "Can't check",
                color: "info",
                description: `We couldn't check this map against ${quotedName}.${fit.reason ? ` ${fit.reason}` : ""}`,
            };
    }
}

/** A usable t or z map sits on the analysis. An F map is no effect map's partner. */
const hasStatistic = (view: ShareView, analysisKey: string) =>
    view.uploads.some(
        (upload) =>
            (upload.map_type === "t" || upload.map_type === "z") &&
            upload.check_status !== "problem" &&
            upload.analysis_keys.includes(analysisKey),
    );

const createAnalysisKeyToNameMap = (view: ShareView) =>
    new Map(view.analyses.map((analysis) => [analysis.key, analysis.name]));

/** The map is also on an analysis it matches straight, so its negative values are the
 * reverse contrast, as meant. */
const matchesStraight = (upload: ShareUpload) =>
    upload.analysis_keys.some((assignedKey) => upload.fits[assignedKey]?.outcome === "match");

/** Every alert on each map's row, by upload id. */
export function buildMapAlerts(view: ShareView): Record<string, Alert[]> {
    const analysisNames = createAnalysisKeyToNameMap(view);
    const uploadsById = new Map(view.uploads.map((upload) => [upload.id, upload]));
    const byUpload: Record<string, Alert[]> = {};
    for (const upload of view.uploads) {
        if (upload.check_status === "problem") {
            // Nothing else about an unreadable file is worth the author's time.
            byUpload[upload.id] = [
                {
                    id: `${upload.id}:unreadable`,
                    label: "Unreadable",
                    color: "error",
                    open: true,
                    description: upload.problem ?? "This file cannot be used.",
                },
            ];
            continue;
        }
        const mapAlerts: Alert[] = [];
        const partnerUpload = upload.kind === "effect" ? uploadsById.get(upload.partner_id ?? "") : undefined;
        // A variance map matches nothing by design, and an effect map with a t/z map is
        // tested through that map.
        if (upload.kind !== "variance" && !partnerUpload)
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
        // A map on several analyses shows on each. The original's row says where its clones are.
        // A clone's row opens its own fit alert, which points back to the original; with no fit
        // to carry that, it opens a linked alert of its own.
        const original = originalKey(upload, view);
        if (original && upload.analysis_keys.length > 1) {
            const named = (key: string) => ({ key, name: analysisNames.get(key) ?? key });
            const clones = upload.analysis_keys.filter((key) => key !== original);
            mapAlerts.unshift({
                id: `${upload.id}:linked:${original}`,
                label: "Linked",
                color: "warning",
                linked: true,
                open: true,
                description: "This map is also on the following analyses:",
                links: clones.map(named),
                analysisKey: original,
            });
            for (const key of clones) {
                const fitted = mapAlerts.find((alert) => alert.analysisKey === key && alert.id.includes(":fit:"));
                if (fitted) {
                    fitted.open = true;
                    fitted.links = [named(original)];
                    fitted.linksLabel = "Original:";
                } else
                    mapAlerts.unshift({
                        id: `${upload.id}:linked:${key}`,
                        label: "Linked",
                        color: "warning",
                        linked: true,
                        open: true,
                        description: "The original of this map is on:",
                        links: [named(original)],
                        analysisKey: key,
                    });
            }
        }
        if (upload.thresholded)
            mapAlerts.push({
                id: `${upload.id}:thresholded`,
                label: "Thresholded",
                color: "info",
                description:
                    "This map looks thresholded. If you have the unthresholded one, please upload that instead.",
            });
        if (partnerUpload && upload.reversed)
            mapAlerts.push({
                id: `${upload.id}:opposite`,
                label: "Opposite to its t/z map",
                color: "warning",
                description: `This effect map runs opposite to ${partnerUpload.filename}. Is one of them the reverse contrast?`,
            });
        if (upload.kind === "effect" || upload.kind === "variance")
            for (const analysisKey of upload.analysis_keys)
                if (!hasStatistic(view, analysisKey))
                    mapAlerts.push({
                        id: `${upload.id}:needs-statistic:${analysisKey}`,
                        label: "Needs a t/z map",
                        color: "info",
                        description: "Which T or Z map does this go with? Add or upload it to this analysis.",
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
        if (upload.kind === "variance") continue;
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
    for (const upload of view.uploads)
        if (upload.analysis_keys.length === 0 && upload.check_status !== "problem" && upload.kind !== "variance")
            submit.push({
                id: `${upload.id}:which-analysis`,
                label: "Which analysis is this map?",
                color: "info",
                description: `${upload.filename} is not on an analysis yet. Move it to one.`,
                uploadId: upload.id,
            });
    for (const analysis of view.analyses)
        if (!view.uploads.some((upload) => upload.analysis_keys.includes(analysis.key)))
            submit.push({
                id: `no-map:${analysis.key}`,
                label: `No map for “${analysis.name}” yet`,
                color: "info",
                description: "This is nonblocking. You can submit anyway.",
                analysisKey: analysis.key,
            });
    return submit;
}

export function alerts(view: ShareView): Alerts {
    return {
        map: buildMapAlerts(view),
        analysisOption: buildAnalysisOptionAlerts(view),
        submit: buildSubmitAlerts(view),
    };
}
