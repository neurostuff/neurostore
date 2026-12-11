import { Niivue, NVImage, SLICE_TYPE } from '@niivue/niivue';
import { LandingBrainMapFile } from 'pages/LandingPage/LandingPage.types';
import { useEffect, useRef } from 'react';

const TEMPLATE_URL = '/static/GenericMNI.nii.gz';
const Z_THRESHOLD = 1.96;
const SPIN_DEGREES_PER_SECOND = 10;

const LandingBrainCanvas = ({
    map,
    spin,
    onError,
}: {
    map: LandingBrainMapFile;
    spin: boolean;
    onError: () => void;
}) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const niivueRef = useRef<Niivue | null>(null);
    const templateLoadRef = useRef<Promise<void> | null>(null);
    const onErrorRef = useRef(onError);
    onErrorRef.current = onError;

    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;

        const canvas = document.createElement('canvas');
        canvas.style.width = '100%';
        canvas.style.height = '100%';
        container.appendChild(canvas);

        const niivue = new Niivue({
            show3Dcrosshair: false,
            isResizeCanvas: true,
            isHighResolutionCapable: true,
            backColor: [0, 0, 0, 1],
        });
        niivue.attachToCanvas(canvas);
        niivue.opts.isColorbar = false;
        niivue.setCrosshairWidth(0);
        niivue.setSliceMM(false);
        niivue.setInterpolation(false);
        niivueRef.current = niivue;
        templateLoadRef.current = niivue
            .addVolumeFromUrl({ url: TEMPLATE_URL, colormap: 'gray', opacity: 1, colorbarVisible: false })
            .then(async () => {
                niivue.setSliceType(SLICE_TYPE.RENDER);
                await niivue.setVolumeRenderIllumination(0.6);
            });

        return () => {
            niivueRef.current = null;
            templateLoadRef.current = null;
            (niivue as unknown as { resizeObserver?: ResizeObserver | null }).resizeObserver?.disconnect();
            canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
            canvas.remove();
        };
    }, []);

    useEffect(() => {
        let cancelled = false;

        const showMap = async () => {
            const niivue = niivueRef.current;
            if (!niivue || !templateLoadRef.current) return;
            await templateLoadRef.current;
            if (cancelled) return;

            const overlay = await NVImage.loadFromUrl({
                url: map.fileName,
                name: map.fileName,
                buffer: map.buffer,
                colormap: 'warm',
                colormapNegative: 'winter',
                colorbarVisible: false,
            });
            if (cancelled) return;

            const largestAbsoluteValue = Math.max(
                Math.abs(overlay.global_max ?? 0),
                Math.abs(overlay.global_min ?? 0),
                Z_THRESHOLD
            );
            overlay.cal_min = Z_THRESHOLD;
            overlay.cal_max = largestAbsoluteValue;

            while (niivue.volumes.length > 1) niivue.removeVolume(niivue.volumes[1]);
            niivue.addVolume(overlay);
            niivue.updateGLVolume();
        };

        showMap().catch(() => {
            if (!cancelled) onErrorRef.current();
        });

        return () => {
            cancelled = true;
        };
    }, [map.fileName, map.buffer]);

    useEffect(() => {
        if (!spin) return;
        let frameId = 0;
        let lastTimestamp: number | null = null;

        const spinFrame = (timestamp: number) => {
            const niivue = niivueRef.current;
            if (niivue && niivue.volumes.length > 1 && !document.hidden) {
                if (lastTimestamp !== null) {
                    const deltaSeconds = (timestamp - lastTimestamp) / 1000;
                    const azimuth = (niivue.scene.renderAzimuth + SPIN_DEGREES_PER_SECOND * deltaSeconds) % 360;
                    niivue.setRenderAzimuthElevation(azimuth, niivue.scene.renderElevation);
                }
                lastTimestamp = timestamp;
            } else {
                lastTimestamp = null;
            }
            frameId = window.requestAnimationFrame(spinFrame);
        };

        frameId = window.requestAnimationFrame(spinFrame);
        return () => window.cancelAnimationFrame(frameId);
    }, [spin]);

    return <div ref={containerRef} style={{ width: '100%', height: '100%' }} />;
};

export default LandingBrainCanvas;
