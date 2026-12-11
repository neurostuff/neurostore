import { render } from '@testing-library/react';
import { vi } from 'vitest';
import LandingBrainCanvas from './LandingBrainCanvas';

const { niivueInstances } = vi.hoisted(() => ({
    niivueInstances: [] as Array<{ canvas: HTMLCanvasElement | null; resizeObserver: { disconnect: () => void } }>,
}));

vi.mock('@niivue/niivue', () => {
    class Niivue {
        volumes: unknown[] = [];
        opts: Record<string, unknown> = {};
        scene = { renderAzimuth: 0, renderElevation: 0 };
        canvas: HTMLCanvasElement | null = null;
        resizeObserver = { disconnect: vi.fn() };
        setCrosshairWidth = vi.fn();
        setSliceMM = vi.fn();
        setInterpolation = vi.fn();
        setSliceType = vi.fn();
        setVolumeRenderIllumination = vi.fn();
        setRenderAzimuthElevation = vi.fn();
        addVolume = vi.fn();
        removeVolume = vi.fn();
        updateGLVolume = vi.fn();

        constructor() {
            niivueInstances.push(this);
        }

        attachToCanvas(canvas: HTMLCanvasElement) {
            this.canvas = canvas;
            canvas.getContext('webgl2');
            return Promise.resolve(this);
        }

        addVolumeFromUrl() {
            return new Promise(() => {});
        }
    }
    return { Niivue, NVImage: { loadFromUrl: vi.fn() }, SLICE_TYPE: { RENDER: 4 } };
});

const map = { fileName: 'map.nii.gz', buffer: new ArrayBuffer(8) };

describe('LandingBrainCanvas', () => {
    let loseContext: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        niivueInstances.length = 0;
        loseContext = vi.fn();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((contextId: string) =>
            contextId === 'webgl2'
                ? ({
                      getExtension: (name: string) => (name === 'WEBGL_lose_context' ? { loseContext } : null),
                  } as unknown as WebGL2RenderingContext)
                : null) as never);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('releases the WebGL context, resize handling and spin loop when it unmounts', () => {
        const cancelAnimationFrame = vi.spyOn(window, 'cancelAnimationFrame');
        const { unmount } = render(<LandingBrainCanvas map={map} spin onError={vi.fn()} />);
        const [niivue] = niivueInstances;

        unmount();

        expect(loseContext).toHaveBeenCalled();
        expect(niivue.resizeObserver.disconnect).toHaveBeenCalled();
        expect(cancelAnimationFrame).toHaveBeenCalled();
        expect(niivue.canvas?.isConnected).toBe(false);
    });

    it('draws on a fresh canvas each time it mounts', () => {
        const first = render(<LandingBrainCanvas map={map} spin onError={vi.fn()} />);
        first.unmount();
        render(<LandingBrainCanvas map={map} spin onError={vi.fn()} />);

        expect(niivueInstances).toHaveLength(2);
        expect(niivueInstances[1].canvas).not.toBe(niivueInstances[0].canvas);
        expect(niivueInstances[1].canvas?.isConnected).toBe(true);
    });

    it('does not start the spin loop when spinning is off', () => {
        const requestAnimationFrame = vi.spyOn(window, 'requestAnimationFrame');

        render(<LandingBrainCanvas map={map} spin={false} onError={vi.fn()} />);

        expect(requestAnimationFrame).not.toHaveBeenCalled();
    });
});
