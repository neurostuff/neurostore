import type { ShareUpload, ShareView } from './types';

export type Tone = 'success' | 'warning' | 'info' | 'error';

export const usableFiles = (view: ShareView) => view.uploads.filter((upload) => upload.check_status === 'ok');

export function formatBytes(bytes: number): string {
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** What to send of the files the author chose, and what to tell them about the rest.
 * Anything that is not a NIfTI file, or is already uploaded, is passed over without a word:
 * a results folder holds plenty of those. Files too large are named. Files past the
 * draft's limit are left out whole, and counted, rather than picked among. */
export interface UploadPlan<T> {
    accepted: T[];
    refused: { name: string; reason: string }[];
    /** Maps left out for want of room. */
    over: number;
    /** Nothing in the choice was a NIfTI file, new to the draft. */
    empty: boolean;
}

export function planUpload<T extends { file: File; path?: string }>(files: T[], view: ShareView): UploadPlan<T> {
    const have = new Set(view.uploads.map((upload) => upload.path ?? upload.filename));
    const accepted: T[] = [];
    const refused: { name: string; reason: string }[] = [];
    let over = 0;
    let found = 0;
    for (const item of files) {
        const name = item.path ?? item.file.name;
        const lowered = item.file.name.toLowerCase();
        if (!view.limits.extensions.some((ext) => lowered.endsWith(ext)) || have.has(name)) continue;
        found += 1;
        if (item.file.size > view.limits.max_file_bytes) {
            refused.push({ name, reason: 'Files over 200 MB are not supported.' });
        } else if (view.uploads.length + accepted.length >= view.limits.max_files) {
            over += 1;
        } else {
            accepted.push(item);
        }
    }
    return { accepted, refused, over, empty: found === 0 };
}

/** The folder a file sits in, by name (the last segment of its path's directory), or null
 * for a file that came without one. */
export function parentFolder(upload: ShareUpload): string | null {
    const folders = upload.path?.split('/').slice(0, -1) ?? [];
    return folders.length > 0 ? folders[folders.length - 1] : null;
}

/** The uploads by the folder the author chose them from (the first segment of their
 * path), in the order they arrived. Files that came without a folder are together under
 * ``null``. ``inside`` is each file's path within its folder. */
export function byUploadFolder(
    view: ShareView,
): { folder: string | null; uploads: { upload: ShareUpload; inside: string }[] }[] {
    const groups = new Map<string | null, { upload: ShareUpload; inside: string }[]>();
    for (const upload of view.uploads) {
        const slash = upload.path ? upload.path.indexOf('/') : -1;
        const folder = slash > 0 ? upload.path!.slice(0, slash) : null;
        const inside = slash > 0 ? upload.path!.slice(slash + 1) : (upload.path ?? upload.filename);
        groups.set(folder, [...(groups.get(folder) ?? []), { upload, inside }]);
    }
    return [...groups].map(([folder, uploads]) => ({
        folder,
        uploads: uploads.sort((a, b) => a.inside.localeCompare(b.inside)),
    }));
}

/** The folder every path sits in, so rows can show only what tells them apart. Empty
 * when any file came without its folder or the paths share none. */
export function commonFolder(paths: (string | null)[]): string {
    if (paths.length === 0 || paths.some((path) => !path)) return '';
    const folders = paths.map((path) => path!.split('/').slice(0, -1));
    const shared: string[] = [];
    for (const [index, segment] of folders[0].entries()) {
        if (!folders.every((folder) => folder[index] === segment)) break;
        shared.push(segment);
    }
    return shared.join('/');
}

/** ``path`` without the ``folder`` it sits in. */
export const inFolder = (path: string, folder: string) =>
    folder && path.startsWith(`${folder}/`) ? path.slice(folder.length + 1) : path;

/** A file's path inside the folder all the uploads share: enough to tell
 * cope1.feat/stats/zstat1 from cope2's, without repeating the folder on every row. */
export const shownPath = (upload: ShareUpload, folder: string) =>
    upload.path ? inFolder(upload.path, folder) : upload.filename;

/** The uploads in reading order: each statistic map, then the maps that go with it. */
export function ordered(view: ShareView): ShareUpload[] {
    const ids = new Set(view.uploads.map((upload) => upload.id));
    const leaders = view.uploads.filter((upload) => !upload.partner_id || !ids.has(upload.partner_id));
    return leaders.flatMap((leader) => [leader, ...view.uploads.filter((upload) => upload.partner_id === leader.id)]);
}

export const TYPE_LABELS: Record<string, string> = {
    t: 't map',
    z: 'z map',
    f: 'F map',
    effect: 'effect map',
    variance: 'variance map',
    other: 'other',
};

/** What the folder picker calls the maps that sit directly in the folder the author chose. */
export const CHOSEN_FOLDER = 'In the chosen folder';
export const FOLDER_COLOUR = 'grey.700';
