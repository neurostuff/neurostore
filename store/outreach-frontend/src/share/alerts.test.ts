import { alerts, countMapsWithWarning } from './alerts';
import { fileColor } from './fileColor';
import type { Fit, ShareUpload, ShareView } from './types';

const fit = (outcome: Fit['outcome'], reason: string | null = null): Fit => ({ outcome, score: 0.9, reason });

const upload = (
    id: string,
    keys: string[],
    fits: Record<string, Fit | null> = {},
    over: Partial<ShareUpload> = {},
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
    key_by: {},
    map_type: 'z',
    fits,
    ...over,
});

const effect = (id: string, keys: string[], over: Partial<ShareUpload> = {}) =>
    upload(id, keys, {}, { kind: 'effect', map_type: 'effect', ...over });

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
    limits: { max_files: 9, max_file_bytes: 200 * 1024 * 1024, extensions: ['.nii.gz'], map_types: [] },
});

/** The label and colour of each alert on a map, for short assertions. */
const onMap = (v: ShareView, id: string) => (alerts(v).map[id] ?? []).map((a) => [a.label, a.color]);

describe('a fit alert on a map row', () => {
    const cases: [string, Fit, [string, string]][] = [
        ['peaks match', fit('match'), ['Peaks match', 'success']],
        ['left and right swapped', fit('lr_flip'), ['Left/right swapped', 'warning']],
        ['peaks not found', fit('no_match'), ['Peaks not found', 'warning']],
        ['cannot be checked', fit('cannot_assess'), ["Can't check", 'warning']],
        // Alone on its analysis, a reversed map is only a hint that it holds the negative values.
        ['negative values, on that analysis alone', fit('reversed_sign'), ['Matches negative values', 'info']],
    ];
    test.each(cases)('%s', (_name, fitted, expected) => {
        expect(onMap(view([upload('1', ['a'], { a: fitted })]), '1')).toEqual([expected]);
    });

    test('names the analysis in its description and says which one it is about', () => {
        const [alert] = alerts(view([upload('1', ['a'], { a: fit('no_match') })])).map['1'];
        expect(alert.analysisKey).toBe('a');
        expect(alert.description).toBe("We couldn't find the peaks of “Faces > Houses” in this file. Is it the right file?");
    });
});

describe('a map on several analyses', () => {
    const both = upload('1', ['a', 'b'], { a: fit('match'), b: fit('reversed_sign') });
    const aboutOn = (v: ShareView, key: string) =>
        (alerts(v).map['1'] ?? []).filter((alert) => alert.analysisKey === key);

    test('every row carries the same-file chip first, naming the other analyses', () => {
        const [onA] = aboutOn(view([both]), 'a');
        expect(onA.label).toBe('Same map assigned to 2 analyses');
        expect(onA.links).toEqual([{ key: 'b', name: 'Houses > Faces' }]);
        const [onB] = aboutOn(view([both]), 'b');
        expect(onB.label).toBe('Same map assigned to 2 analyses');
        expect(onB.links).toEqual([{ key: 'a', name: 'Faces > Houses' }]);
    });

    test('the chip has the file\'s colour and name, and starts closed', () => {
        const [chip] = aboutOn(view([both]), 'a');
        expect(chip.swatch).toBe(fileColor(view([both]), '1'));
        expect(chip.swatch).toBeTruthy();
        expect(chip.fileName).toBe('1.nii.gz');
        expect(chip.open).toBeUndefined();
    });

    test('each row keeps its own fit alert, closed, with no link back', () => {
        for (const [key, label] of [
            ['a', 'Peaks match'],
            ['b', 'Matches negative values'],
        ]) {
            const fitted = aboutOn(view([both]), key).filter((alert) => alert.id.includes(':fit:'));
            expect(fitted.map((alert) => alert.label)).toEqual([label]);
            expect(fitted[0].open).toBeUndefined();
            expect(fitted[0].links).toBeUndefined();
        }
    });

    test('a row with no fit still carries the chip, and nothing is forced open', () => {
        const noFit = upload('1', ['a', 'b'], { a: fit('match') });
        const onB = aboutOn(view([noFit]), 'b');
        expect(onB.map((alert) => alert.label)).toEqual(['Same map assigned to 2 analyses']);
        expect(alerts(view([noFit])).map['1'].some((alert) => alert.open)).toBe(false);
    });

    test('the chip counts and lists every analysis, and a map on one analysis has none', () => {
        const three = view([upload('1', ['a', 'b', 'c'], { a: fit('match') }), upload('2', ['a'], { a: fit('match') })]);
        three.analyses.push({ key: 'c', name: 'Both', description: null, points: 5 });
        const [chip] = alerts(three).map['1'].filter((alert) => alert.analysisKey === 'a');
        expect(chip.label).toBe('Same map assigned to 3 analyses');
        expect(chip.links?.map((link) => link.key)).toEqual(['b', 'c']);
        expect(alerts(three).map['2'].some((alert) => alert.swatch)).toBe(false);
    });

    test('an analysis the page does not know of does not count', () => {
        expect(alerts(view([upload('1', ['a', 'zzz'], { a: fit('match') })])).map['1'].some((alert) => alert.swatch)).toBe(false);
    });

    test('the colour of the reverse reads as success only beside a straight match', () => {
        expect(onMap(view([both]), '1')).toContainEqual(['Matches negative values', 'success']);
    });
});

test('an unreadable file opens its alert', () => {
    const [alert] = alerts(view([upload('1', [], {}, { check_status: 'problem', problem: 'Not NIfTI.' })])).map['1'];
    expect(alert.open).toBe(true);
});

test("the matcher's reason is added to the can't check description", () => {
    const [alert] = alerts(view([upload('1', ['a'], { a: fit('cannot_assess', 'Too few peaks.') })])).map['1'];
    expect(alert.description).toBe("We couldn't check this map against “Faces > Houses”. Too few peaks.");
});

describe('which maps get a fit alert', () => {
    const z = upload('z', ['a'], { a: fit('match') });
    const fitted = { a: fit('no_match') };

    test('a map not on the analysis has none (Unassigned shows no fit)', () => {
        expect(onMap(view([upload('1', [], fitted)]), '1')).toEqual([]);
    });
    test('an unpaired effect map has one', () => {
        expect(onMap(view([z, effect('e', ['a'], { fits: fitted })]), 'e')).toEqual([['Peaks not found', 'warning']]);
    });
    test('an effect map paired with a t/z map has none: its t/z map is the one tested', () => {
        expect(onMap(view([z, effect('e', ['a'], { fits: fitted, partner_id: 'z' })]), 'e')).toEqual([]);
    });
    test('a variance map never has one', () => {
        const variance = upload('v', ['a'], fitted, { kind: 'variance', map_type: 'variance' });
        expect(onMap(view([z, variance]), 'v')).toEqual([]);
    });
});

describe('the fit alert in the move menu', () => {
    test('is on every analysis the map was scored against, placed or not', () => {
        const map = upload('1', [], { a: fit('match'), b: fit('no_match') });
        const menu = alerts(view([map])).analysisOption['1'];
        expect(menu.a.label).toBe('Peaks match');
        expect(menu.b.label).toBe('Peaks not found');
    });
    test('a variance map has none', () => {
        const variance = upload('v', [], { a: fit('match') }, { kind: 'variance', map_type: 'variance' });
        expect(alerts(view([variance])).analysisOption['v'] ?? {}).toEqual({});
    });
});

describe('other alerts on a map row', () => {
    test('a thresholded map says so, in addition to its fit', () => {
        const map = upload('1', ['a'], { a: fit('match') }, { thresholded: true });
        const found = alerts(view([map])).map['1'];
        expect(found.map((a) => [a.label, a.color])).toEqual([
            ['Peaks match', 'success'],
            ['Thresholded', 'warning'],
        ]);
        expect(found[1].description).toBe(
            'This map looks thresholded. If you have the unthresholded one, please upload that instead.',
        );
    });

    test('an unreadable file has one error alert with its problem, and nothing else', () => {
        const bad = upload('1', ['a'], { a: fit('match') }, { check_status: 'problem', problem: 'Not a NIfTI file.', thresholded: true });
        const found = alerts(view([bad])).map['1'];
        expect(found).toHaveLength(1);
        expect(found[0]).toMatchObject({ label: 'Unreadable', color: 'error', description: 'Not a NIfTI file.' });
    });

    test('an unreadable file with no problem text still says it cannot be used', () => {
        const bad = upload('1', [], {}, { check_status: 'problem', problem: null });
        expect(alerts(view([bad])).map['1'][0].description).toBe('This file cannot be used.');
    });

    test('an effect map that runs opposite to its t/z map says so, naming the file', () => {
        const z = upload('z', ['a'], { a: fit('match') });
        const reversed = effect('e', ['a'], { partner_id: 'z', reversed: true });
        expect(alerts(view([z, reversed])).map['e']).toEqual([
            {
                id: 'e:opposite',
                label: 'Opposite to its t/z map',
                color: 'warning',
                description: 'This effect map runs opposite to z.nii.gz. Is one of them the reverse contrast?',
            },
        ]);
    });
});

describe('an effect or variance map needs a t/z map on its analysis', () => {
    const needs = (v: ShareView, id: string) =>
        (alerts(v).map[id] ?? []).filter((a) => a.label === 'Needs a t/z map').map((a) => a.analysisKey);
    const z = upload('z', ['a']);

    test('asked on an analysis that has none, for an effect or a variance map', () => {
        expect(needs(view([effect('e', ['a'])]), 'e')).toEqual(['a']);
        expect(needs(view([upload('v', ['a'], {}, { kind: 'variance', map_type: 'variance' })]), 'v')).toEqual(['a']);
    });
    test('the description tells the author what to do', () => {
        const [alert] = alerts(view([effect('e', ['a'])])).map['e'].filter((a) => a.label === 'Needs a t/z map');
        expect(alert).toMatchObject({
            color: 'warning',
            description: 'Which T or Z map does this go with? Add or upload it to this analysis.',
        });
    });
    test('not asked once a t or z map is on that analysis', () => {
        expect(needs(view([z, effect('e', ['a'])]), 'e')).toEqual([]);
    });
    test('an F map is not a t/z map', () => {
        expect(needs(view([upload('f', ['a'], {}, { map_type: 'f' }), effect('e', ['a'])]), 'e')).toEqual(['a']);
    });
    test('an unreadable t or z map does not count', () => {
        const bad = upload('z', ['a'], {}, { check_status: 'problem' });
        expect(needs(view([bad, effect('e', ['a'])]), 'e')).toEqual(['a']);
    });
    test('checked per analysis', () => {
        expect(needs(view([z, effect('e', ['a', 'b'])]), 'e')).toEqual(['b']);
    });
    test('not asked in Unassigned', () => {
        expect(needs(view([effect('e', [])]), 'e')).toEqual([]);
    });
});

describe('submit reminders', () => {
    const submit = (v: ShareView) => alerts(v).submit.map((a) => [a.label, a.description, a.color, a.analysisKey]);

    test('an analysis with no map is a nonblocking reminder', () => {
        expect(submit(view([upload('1', ['a'])]))).toEqual([
            ['No map for “Houses > Faces” yet.', 'This is nonblocking. You can submit anyway.', 'info', undefined],
        ]);
    });
    test('several analyses with no map are one alert that names them', () => {
        const three = view([upload('1', ['a'])]);
        three.analyses.push({ key: 'c', name: 'Cars > Faces' } as ShareView['analyses'][number]);
        expect(submit(three)).toEqual([
            ['2 analyses above have no map yet: “Houses > Faces” and “Cars > Faces”.', 'This is nonblocking. You can submit anyway.', 'info', undefined],
        ]);
    });
    test('readable maps on no analysis are one alert that counts them', () => {
        const one = submit(view([upload('1', ['a']), upload('2', ['b']), upload('3', [])]));
        expect(one).toEqual([
            ['1 map above is not part of an analysis yet.', 'This is nonblocking - you can submit anyway.', 'info', undefined],
        ]);
        const two = submit(view([upload('1', ['a']), upload('2', ['b']), upload('3', []), upload('4', [])]));
        expect(two).toEqual([
            ['2 maps above are not part of an analysis yet.', 'This is nonblocking - you can submit anyway.', 'info', undefined],
        ]);
    });
    test('a variance map on no analysis is counted, an unreadable file is not', () => {
        const maps = [
            upload('1', ['a']),
            upload('2', ['b']),
            upload('v', [], {}, { kind: 'variance', map_type: 'variance' }),
            upload('x', [], {}, { check_status: 'problem' }),
        ];
        expect(submit(view(maps))).toEqual([
            ['1 map above is not part of an analysis yet.', 'This is nonblocking - you can submit anyway.', 'info', undefined],
        ]);
    });
    test('the which-analysis reminder is never on the map row', () => {
        expect(alerts(view([upload('1', [])])).map['1']).toEqual([]);
    });
});

describe('maps with a warning at submit', () => {
    const count = (uploads: ShareUpload[]) => countMapsWithWarning(alerts(view(uploads)).map);
    test('a map with only info chips is not counted', () => {
        // On two analyses it carries the info chip "Same map assigned to 2 analyses".
        const two = upload('1', ['a', 'b'], { a: fit('match'), b: fit('match') });
        expect(alerts(view([two])).map['1'].some((alert) => alert.color === 'info')).toBe(true);
        expect(count([two])).toBe(0);
    });
    test('a map with only success chips is not counted', () => {
        expect(count([upload('1', ['a'], { a: fit('match') })])).toBe(0);
    });
    test.each(['no_match', 'cannot_assess', 'lr_flip'] as const)('a %s fit is counted', (outcome) => {
        expect(count([upload('1', ['a'], { a: fit(outcome) }), upload('2', ['b'], { b: fit('match') })])).toBe(1);
    });
    test('an error is counted', () => {
        expect(count([upload('1', ['a'], {}, { check_status: 'problem', problem: 'bad' })])).toBe(1);
    });
    test('a map is counted once however many warnings it has', () => {
        const map = upload('1', ['a', 'b'], { a: fit('no_match'), b: fit('lr_flip') }, { thresholded: true });
        expect(count([map])).toBe(1);
    });
});
