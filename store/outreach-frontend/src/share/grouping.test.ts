import {
    board,
    confirm,
    filterAnalyses,
    isSuggestionOn,
    moveKeys,
    moves,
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
    key_by: Object.fromEntries(keys.map((key) => [key, 'suggestion'])),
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
        key_by: Object.fromEntries(keys.map((key) => [key, 'set'])),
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
    const placed = upload('1', ['b'], { key_by: { b: 'author' } });
    const returned = upload('2', []);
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
    const apart = effectOf('2', '1', ['b'], { key_by: { b: 'author' } });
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

test('moving a group moves every map in it that is on the analysis, whatever else it is on', () => {
    const lead = upload('1', ['a', 'b'], { fits: { a: fit('match'), b: fit('reversed_sign') } });
    const member = effectOf('2', '1', ['a']);
    const group = { lead, members: [member] };
    expect(moves(group, 'c', 'a')).toEqual([
        { id: '1', keys: ['b', 'c'] },
        { id: '2', keys: ['c'] },
    ]);
    // On b only the lead is there; the member stays where it is.
    expect(moves(group, 'c', 'b')).toEqual([{ id: '1', keys: ['a', 'c'] }]);
    expect(moves(group, 'c', null).map((change) => change.id)).toEqual(['1', '2']);
});

test('moving onto an analysis the map already holds de-duplicates the keys', () => {
    const lead = upload('1', ['a', 'b'], { key_by: { a: 'author', b: 'author' } });
    expect(moves({ lead, members: [] }, 'b', 'a')).toEqual([{ id: '1', keys: ['b'] }]);
});

test('moving onto an analysis that is a suggestion for the map confirms it as the author\'s own', () => {
    const lead = upload('1', ['a', 'b']);
    const member = effectOf('2', '1', ['a'], { key_by: { a: 'suggestion' } });
    expect(moves({ lead, members: [member] }, 'b', 'a')).toEqual([
        { id: '1', keys: ['b'], confirm: ['b'] },
        { id: '2', keys: ['b'] },
    ]);
});

test('moving onto an analysis the author already owns, or a new one, confirms nothing', () => {
    const owned = upload('1', ['a', 'b'], { key_by: { a: 'suggestion', b: 'author' } });
    expect(moves({ lead: owned, members: [] }, 'b', 'a')).toEqual([{ id: '1', keys: ['b'] }]);
    expect(moves({ lead: upload('2', ['a']), members: [] }, 'c', 'a')).toEqual([{ id: '2', keys: ['c'] }]);
    expect(moves({ lead: upload('3', ['a']), members: [] }, null, 'a')).toEqual([{ id: '3', keys: [] }]);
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

describe('taking a map off an analysis', () => {
    test('unlinking drops only that analysis and never touches the others', () => {
        const map = upload('1', ['a', 'b', 'c'], { fits: { a: fit('match') } });
        expect(unlinks({ lead: map, members: [] }, 'b')).toEqual([{ id: '1', keys: ['a', 'c'] }]);
        expect(unlinks({ lead: map, members: [] }, 'a')).toEqual([{ id: '1', keys: ['b', 'c'] }]);
        expect(unlinks({ lead: map, members: [] }, 'zzz')).toEqual([]);
    });

    test('the last analysis goes as an empty list, which records the choice', () => {
        expect(unlinks({ lead: upload('1', ['a']), members: [] }, 'a')).toEqual([{ id: '1', keys: [] }]);
    });
});

describe('suggestions and the answers to them', () => {
    const suggested = (id: string, keys: string[], by: 'author' | 'suggestion' | 'set' = 'suggestion') =>
        upload(id, keys, { key_by: Object.fromEntries(keys.map((key) => [key, by])) });

    test('a placement is a suggestion unless the author chose it; an unplaced map has none', () => {
        expect(isSuggestionOn(suggested('1', ['a']), 'a')).toBe(true);
        // The server still marks a member that followed its t/z map as "set"; it is a suggestion too.
        expect(isSuggestionOn(suggested('2', ['a'], 'set'), 'a')).toBe(true);
        expect(isSuggestionOn(suggested('3', ['a'], 'author'), 'a')).toBe(false);
        expect(isSuggestionOn(suggested('4', []), null)).toBe(false);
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

    test('confirming answers only the suggestions on that analysis, and leaves a user choice alone', () => {
        expect(confirm(group, 'a')).toEqual([
            { id: '1', confirm: ['a'] },
            { id: '2', confirm: ['a'] },
        ]);
        // Each analysis of a map is confirmed on its own.
        expect(confirm(group, 'b')).toEqual([{ id: '1', confirm: ['b'] }]);
    });

    test('rejecting drops only that analysis; the last one sends the map to Unassigned', () => {
        expect(reject(group, 'b')).toEqual([{ id: '1', keys: ['a'] }]);
        expect(reject(group, 'a')).toEqual([
            { id: '1', keys: ['b'] },
            { id: '2', keys: [] },
        ]);
        expect(reject({ lead: suggested('4', ['a']), members: [] }, 'a')).toEqual([{ id: '4', keys: [] }]);
    });

    test('with no suggestion on the analysis there is nothing to answer', () => {
        const decided = { lead: suggested('1', ['a'], 'author'), members: [] };
        expect(confirm(decided, 'a')).toEqual([]);
        expect(reject(decided, 'a')).toEqual([]);
    });
});
