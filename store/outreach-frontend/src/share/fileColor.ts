/** Fixed saturation and lightness, so only the hue tells files apart. A mid-tone that keeps at
 * least 3:1 against white (WCAG non-text contrast) on every one of the 360 hues; the worst is
 * yellow, around hue 60. Unit-tested over all hues. */
const SATURATION = 0.5;
const LIGHTNESS = 0.4;

/** A stable hue (0 to 359) from an upload's id: FNV-1a, then mod 360. */
export function hueOf(id: string): number {
    let hash = 0x811c9dc5;
    for (let at = 0; at < id.length; at += 1) {
        hash ^= id.charCodeAt(at);
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash % 360;
}

/** ``#rrggbb`` for a hue at the fixed saturation and lightness. */
export function hueColor(hue: number): string {
    const chroma = SATURATION * Math.min(LIGHTNESS, 1 - LIGHTNESS);
    const channel = (offset: number) => {
        const k = (offset + hue / 30) % 12;
        const value = LIGHTNESS - chroma * Math.max(-1, Math.min(k - 3, 9 - k, 1));
        return Math.round(value * 255)
            .toString(16)
            .padStart(2, '0');
    };
    return `#${channel(0)}${channel(8)}${channel(4)}`;
}

/** The colour of a file that sits on two or more of the paper's analyses, shown as a band on each
 * of its rows and a dot on its chip; null for a file on fewer (colour means "this one file
 * appears more than once"). It comes from the upload's id alone, so a move never changes it. */
export function fileColor(
    view: { analyses: { key: string }[]; uploads: { id: string; analysis_keys: string[] }[] },
    uploadId: string,
): string | null {
    const known = new Set(view.analyses.map((analysis) => analysis.key));
    const upload = view.uploads.find((other) => other.id === uploadId);
    if (!upload || upload.analysis_keys.filter((key) => known.has(key)).length < 2) return null;
    return hueColor(hueOf(upload.id));
}
