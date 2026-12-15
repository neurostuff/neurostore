import { readFileSync } from 'node:fs';
import path from 'node:path';
import { coordinateBundle } from './coordinates';

/** The result role the e2e fixtures give each coordinate set: a set with none is named by its analysis, and the
 * Entities step would list it under the group the e2e tests open. */
const RESULT = { extraction_status: 'extracted', value: 'result', evidence: { status: 'not_found' } };

const withSetRoles = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(withSetRoles);
    if (value === null || typeof value !== 'object') return value;
    const out = Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withSetRoles(item)]));
    if (Array.isArray(out.coordinate_sets)) {
        out.coordinate_sets = out.coordinate_sets.map((set: object) => ({ ...set, role: RESULT }));
    }
    return out;
};

it('the end-to-end paper is the coordinate test paper, its sets given their role, its review not yet started', () => {
    const file = path.resolve(__dirname, '../../e2e/fixtures/P1.bundle.json');
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(withSetRoles(coordinateBundle({ review: null })));
});
