import { COLORMAP_TYPE, NiiVue, SLICE_TYPE } from '@niivue/niivue';
import { MutableRefObject, useEffect, useRef } from 'react';

const MESH_URL = 'https://data.niivue.com/fsaverage164k/fsaverage164k';
const STAT_LAYER = 1;

// Both are positive in sulci. Sulcal depth is smooth, for the inflated shape; folded shapes need the finer curvature, and
// phong highlights on their folds look metallic.
const SULCAL_DEPTH = { name: 'sulc', calMin: -1.5, calMax: 1.5, opacity: 0.3, specular: undefined };
const CURVATURE = {
    name: 'curv',
    calMin: -0.06,
    calMax: 0.18,
    opacity: 0.7,
    specular: 0,
};

export type SurfaceShape = 'pial' | 'halfinflated' | 'inflated';
export type SurfaceFiles = { left: string; right: string };

const SurfaceCanvas = ({
    niivueRef,
    files,
    shape,
    threshold,
    max,
    softThreshold,
    showNegatives,
}: {
    niivueRef: MutableRefObject<NiiVue | null>;
    files: SurfaceFiles;
    shape: SurfaceShape;
    threshold: number;
    max: number;
    softThreshold: boolean;
    showNegatives: boolean;
}) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const statDisplay = {
        calMin: threshold,
        calMax: max,
        colormapNegative: showNegatives ? 'winter' : '',
        colormapType: softThreshold
            ? COLORMAP_TYPE.ZERO_TO_MAX_TRANSLUCENT_BELOW_MIN
            : COLORMAP_TYPE.ZERO_TO_MAX_TRANSPARENT_BELOW_MIN,
    };
    const statDisplayRef = useRef(statDisplay);
    statDisplayRef.current = statDisplay;

    const updateStatLayers = () =>
        niivueRef.current?.meshes.forEach((_, i) =>
            niivueRef.current?.setMeshLayerProperty(i, STAT_LAYER, statDisplayRef.current)
        );

    useEffect(() => {
        if (!canvasRef.current) return;
        const niivue = new NiiVue({
            isDragDropEnabled: false, // a pasted or dropped scene would not match the selected map
            sliceType: SLICE_TYPE.RENDER,
            scaleMultiplier: 1.4,
            isColorbarVisible: true,
            isOrientCubeVisible: false,
            is3DCrosshairVisible: false,
        });
        niivue.attachToCanvas(canvasRef.current);
        niivueRef.current = niivue;
        return () => {
            niivue.destroy();
            niivueRef.current = null;
        };
    }, [niivueRef]);

    useEffect(() => {
        const shading = shape === 'inflated' ? SULCAL_DEPTH : CURVATURE;
        const hemispheres = [
            { name: 'lh', stat: files.left },
            { name: 'rh', stat: files.right },
        ];
        niivueRef.current
            ?.loadMeshes(
                hemispheres.map(({ name, stat }) => ({
                    url: `${MESH_URL}.${name}.${shape}.mz3`,
                    specular: shading.specular,
                    layers: [
                        {
                            url: `${MESH_URL}.${name}.${shading.name}.mz3`,
                            colormap: 'gray',
                            isColormapInverted: true,
                            calMin: shading.calMin,
                            calMax: shading.calMax,
                            colormapType: COLORMAP_TYPE.MIN_TO_MAX,
                            isTransparentBelowCalMin: false,
                            opacity: shading.opacity,
                            isColorbarVisible: false,
                        },
                        {
                            url: stat,
                            colormap: 'warm',
                            opacity: 1,
                            isColorbarVisible: name === 'lh',
                            ...statDisplayRef.current,
                        },
                    ],
                }))
            )
            // the controls may have changed while the meshes loaded
            .then(updateStatLayers);
    }, [files.left, files.right, shape]);

    useEffect(() => {
        updateStatLayers();
    }, [threshold, max, softThreshold, showNegatives]);

    return <canvas ref={canvasRef} tabIndex={0} style={{ display: 'block', width: '100%', height: '100%' }} />;
};

export default SurfaceCanvas;
