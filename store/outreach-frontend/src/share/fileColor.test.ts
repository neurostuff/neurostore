import { fileColor, hueColor, hueOf } from './fileColor';

const view = (uploads: { id: string; analysis_keys: string[] }[]) => ({
    analyses: [{ key: 'a' }, { key: 'b' }, { key: 'c' }],
    uploads,
});

// WCAG 2.x contrast of a #rrggbb colour against white.
const contrastWithWhite = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
    const lin = (value: number) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    return 1.05 / (0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b) + 0.05);
};

test('a file on two or more known analyses has a colour, stable for the same id', () => {
    const v = view([{ id: 'u1', analysis_keys: ['a', 'b'] }]);
    expect(fileColor(v, 'u1')).toMatch(/^#[0-9a-f]{6}$/);
    expect(fileColor(v, 'u1')).toBe(fileColor(v, 'u1'));
});

test('the colour follows the id, not where the file sits or which analyses it is on', () => {
    const one = view([{ id: 'u1', analysis_keys: ['a', 'b'] }]);
    const other = view([
        { id: 'u0', analysis_keys: ['a'] },
        { id: 'u1', analysis_keys: ['b', 'c'] },
    ]);
    expect(fileColor(one, 'u1')).toBe(fileColor(other, 'u1'));
});

test('different ids get different colours', () => {
    const ids = ['u1', 'u2', 'u3', 'u4', 'u5'];
    const v = view(ids.map((id) => ({ id, analysis_keys: ['a', 'b'] })));
    expect(new Set(ids.map((id) => fileColor(v, id))).size).toBe(ids.length);
});

test('the hue is the id hash mod 360', () => {
    for (const id of ['u1', 'a-much-longer-upload-id', '']) {
        expect(hueOf(id)).toBeGreaterThanOrEqual(0);
        expect(hueOf(id)).toBeLessThan(360);
        expect(hueOf(id)).toBe(hueOf(id));
    }
});

test('no colour for a file on fewer than two known analyses, or one that is not there', () => {
    const v = view([
        { id: 'none', analysis_keys: [] },
        { id: 'one', analysis_keys: ['a'] },
        { id: 'unknown', analysis_keys: ['a', 'zzz'] },
    ]);
    expect(fileColor(v, 'none')).toBeNull();
    expect(fileColor(v, 'one')).toBeNull();
    expect(fileColor(v, 'unknown')).toBeNull();
    expect(fileColor(v, 'missing')).toBeNull();
});

test('every hue is readable against white as a non-text mark (3:1)', () => {
    for (let hue = 0; hue < 360; hue += 1) expect(contrastWithWhite(hueColor(hue))).toBeGreaterThanOrEqual(3);
});
