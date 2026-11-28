import { tokenFrom } from './api';
import { byUploadFolder, commonFolder, inFolder, parentFolder, planUpload } from './review';
import type { Fit, ShareUpload, ShareView } from './types';

const upload = (
    id: string,
    keys: string[],
    fits: Record<string, Fit | null> = {},
    over: Partial<ShareUpload> = {}
): ShareUpload => ({
    id,
    filename: `${id}.nii.gz`,
    path: null,
    kind: 'statistic',
    map_type_by: 'name',
    partner_id: null,
    partner_r: null,
    partner_by: null,
    reversed: false,
    size_bytes: 1000,
    check_status: 'ok',
    problem: null,
    thresholded: false,
    analysis_keys: keys,
    assigned_by: 'suggestion',
    label: null,
    map_type: 'z',
    fits,
    ...over,
});

const view = (uploads: ShareUpload[]): ShareView => ({
    preview: false,
    status: 'uploading',
    open: true,
    closed_reason: null,
    paper: { title: 'A paper', journal: null, year: 2026, authors: null, doi: null, pmid: null, pmcid: null },
    analyses: [
        { key: 'a', name: 'Faces > Houses', description: null, points: 5 },
        { key: 'b', name: 'Houses > Faces', description: null, points: 5 },
    ],
    collection: {},
    software: null,
    uploads,
    issues: [],
    submitter_name: null,
    submitter_orcid: null,
    limits: { max_files: 4, max_file_bytes: 200 * 1024 * 1024, extensions: ['.nii.gz', '.nii'], map_types: [] },
});

const chosen = (name: string, path?: string) => ({ file: new File(['x'], name), path });

test('only new NIfTI files are sent; other files in a folder are passed over without comment', () => {
    const v = view([upload('1', ['a'], {}, { path: 'study/old.nii.gz' })]);
    const plan = planUpload(
        [
            chosen('a.nii.gz', 'study/a.nii.gz'),
            chosen('notes.txt', 'study/notes.txt'),
            chosen('old.nii.gz', 'study/old.nii.gz'),
        ],
        v
    );
    expect(plan.accepted.map((item) => item.path)).toEqual(['study/a.nii.gz']);
    expect(plan.refused).toEqual([]);
    expect(plan.over).toBe(0);
    expect(plan.empty).toBe(false);
});

test('a choice with no NIfTI file in it is empty', () => {
    expect(planUpload([chosen('readme.md')], view([])).empty).toBe(true);
});

test('a file over the size limit is named, and does not use up room', () => {
    const v = view([]);
    const big = { file: new File(['x'], 'big.nii.gz'), path: 'f/big.nii.gz' };
    Object.defineProperty(big.file, 'size', { value: v.limits.max_file_bytes + 1 });
    const plan = planUpload([big, chosen('ok.nii.gz', 'f/ok.nii.gz')], v);
    expect(plan.refused).toEqual([{ name: 'f/big.nii.gz', reason: 'Files over 200 MB are not supported.' }]);
    expect(plan.accepted).toHaveLength(1);
});

test('files past the limit are left out whole and counted', () => {
    const v = view([upload('1', [], {}, { path: 'a/1.nii.gz' }), upload('2', [], {}, { path: 'a/2.nii.gz' })]);
    const files = ['x', 'y', 'z', 'w'].map((name) => chosen(`${name}.nii.gz`, `b/${name}.nii.gz`));
    const plan = planUpload(files, v); // the view allows four files and holds two
    expect(plan.accepted.map((item) => item.path)).toEqual(['b/x.nii.gz', 'b/y.nii.gz']);
    expect(plan.over).toBe(2);
});

test('uploads are grouped by the folder they were chosen from, loose files apart', () => {
    const v = view([
        upload('1', [], {}, { path: 'study1/stats/z.nii.gz' }),
        upload('2', [], {}, { path: 'study2/stats/z.nii.gz' }),
        upload('3', [], {}, { path: 'study1/stats/c.nii.gz' }),
        upload('4', [], {}, { path: null }),
    ]);
    const groups = byUploadFolder(v);
    expect(groups.map((group) => group.folder)).toEqual(['study1', 'study2', null]);
    expect(groups[0].uploads.map((item) => item.inside)).toEqual(['stats/c.nii.gz', 'stats/z.nii.gz']);
    expect(groups[2].uploads.map((item) => item.inside)).toEqual(['4.nii.gz']);
});

test("the link's token is read from the URL's fragment", () => {
    expect(tokenFrom('#abc-123_X')).toBe('abc-123_X');
    expect(tokenFrom('')).toBeNull();
});

test('rows drop the folder their files share', () => {
    const folder = commonFolder([
        'paper/group.gfeat/cope1.feat/stats/zstat1.nii.gz',
        'paper/group.gfeat/cope2.feat/stats/zstat1.nii.gz',
    ]);
    expect(folder).toBe('paper/group.gfeat');
    expect(inFolder('paper/group.gfeat/cope1.feat/stats/zstat1.nii.gz', folder)).toBe('cope1.feat/stats/zstat1.nii.gz');
    expect(commonFolder(['paper/a.nii', null])).toBe('');
    expect(commonFolder(['a.nii', 'b.nii'])).toBe('');
    expect(inFolder('a.nii', '')).toBe('a.nii');
});

test("a map's folder is the one it sits in, and a loose file has none", () => {
    expect(parentFolder(upload('1', [], {}, { path: 'study/cope1.feat/stats/z.nii.gz' }))).toBe('stats');
    expect(parentFolder(upload('2', [], {}, { path: 'study/z.nii.gz' }))).toBe('study');
    expect(parentFolder(upload('3', [], {}, { path: null }))).toBeNull();
    expect(parentFolder(upload('4', [], {}, { path: 'z.nii.gz' }))).toBeNull();
});
