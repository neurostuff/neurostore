import {
    board,
    confirm,
    filterAnalyses,
    isClone,
    isSuggestionOn,
    moveKeys,
    moves,
    originalKey,
    reject,
    summary,
    unlinks,
} from './grouping';
import type { Fit, ShareUpload, ShareView } from './types';

const upload = (id: string, keys: string[], over: Partial<ShareUpload> = {}): ShareUpload => ({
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
    assigned_by: keys.length > 0 ? 'suggestion' : null,
    key_by: {},
    map_type: 'z',
    fits: {},
    ...over,
});

const effectOf = (id: string, partner: string, keys: string[], over: Partial<ShareUpload> = {}) =>
    upload(id, keys, {
        kind: 'effect',
        map_type: 'effect',
        partner_id: partner,
        partner_by: 'name',
        assigned_by: keys.length > 0 ? 'set' : null,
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
        { key: 'c', name: 'Both', description: null, points: 5 },
    ],
    collection: {},
    software: null,
    uploads,
    issues: [],
    submitter_name: null,
    submitter_orcid: null,
    limits: { max_files: 9, max_file_bytes: 200 * 1024 * 1024, extensions: ['.nii.gz'], map_types: [] },
});

const fit = (outcome: Fit['outcome']): Fit => ({ outcome, score: 0.9, reason: null });

const ids = (groups: { lead: ShareUpload; members: ShareUpload[] }[]) =>
    groups.map((group) => [group.lead.id, ...group.members.map((member) => member.id)]);

test('a map with a saved guess sits in that analysis, one with none in Unassigned', () => {
    const { unassigned, analyses } = board(view([upload('1', ['a']), upload('2', [])]));
    expect(ids(unassigned)).toEqual([['2']]);
    expect(ids(analyses.get('a')!)).toEqual([['1']]);
});

test('every analysis has an entry, empty when nothing is on it', () => {
    const { analyses } = board(view([upload('1', ['a'])]));
    expect([...analyses.keys()]).toEqual(['a', 'b', 'c']);
    expect(analyses.get('b')).toEqual([]);
});

test('the board does not second-guess a saved guess by its fit', () => {
    const weak = upload('1', ['a'], { fits: { a: { outcome: 'no_match', score: 0.1, reason: null } } });
    expect(ids(board(view([weak])).analyses.get('a')!)).toEqual([['1']]);
});

test("an author's own choice places a map the same way, including back in Unassigned", () => {
    const placed = upload('1', ['b'], { assigned_by: 'author' });
    const returned = upload('2', [], { assigned_by: 'author' });
    const { unassigned, analyses } = board(view([placed, returned]));
    expect(ids(analyses.get('b')!)).toEqual([['1']]);
    expect(ids(unassigned)).toEqual([['2']]);
});

test('effect and variance maps travel with their t/z map', () => {
    const lead = upload('1', ['a']);
    const { analyses } = board(view([lead, effectOf('2', '1', ['a']), effectOf('3', '1', ['a'], { kind: 'variance' })]));
    expect(ids(analyses.get('a')!)).toEqual([['1', '2', '3']]);
});

test('a set whose t/z map has no analysis waits in Unassigned together', () => {
    const { unassigned } = board(view([upload('1', []), effectOf('2', '1', [])]));
    expect(ids(unassigned)).toEqual([['1', '2']]);
});

test('an effect map uploaded alone is a group of its own', () => {
    const { unassigned } = board(view([upload('1', [], { kind: 'effect', map_type: 'effect' })]));
    expect(ids(unassigned)).toEqual([['1']]);
});

test('an effect map whose partner was removed leads its own group', () => {
    const { analyses } = board(view([effectOf('2', 'gone', ['b'])]));
    expect(ids(analyses.get('b')!)).toEqual([['2']]);
});

test('an effect map the author placed apart from its t/z map is placed on its own', () => {
    const lead = upload('1', ['a']);
    const apart = effectOf('2', '1', ['b'], { assigned_by: 'author' });
    const { analyses } = board(view([lead, apart]));
    expect(ids(analyses.get('a')!)).toEqual([['1']]);
    expect(ids(analyses.get('b')!)).toEqual([['2']]);
});

test('a member is placed by its own analyses, not its t/z map\'s, even when no one chose them', () => {
    const lead = upload('1', ['a']);
    const elsewhere = effectOf('2', '1', ['b']);
    const { analyses } = board(view([lead, elsewhere]));
    expect(ids(analyses.get('a')!)).toEqual([['1']]);
    expect(ids(analyses.get('b')!)).toEqual([['2']]);
});

test('a member with no analysis waits in Unassigned while its placed t/z map sits on one', () => {
    const { unassigned, analyses } = board(view([upload('1', ['a']), effectOf('2', '1', [])]));
    expect(ids(analyses.get('a')!)).toEqual([['1']]);
    expect(ids(unassigned)).toEqual([['2']]);
});

test('a t/z map on two analyses shares each with only the members that are also there', () => {
    const lead = upload('1', ['a', 'b']);
    const { analyses } = board(view([lead, effectOf('2', '1', ['a']), effectOf('3', '1', ['b'])]));
    expect(ids(analyses.get('a')!)).toEqual([['1', '2']]);
    expect(ids(analyses.get('b')!)).toEqual([['1', '3']]);
});

test('a map on two analyses shows in both analyses', () => {
    const { analyses } = board(view([upload('1', ['a', 'b'])]));
    expect(ids(analyses.get('a')!)).toEqual([['1']]);
    expect(ids(analyses.get('b')!)).toEqual([['1']]);
});

test('files that could not be used are left off the board', () => {
    const bad = upload('1', [], { check_status: 'problem', problem: 'Not a NIfTI file.' });
    const { unassigned, analyses } = board(view([bad]));
    expect(unassigned).toEqual([]);
    expect(analyses.get('a')).toEqual([]);
});

test('groups keep the order the files came in', () => {
    const { unassigned } = board(view([upload('2', []), upload('1', []), upload('3', [])]));
    expect(ids(unassigned)).toEqual([['2'], ['1'], ['3']]);
});

test('moving a map out of Unassigned puts it on the chosen analysis alone', () => {
    expect(moveKeys([], 'b', null)).toEqual(['b']);
});

test('moving from one analysis to another swaps only that one', () => {
    expect(moveKeys(['a', 'b'], 'c', 'a')).toEqual(['b', 'c']);
    expect(moveKeys(['a'], 'b', 'a')).toEqual(['b']);
});

test('moving onto an analysis it is already on changes nothing else', () => {
    expect(moveKeys(['a', 'b'], 'b', 'a')).toEqual(['b']);
    expect(moveKeys(['a'], 'a', 'a')).toEqual(['a']);
});

test('removing from an analysis, or moving to Unassigned, drops only that analysis', () => {
    expect(moveKeys(['a', 'b'], null, 'a')).toEqual(['b']);
    expect(moveKeys(['a'], null, 'a')).toEqual([]);
});

test('searching analyses ignores case and spaces, and an empty search keeps them all', () => {
    const found = [
        { key: 'a', name: 'Faces > Houses' },
        { key: 'b', name: 'Houses > Faces' },
        { key: 'c', name: 'Both' },
    ];
    expect(filterAnalyses(found, '  ')).toHaveLength(3);
    expect(filterAnalyses(found, 'BOTH').map((analysis) => analysis.key)).toEqual(['c']);
    expect(filterAnalyses(found, 'zzz')).toEqual([]);
});

test('moving a group moves each original and leaves a clone where it is', () => {
    const lead = upload('1', ['a', 'b'], { fits: { a: fit('match'), b: fit('reversed_sign') } });
    const member = effectOf('2', '1', ['a']);
    const group = { lead, members: [member] };
    const v = view([lead, member]);
    expect(moves(group, 'c', 'a', v)).toEqual([
        { id: '1', keys: ['b', 'c'] },
        { id: '2', keys: ['c'] },
    ]);
    // On b the lead is a clone: its row cannot be moved.
    expect(moves({ lead, members: [] }, 'c', 'b', v)).toEqual([]);
    expect(moves(group, 'c', null, v).map((change) => change.id)).toEqual(['1', '2']);
});

test('the summary counts maps, maps still on no analysis, and analyses with and without a map', () => {
    const v = view([
        upload('1', ['a']),
        upload('2', []),
        upload('3', [], { kind: 'effect', partner_id: '2' }),
    ]);
    // Three maps came up; the unplaced t/z map and its effect map wait.
    expect(summary(v)).toEqual({ uploaded: 3, unassigned: 2, filled: 1, empty: 2 });
});

test('a map counts as done once it is on an analysis, wherever its t/z map or members are', () => {
    const lead = upload('1', ['a', 'b']);
    const v = view([lead, effectOf('2', '1', ['a']), effectOf('3', '1', ['b']), effectOf('4', '1', [])]);
    expect(summary(v)).toMatchObject({ uploaded: 4, unassigned: 1 });
});

test('with nothing uploaded all three analyses are empty', () => {
    expect(summary(view([]))).toEqual({ uploaded: 0, unassigned: 0, filled: 0, empty: 3 });
});

describe('original and clone', () => {
    const v = (uploads: ShareUpload[]) => view(uploads);

    test('the original is the analysis the map matches straight, else the first in the paper order', () => {
        const straight = upload('1', ['a', 'b'], { fits: { a: fit('reversed_sign'), b: fit('match') } });
        const flipped = upload('2', ['a', 'b'], { fits: { a: fit('no_match'), b: fit('lr_flip') } });
        const none = upload('3', ['c', 'b']);
        const all = v([straight, flipped, none]);
        expect(originalKey(straight, all)).toBe('b');
        expect(originalKey(flipped, all)).toBe('b');
        expect(originalKey(none, all)).toBe('b');
        expect(originalKey(upload('4', []), all)).toBeNull();
    });

    test('a member is the original where its t/z map is', () => {
        const lead = upload('1', ['a', 'b'], { fits: { a: fit('match'), b: fit('reversed_sign') } });
        const member = effectOf('2', '1', ['a', 'b'], { fits: { a: fit('no_match'), b: fit('match') } });
        expect(originalKey(member, v([lead, member]))).toBe('a');
        // Not there with its lead: it falls back on its own fits.
        const apart = effectOf('3', '1', ['b', 'c'], { fits: { b: fit('match') } });
        expect(originalKey(apart, v([lead, apart]))).toBe('b');
    });

    test('a map on one analysis has no clone; on several every row but the original is one', () => {
        const solo = upload('1', ['a']);
        const both = upload('2', ['a', 'b'], { fits: { a: fit('match') } });
        const all = v([solo, both]);
        expect(isClone(solo, 'a', all)).toBe(false);
        expect(isClone(both, 'a', all)).toBe(false);
        expect(isClone(both, 'b', all)).toBe(true);
        expect(isClone(both, null, all)).toBe(false);
    });

    test('unlinking a clone takes only it; unlinking the original takes every clone too', () => {
        const map = upload('1', ['a', 'b', 'c'], { fits: { a: fit('match') } });
        const all = v([map]);
        expect(unlinks({ lead: map, members: [] }, 'b', all)).toEqual([{ id: '1', keys: ['a', 'c'] }]);
        expect(unlinks({ lead: map, members: [] }, 'a', all)).toEqual([{ id: '1', keys: [] }]);
        expect(unlinks({ lead: map, members: [] }, 'zzz', all)).toEqual([]);
    });
});

describe('suggestions and the answers to them', () => {
    const suggested = (id: string, keys: string[], by: ShareUpload['assigned_by'] = 'suggestion') =>
        upload(id, keys, { assigned_by: by });

    test('a placement is a suggestion unless the author chose it; an unplaced map has none', () => {
        expect(isSuggestionOn(suggested('1', ['a']), 'a')).toBe(true);
        // The server still marks a member that followed its t/z map as "set"; it is a suggestion too.
        expect(isSuggestionOn(suggested('2', ['a'], 'set'), 'a')).toBe(true);
        expect(isSuggestionOn(suggested('3', ['a'], 'author'), 'a')).toBe(false);
        expect(isSuggestionOn(suggested('4', [], null), null)).toBe(false);
        expect(isSuggestionOn(suggested('5', ['a']), 'b')).toBe(false);
    });

    test('each analysis of a map is answered on its own', () => {
        const mixed = upload('1', ['a', 'b'], { key_by: { a: 'author', b: 'suggestion' } });
        expect(isSuggestionOn(mixed, 'a')).toBe(false);
        expect(isSuggestionOn(mixed, 'b')).toBe(true);
    });

    const lead = upload('1', ['a', 'b'], { fits: { a: fit('match') } });
    const group = {
        lead,
        members: [suggested('2', ['a'], 'set'), suggested('3', ['a'], 'author')],
    };
    const all = view([lead, ...group.members]);

    test('confirming answers only the suggestions on that analysis, and leaves a user choice alone', () => {
        expect(confirm(group, 'a')).toEqual([
            { id: '1', confirm: ['a'] },
            { id: '2', confirm: ['a'] },
        ]);
        // The clone is confirmed on its own.
        expect(confirm(group, 'b')).toEqual([{ id: '1', confirm: ['b'] }]);
    });

    test('rejecting the clone drops only it; rejecting the original drops the map', () => {
        expect(reject(group, 'b', all)).toEqual([{ id: '1', keys: ['a'] }]);
        expect(reject(group, 'a', all)).toEqual([
            { id: '1', keys: [] },
            { id: '2', keys: [] },
        ]);
    });

    test('with no suggestion on the analysis there is nothing to answer', () => {
        const decided = { lead: suggested('1', ['a'], 'author'), members: [] };
        expect(confirm(decided, 'a')).toEqual([]);
        expect(reject(decided, 'a', all)).toEqual([]);
    });
});
