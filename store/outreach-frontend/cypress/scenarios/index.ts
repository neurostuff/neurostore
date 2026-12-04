import { scenario as basic } from './basic/view';
import { scenario as everyAlert } from './every-alert/view';
import { scenario as oneMapMultipleAnalyses } from './one-map-multiple-analyses/view';
import { scenario as oneMapMultipleAnalysesAutogrouped } from './one-map-multiple-analyses-autogrouped/view';

/** Scenarios to play with: the share page filled in the way a real draft would be, for trying the UI by hand
 * and for spotting what a change broke in a small case. Each is a hand-written view of what the (mocked)
 * server would send, so nothing here needs a backend. See README.md. */
export const playgroundScenarios = {
    basic,
    'every-alert': everyAlert,
    'one-map-multiple-analyses': oneMapMultipleAnalyses,
    'one-map-multiple-analyses-autogrouped': oneMapMultipleAnalysesAutogrouped,
} as const;

export type PlaygroundName = keyof typeof playgroundScenarios;
