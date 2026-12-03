import { scenario as autogroupedOverlap } from './autogrouped-overlap/view';
import { scenario as autogrouped } from './autogrouped/view';
import { scenario as cleanPaper } from './clean-paper/view';
import { scenario as closedDraft } from './closed-draft/view';
import { scenario as effectOnly } from './effect-only/view';
import { scenario as expiredLink } from './expired-link/view';
import { scenario as freshDraft } from './fresh-draft/view';
import { scenario as lockedDraft } from './locked-draft/view';
import { scenario as lrFlip } from './lr-flip/view';
import { scenario as noMatch } from './no-match/view';
import { scenario as oneMapMultiAnalyses } from './one-map-multi-analyses/view';
import { scenario as overTheCap } from './over-the-cap/view';
import { scenario as unreadableFile } from './unreadable-file/view';
import { scenario as wrongExtension } from './wrong-extension/view';

/** Every scenario, by folder name. A scenario's maps/ folder holds the small static .nii.gz files the
 * specs send when they upload; the view beside it is what the (mocked) server shows. */
export const scenarios = {
    'autogrouped-overlap': autogroupedOverlap,
    autogrouped,
    'clean-paper': cleanPaper,
    'closed-draft': closedDraft,
    'effect-only': effectOnly,
    'expired-link': expiredLink,
    'fresh-draft': freshDraft,
    'locked-draft': lockedDraft,
    'lr-flip': lrFlip,
    'no-match': noMatch,
    'one-map-multi-analyses': oneMapMultiAnalyses,
    'over-the-cap': overTheCap,
    'unreadable-file': unreadableFile,
    'wrong-extension': wrongExtension,
} as const;

export type ScenarioName = keyof typeof scenarios;

/** Where a scenario's map file sits, for cy.readFile / selectFile. */
export const mapPath = (scenario: ScenarioName, file: string) => `cypress/fixtures/scenarios/${scenario}/maps/${file}`;
