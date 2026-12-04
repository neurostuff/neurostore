import type { ShareAnalysis } from '../../../src/share/types';
import { A1, A2, A3, draft, fit, upload, type Scenario } from '../../fixtures/scenarios/build';

const A4: ShareAnalysis = { key: 'a4', name: 'Reward > Loss', description: null, points: 11 };
const A5: ShareAnalysis = { key: 'a5', name: 'Memory > Rest', description: null, points: 8 };
const A6: ShareAnalysis = { key: 'a6', name: 'Empty one', description: null, points: 5 };
const A7: ShareAnalysis = { key: 'a7', name: 'Empty two', description: null, points: 6 };
const A8: ShareAnalysis = { key: 'a8', name: 'Effect map only', description: null, points: 7 };

/** Every alert the page can raise, each on a map of its own. The alert names are in `ALERTS_SHOWN`, which
 * `cypress/e2e/scenarios.cy.ts` checks, so a new alert missing here, or a renamed one, shows up in CI.
 *
 * On a map: Peaks match, Negative peaks match, Left/right swapped, Peaks not found, Can't check, Thresholded,
 * Map assigned to N analyses, Opposite to its t/z map, Needs a t/z map.
 * An unreadable file is not a chip: it is an error row above the board with a Remove button.
 * In the submit step: maps not in an analysis, analyses with no map, maps with warnings.
 * Besides: the author's note that an analysis is missing.
 *
 * Not here, because they are states of the whole page, not alerts on a map: the preview, closed and
 * thank-you banners, a failed call (see the other scenarios), the "more maps than expected" warning (needs
 * more than three files per analysis: see over-the-cap), and the singular "No map for X yet." (this
 * scenario has two empty analyses, so it shows the plural form). */
export const ALERTS_SHOWN = [
    'Peaks match',
    'Negative peaks match',
    'Left/right swapped',
    'Peaks not found',
    "Can't check",
    'Thresholded',
    'Map assigned to 2 analyses',
    'Opposite to its t/z map',
    'Needs a t/z map',
] as const;

/** What the author reads for the unreadable file. */
export const PROBLEM_SHOWN = 'This is not a NIfTI image we can read.';

export const scenario: Scenario = {
    view: draft({
        analyses: [A1, A2, A3, A4, A5, A6, A7, A8],
        uploads: [
            upload('match', 'match_z.nii.gz', { on: [A1.key], fits: { a1: fit('match') } }),
            upload('negative', 'negative_t.nii.gz', {
                map_type: 't',
                on: [A2.key],
                fits: { a2: fit('reversed_sign', 0.8) },
            }),
            upload('swapped', 'swapped_z.nii.gz', { on: [A3.key], fits: { a3: fit('lr_flip', 0.7) } }),
            upload('missing', 'peaks_not_found_z.nii.gz', { on: [A4.key], fits: { a4: fit('no_match', 0.1) } }),
            upload('unchecked', 'cannot_check_z.nii.gz', {
                on: [A5.key],
                fits: { a5: fit('cannot_assess', null, 'The map has no values we can compare.') },
            }),
            upload('thresholded', 'thresholded_t.nii.gz', {
                map_type: 't',
                on: [A1.key],
                thresholded: true,
                fits: { a1: fit('match') },
            }),
            upload('both', 'two_analyses_z.nii.gz', {
                on: [A2.key, A3.key],
                fits: { a2: fit('match'), a3: fit('match') },
            }),
            upload('opposite', 'opposite_cope.nii.gz', {
                map_type: 'effect',
                partner_id: 'negative',
                partner_by: 'name+correlation',
                reversed: true,
                on: [A2.key],
            }),
            upload('orphan', 'no_statistic_cope.nii.gz', { map_type: 'effect', on: [A8.key] }),
            upload('broken', 'broken.nii.gz', {
                check_status: 'problem',
                problem: PROBLEM_SHOWN,
                map_type: null,
            }),
            upload('unassigned', 'unassigned_z.nii.gz'),
        ],
        issues: [{ kind: 'analysis', analysis_key: null, reason: 'missing_analysis', note: null }],
    }),
};
