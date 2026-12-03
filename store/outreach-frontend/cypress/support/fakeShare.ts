/** A stateful fake of the author's API (/api/share/*, store/backend/neurostore/outreach/share.py),
 * installed with cy.intercept so no backend runs.
 *
 * It keeps a ShareView and applies each request to it exactly as sent: a PATCH sets the upload's
 * analysis_keys, confirm_keys, map_type or partner_id; a remove drops the upload; an issue is
 * appended; submit locks the draft. It has NO matcher logic: where a file lands when it is
 * uploaded comes from the scenario's ``arriving`` entries, and the suggestions in the starting view
 * are fixed data. The one piece of bookkeeping it copies from the server is who placed a map on
 * each analysis (key_by), because the page draws dashed (suggestion) and solid (author) borders
 * from it:
 *   - analysis_keys equal to what the map already holds: every one becomes the author's;
 *   - otherwise a kept analysis keeps its owner and an added one is the author's;
 *   - confirm_keys makes those analyses the author's.
 * Every request is recorded in ``requests`` for assertions on bodies and query strings. */
import type { MapType, ShareUpload, ShareView } from '../../src/share/types';
import type { Scenario } from '../fixtures/scenarios/build';

export interface Recorded {
    method: string;
    /** The path under /api/share, e.g. /uploads/u1. */
    path: string;
    query: Record<string, string>;
    /** The parsed JSON body; for an upload the file's size in bytes under ``bytes``. */
    body: Record<string, unknown> | null;
    bytes: number | null;
}

export interface Fake {
    requests: Recorded[];
    /** Every request with this method (and, when given, a path matching it). */
    calls: (method: string, path?: RegExp | string) => Recorded[];
    /** The current view the fake would answer with. */
    view: () => ShareView;
    /** Make the nth (1-based) PATCH from now answer with this status and message. */
    failPatch: (nth: number, status: number, detail: string) => void;
}

const KIND: Record<MapType, ShareUpload['kind']> = {
    t: 'statistic',
    z: 'statistic',
    f: 'statistic',
    effect: 'effect',
    variance: 'variance',
    other: 'other',
};

const API = '**/api/share/**';

/** Install the fake. ``papers`` maps each link's token to its scenario, so a second link in the
 * same tab can open another paper; a bare scenario answers to any token. */
export function installFake(papers: Scenario | Record<string, Scenario>): Fake {
    const byToken: Record<string, Scenario> = 'view' in papers || 'refused' in papers ? { '*': papers as Scenario } : (papers as Record<string, Scenario>);
    let current: Scenario | null = null;
    let state: ShareView | null = null;
    let serial = 0;
    const requests: Recorded[] = [];
    const failures: { at: number; status: number; detail: string }[] = [];
    let patches = 0;

    const open = (scenario: Scenario) => {
        current = scenario;
        state = scenario.view ? structuredClone(scenario.view) : null;
    };
    cy.intercept(API, (req) => {
        const url = new URL(req.url);
        const path = url.pathname.replace(/^.*\/api\/share/, '');
        const query = Object.fromEntries(url.searchParams);
        const isJson = typeof req.body === 'object' && req.body !== null && !(req.body instanceof ArrayBuffer);
        const bytes =
            req.body === undefined || req.body === null || isJson
                ? null
                : typeof req.body === 'string'
                  ? req.body.length
                  : ((req.body as ArrayBuffer).byteLength ?? null);
        requests.push({ method: req.method, path, query, body: isJson ? (req.body as Record<string, unknown>) : null, bytes });

        const ok = (view: ShareView, statusCode = 200) => req.reply({ statusCode, body: view });
        const refuse = (statusCode: number, detail: string) => req.reply({ statusCode, body: { detail, status: statusCode } });

        if (path === '/session') {
            const token = String((req.body as { token?: string })?.token ?? '');
            const scenario = byToken[token] ?? byToken['*'];
            if (!scenario || scenario.refused) return refuse(scenario?.refused ?? 401, 'This link has expired or no longer works.');
            open(scenario);
            return ok(state!);
        }
        // No session yet in this run: the cookie is not there, so the link is refused.
        if (!state) return refuse(401, 'This link has expired or no longer works.');
        const view = state!;
        const writable = () => {
            if (!view.open) {
                refuse(409, view.closed_reason ?? 'This draft is submitted.');
                return false;
            }
            return true;
        };
        const find = (id: string) => view.uploads.find((upload) => upload.id === id);

        if (path === '/draft') return ok(view);
        if (path === '/opened') {
            if (['draft', 'checked', 'contacted'].includes(view.status)) view.status = 'opened';
            return ok(view);
        }
        if (path === '/uploads' && req.method === 'POST') {
            if (!writable()) return;
            const name = query.path ?? query.filename;
            const arrived = current?.arriving?.[name] ?? {};
            serial += 1;
            const id = arrived.id ?? `new-${serial}`;
            const map_type = arrived.map_type === undefined ? 'z' : arrived.map_type;
            const next: ShareUpload = {
                id,
                filename: query.filename,
                path: query.path ?? null,
                kind: map_type ? KIND[map_type] : 'other',
                map_type_by: 'header',
                partner_id: null,
                partner_r: null,
                partner_by: null,
                reversed: false,
                size_bytes: bytes ?? 0,
                check_status: 'ok',
                problem: null,
                thresholded: false,
                analysis_keys: [],
                key_by: {},
                map_type,
                fits: {},
                ...arrived,
            };
            view.uploads.push(next);
            return ok(view, 201);
        }
        const patch = path.match(/^\/uploads\/([^/]+)$/);
        if (patch && req.method === 'PATCH') {
            patches += 1;
            const failure = failures.find((f) => f.at === patches);
            if (failure) return refuse(failure.status, failure.detail);
            if (!writable()) return;
            const row = find(patch[1]);
            if (!row) return refuse(404, 'No such file on this draft.');
            const body = (req.body ?? {}) as Record<string, unknown>;
            if ('analysis_keys' in body) {
                const keys = [...new Set(body.analysis_keys as string[])];
                if (!keys.every((key) => view.analyses.some((analysis) => analysis.key === key)))
                    return refuse(409, "analysis_keys must name this draft's analyses");
                const same = keys.length === row.analysis_keys.length && keys.every((key) => row.analysis_keys.includes(key));
                row.key_by = Object.fromEntries(keys.map((key) => [key, same || !(key in row.key_by) ? 'author' : row.key_by[key]]));
                row.analysis_keys = keys;
            }
            if ('confirm_keys' in body) {
                const confirm = body.confirm_keys as string[];
                if (!confirm.every((key) => row.analysis_keys.includes(key)))
                    return refuse(409, 'confirm_keys must name analyses the map is on');
                for (const key of confirm) row.key_by[key] = 'author';
            }
            if ('map_type' in body) {
                row.map_type = body.map_type as MapType;
                row.kind = KIND[row.map_type];
                row.map_type_by = 'author';
            }
            if ('partner_id' in body) row.partner_id = body.partner_id as string | null;
            return ok(view);
        }
        const remove = path.match(/^\/uploads\/([^/]+)\/remove$/);
        if (remove) {
            if (!writable()) return;
            view.uploads = view.uploads.filter((upload) => upload.id !== remove[1]);
            return ok(view);
        }
        if (path === '/issues') {
            const body = req.body as { kind: string; analysis_key?: string; reason?: string; note?: string };
            view.issues.push({ kind: body.kind, analysis_key: body.analysis_key ?? null, reason: body.reason ?? null, note: body.note ?? null });
            return ok(view);
        }
        if (path === '/reply') return ok(view);
        if (path === '/metadata') {
            if (!writable()) return;
            view.collection = { ...view.collection, ...((req.body as { collection?: Record<string, string> }).collection ?? {}) };
            return ok(view);
        }
        if (path === '/submit') {
            if (!writable()) return;
            const body = req.body as { name?: string };
            if (!body.name?.trim()) return refuse(409, 'Tell us who is submitting.');
            view.submitter_name = body.name.trim();
            view.status = 'submitted';
            view.open = false;
            return ok(view);
        }
        return refuse(404, `The fake has no route for ${req.method} ${path}`);
    });

    return {
        requests,
        calls: (method, path) =>
            requests.filter(
                (request) =>
                    request.method === method &&
                    (path === undefined || (typeof path === 'string' ? request.path === path : path.test(request.path)))
            ),
        view: () => state!,
        failPatch: (nth, status, detail) => {
            failures.push({ at: patches + nth, status, detail });
        },
    };
}
