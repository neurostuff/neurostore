import type { ShareUpload, ShareView } from './types';

/** A t/z map with the effect and variance maps that go with it: the unit the author moves.
 * An effect map with no t/z map beside it is a group of its own. */
export interface Group {
    lead: ShareUpload;
    members: ShareUpload[];
}

export interface Board {
    /** Groups with no analysis yet. */
    unassigned: Group[];
    /** Every analysis, in the paper's order, with the groups on it. */
    analyses: Map<string, Group[]>;
}

/** Where each usable file sits: on the analyses the server saved for it, else in Unassigned.
 * Every map is placed by its own analyses, lead or member. In a list a member sits with its
 * lead only when the lead is in that list too; otherwise it leads a group of its own there.
 * The page has no confidence rule of its own; a saved guess is the server's call, and
 * alerts never move a map. Files that could not be read are left off, as they cannot go on
 * an analysis (the page lists them with their error instead). */
export function board(view: ShareView): Board {
    const usable = view.uploads.filter((upload) => upload.check_status === 'ok');
    const byId = new Map(usable.map((upload) => [upload.id, upload]));
    const known = new Set(view.analyses.map((analysis) => analysis.key));
    // The lists a map is in: its analyses, or Unassigned (null) when it has none.
    const listsOf = (upload: ShareUpload): (string | null)[] => {
        const keys = upload.analysis_keys.filter((key) => known.has(key));
        return keys.length > 0 ? keys : [null];
    };
    const leadOf = (upload: ShareUpload) => {
        const partner = upload.partner_id ? byId.get(upload.partner_id) : undefined;
        return !partner || partner.id === upload.id || partner.partner_id ? undefined : partner;
    };
    const groupsIn = (list: string | null): Group[] => {
        const here = usable.filter((upload) => listsOf(upload).includes(list));
        const leadIn = (upload: ShareUpload) => {
            const lead = leadOf(upload);
            return lead && listsOf(lead).includes(list) ? lead : undefined;
        };
        return here
            .filter((upload) => !leadIn(upload))
            .map((lead) => ({ lead, members: here.filter((other) => leadIn(other)?.id === lead.id) }));
    };
    const analyses = new Map<string, Group[]>(view.analyses.map((analysis) => [analysis.key, groupsIn(analysis.key)]));
    return { unassigned: groupsIn(null), analyses };
}

/** Who placed ``upload`` on ``key``. Older answers hold one value for every analysis. */
export const placedBy = (upload: ShareUpload, key: string) => upload.key_by[key] ?? upload.assigned_by;

/** The system's placement on this analysis still stands: the author has not answered it. A
 * map in Unassigned is never a suggestion. The server may still mark a member that followed
 * its t/z map as "set"; that is a suggestion too. */
export const isSuggestionOn = (upload: ShareUpload, key: string | null) =>
    key !== null && upload.analysis_keys.includes(key) && placedBy(upload, key) !== 'author';

/** The analysis a map's row is the original on: the one it matches straight, else the first of
 * its analyses in the paper's order. A member's original is the one its t/z map's is, when
 * it is there too. Its other analyses are clones. Null for a map in Unassigned. */
export function originalKey(upload: ShareUpload, view: ShareView): string | null {
    const known = view.analyses.map((analysis) => analysis.key).filter((key) => upload.analysis_keys.includes(key));
    if (known.length === 0) return null;
    const lead = upload.partner_id ? view.uploads.find((other) => other.id === upload.partner_id) : undefined;
    if (lead && lead.id !== upload.id && !lead.partner_id && lead.check_status === 'ok') {
        const leadKey = originalKey(lead, view);
        if (leadKey && known.includes(leadKey)) return leadKey;
    }
    const outcome = (key: string) => upload.fits[key]?.outcome;
    return (
        known.find((key) => outcome(key) === 'match') ??
        known.find((key) => outcome(key) === 'lr_flip') ??
        known[0]
    );
}

/** The map's row on ``key`` is a clone: it is on several analyses and this is not the original. */
export const isClone = (upload: ShareUpload, key: string | null, view: ShareView) =>
    key !== null && upload.analysis_keys.length > 1 && originalKey(upload, view) !== key;

/** The analyses to send for a map after the author moves it. ``from`` is the analysis they
 * moved it off (null from Unassigned), ``to`` where it goes. A map on several analyses keeps
 * the others. */
export function moveKeys(keys: string[], to: string | null, from: string | null): string[] {
    const rest = from ? keys.filter((key) => key !== from) : keys;
    return to === null || rest.includes(to) ? rest : [...rest, to];
}

/** What a map is left on when its row on ``from`` goes: the clone alone, or, for the original,
 * the whole map, since the clones only make sense beside it. An empty list is sent as is: it
 * records the author's choice, so the server does not guess again. */
export function unlinkKeys(upload: ShareUpload, from: string, view: ShareView): string[] {
    return originalKey(upload, view) === from ? [] : upload.analysis_keys.filter((key) => key !== from);
}

export interface Change {
    id: string;
    /** The analyses the map ends up on. */
    keys?: string[];
    /** Analyses to confirm as the author's own. */
    confirm?: string[];
}

/** The calls that move a group out of one list. Only the original can be moved: a clone's row
 * stays where it is, and each map keeps its other analyses. */
export function moves(group: Group, to: string | null, from: string | null, view: ShareView): Change[] {
    return [group.lead, ...group.members]
        .filter((upload) => from === null || originalKey(upload, view) === from)
        .map((upload) => ({ id: upload.id, keys: moveKeys(upload.analysis_keys, to, from) }));
}

/** The calls that take a group off an analysis: each clone goes alone, each original goes with
 * its clones. */
export const unlinks = (group: Group, from: string, view: ShareView): Change[] =>
    [group.lead, ...group.members]
        .filter((upload) => upload.analysis_keys.includes(from))
        .map((upload) => ({ id: upload.id, keys: unlinkKeys(upload, from, view) }));

const suggestionsOn = (group: Group, key: string) =>
    [group.lead, ...group.members].filter((upload) => isSuggestionOn(upload, key));

/** Confirm: the placements on ``key`` that are still suggestions become the author's. Nothing
 * else about the map is touched, so its other analyses stay suggestions. */
export const confirm = (group: Group, key: string): Change[] =>
    suggestionsOn(group, key).map((upload) => ({ id: upload.id, confirm: [key] }));

/** Reject: the suggested rows on ``key`` go. A clone goes alone; an original goes with its
 * clones, and the map waits in Unassigned. */
export const reject = (group: Group, key: string, view: ShareView): Change[] =>
    suggestionsOn(group, key).map((upload) => ({ id: upload.id, keys: unlinkKeys(upload, key, view) }));

/** The analyses whose name holds ``query``, for the move menu's search box. */
export function filterAnalyses<T extends { name: string }>(analyses: T[], query: string): T[] {
    const wanted = query.trim().toLowerCase();
    return wanted ? analyses.filter((analysis) => analysis.name.toLowerCase().includes(wanted)) : analyses;
}

/** How many maps the author has dealt with: a map counts once it is on an analysis, on its
 * own, whatever its t/z map or members are doing. Files that could not be read are not
 * counted, as they cannot be dealt with here. */
export function progress(view: ShareView): { done: number; total: number } {
    const known = new Set(view.analyses.map((analysis) => analysis.key));
    const usable = view.uploads.filter((upload) => upload.check_status === 'ok');
    return {
        done: usable.filter((upload) => upload.analysis_keys.some((key) => known.has(key))).length,
        total: usable.length,
    };
}

/** What the submit step sums up: the maps that came up, how many are still on no analysis
 * and how many of the paper's analyses have a map and how many are still empty. */
export function summary(view: ShareView): { uploaded: number; unassigned: number; filled: number; empty: number } {
    const { done, total } = progress(view);
    const filled = view.analyses.filter((analysis) =>
        view.uploads.some((upload) => upload.check_status === 'ok' && upload.analysis_keys.includes(analysis.key))
    ).length;
    return { uploaded: total, unassigned: total - done, filled, empty: view.analyses.length - filled };
}
