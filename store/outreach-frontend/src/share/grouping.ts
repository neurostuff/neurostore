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

/** The analyses to send for a map after the author moves it. ``from`` is the
 * analysis they moved it off (null from Unassigned), ``to`` where it goes (null for the
 * Unassigned, which also covers "remove from analysis"). A map on several analyses keeps the
 * others. An empty list is sent as is: it records the author's choice, so the server
 * does not guess again. */
export function moveKeys(keys: string[], to: string | null, from: string | null): string[] {
    const rest = from ? keys.filter((key) => key !== from) : keys;
    return to === null || rest.includes(to) ? rest : [...rest, to];
}

/** The calls that move a group out of one list: each map, lead or member, sent the analyses
 * it ends up on. Every map is placed on its own, so each keeps the analyses it has apart
 * from the one it moved off. */
export function moves(group: Group, to: string | null, from: string | null): { id: string; keys: string[] }[] {
    return [group.lead, ...group.members].map((upload) => ({
        id: upload.id,
        keys: moveKeys(upload.analysis_keys, to, from),
    }));
}

/** A placement the author has not chosen yet: the system put the map on an analysis. A
 * map in Unassigned is never a suggestion. The server may still mark a member that followed
 * its t/z map as "set"; that is a suggestion too. */
export const isSuggestion = (upload: ShareUpload) =>
    upload.assigned_by !== 'author' && upload.analysis_keys.length > 0;

const suggestionsIn = (group: Group) => [group.lead, ...group.members].filter(isSuggestion);

/** Confirm: the same analyses, sent again as the author's choice. Only the maps in the group
 * that are still suggestions; a map the author already chose is left alone. */
export const confirm = (group: Group): { id: string; keys: string[] }[] =>
    suggestionsIn(group).map((upload) => ({ id: upload.id, keys: upload.analysis_keys }));

/** Reject: no analysis, as the author's choice, so the map waits in Unassigned. */
export const reject = (group: Group): { id: string; keys: string[] }[] =>
    suggestionsIn(group).map((upload) => ({ id: upload.id, keys: [] }));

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
