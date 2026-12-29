import { Download, HelpOutline, Image, OpenInNew } from '@mui/icons-material';
import { Box, Button, Checkbox, Icon, Link, MenuItem, Stack, TextField, Tooltip, Typography } from '@mui/material';
import { COLORMAP_TYPE, NiiVue, SHOW_RENDER, type NiiVueLocation } from '@niivue/niivue';
import { ChangeEvent, useCallback, useEffect, useRef, useState } from 'react';
import CrosshairControlsDialog from './CrosshairControlsDialog';
import SurfaceCanvas, { SurfaceFiles, SurfaceShape } from './SurfaceCanvas';
import ThresholdSlider from './ThresholdSlider';

type BrainCoordinates = {
    x: number;
    y: number;
    z: number;
    value: number | null;
};

// NiiVue places the crosshair at the center of GenericMNI. That center is about (0, -17.5, 5) mm for every map.
const defaultBrainCoordinates: BrainCoordinates = {
    x: 0,
    y: -17,
    z: 5,
    value: null,
};

const CoordinateReadout = ({ axis, millimeters }: { axis: string; millimeters: number }) => (
    <Typography
        component="span"
        variant="body2"
        sx={{ color: 'common.white', fontVariantNumeric: 'tabular-nums', letterSpacing: '0.02em' }}
    >
        <Box component="span" sx={{ color: 'grey.500', mr: 0.75, fontSize: '0.7rem', letterSpacing: '0.08em' }}>
            {axis}
        </Box>
        {Math.round(millimeters)}
    </Typography>
);

// Sagittal (X): left/right. Coronal (Y): down/up.
const crosshairStepByKey: Record<string, [number, number, number]> = {
    ArrowLeft: [-1, 0, 0],
    ArrowRight: [1, 0, 0],
    ArrowDown: [0, -1, 0],
    ArrowUp: [0, 1, 0],
};

// Axial (Z): shift+down/up.
const axialStepByKey: Record<string, [number, number, number]> = {
    ArrowDown: [0, 0, -1],
    ArrowUp: [0, 0, 1],
};

const OUTLINE_WIDTH = 1.5;

const surfaceOptions: { value: SurfaceShape; label: string }[] = [
    { value: 'pial', label: 'Surface: pial' },
    { value: 'halfinflated', label: 'Surface: partly inflated' },
    { value: 'inflated', label: 'Surface: inflated' },
];

const INTERACTIVE_TARGET_SELECTOR =
    'input, textarea, select, [contenteditable="true"], [role="slider"], [role="listbox"], [role="menu"], [role="combobox"], [role="dialog"], [role="tab"], [role="tablist"], .handsontable, .ht-root-wrapper';

const NiiVueVisualizer = ({
    file,
    filename,
    surfaceFiles,
    neurovaultCollectionLink: neurovaultCollectionLink,
}: {
    file: string;
    filename: string;
    surfaceFiles?: SurfaceFiles;
    neurovaultCollectionLink?: string;
}) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const niivueRef = useRef<NiiVue | null>(null);
    const surfaceNiivueRef = useRef<NiiVue | null>(null);
    const [selectedView, setSelectedView] = useState<'volume' | SurfaceShape>('volume');
    const view = surfaceFiles ? selectedView : 'volume';
    const underlayLoadRef = useRef<Promise<void> | null>(null);
    const [softThreshold, setSoftThreshold] = useState(true);
    const [showNegatives, setShowNegatives] = useState(false);
    const [disableNegatives, setDisableNegatives] = useState(false);
    const [showCrosshairs, setShowCrosshairs] = useState(true);
    const [brainCoordinates, setBrainCoordinates] = useState<BrainCoordinates>(defaultBrainCoordinates);
    const [isCrosshairControlsOpen, setIsCrosshairControlsOpen] = useState(false);

    const [threshold, setThreshold] = useState<{
        min: number;
        max: number;
        value: number;
    }>({
        min: 0,
        max: 6,
        value: 3,
    });

    const handleChangeLocation = (location: NiiVueLocation) => {
        const fileValues = location.values[1];
        const millimeters = fileValues?.mm;
        if (!millimeters || millimeters.length < 3) return;
        const [x, y, z] = millimeters;
        const value = fileValues.value;

        setBrainCoordinates({
            x: Number.isFinite(x) ? x : 0,
            y: Number.isFinite(y) ? y : 0,
            z: Number.isFinite(z) ? z : 0,
            value: Number.isFinite(value) ? value : null,
        });
    };

    const updateSoftThresholdInNiivue = (softThresholdEnabled: boolean) => {
        if (!niivueRef.current) return;
        if (!niivueRef.current.volumes[1]) return;

        niivueRef.current.volumeOutlineWidth = softThresholdEnabled ? OUTLINE_WIDTH : 0;
        niivueRef.current.setVolume(1, {
            colormapType: softThresholdEnabled
                ? COLORMAP_TYPE.ZERO_TO_MAX_TRANSLUCENT_BELOW_MIN
                : COLORMAP_TYPE.MIN_TO_MAX,
        });
    };

    const handleToggleSoftThreshold = (event: ChangeEvent<HTMLInputElement>, checked: boolean) => {
        setSoftThreshold(checked);
        updateSoftThresholdInNiivue(checked);
    };

    const updateCrosshairsInNiivue = (showCrosshairsEnabled: boolean) => {
        if (!niivueRef.current) return;
        niivueRef.current.crosshairWidth = showCrosshairsEnabled ? 1 : 0;
    };

    const handleToggleShowCrosshairs = (event: ChangeEvent<HTMLInputElement>, checked: boolean) => {
        setShowCrosshairs(checked);
        updateCrosshairsInNiivue(checked);
    };

    const updateNegativesInNiivue = (showNegativesEnabled: boolean) => {
        if (!niivueRef.current) return;
        if (!niivueRef.current.volumes[1]) return;

        niivueRef.current.setVolume(1, { colormapNegative: showNegativesEnabled ? 'winter' : '' });
    };

    const handleToggleNegatives = (event: ChangeEvent<HTMLInputElement>, checked: boolean) => {
        setShowNegatives(checked);
        updateNegativesInNiivue(checked);
    };

    useEffect(() => {
        let cancelled = false;

        const updateNiivue = async () => {
            if (!canvasRef.current) return;

            // this should only run once initially to load the niivue instance as well as a base image
            if (niivueRef.current === null) {
                niivueRef.current = new NiiVue({
                    isDragDropEnabled: false, // a pasted or dropped scene would not match the selected map
                    is3DCrosshairVisible: true,
                    isOrientCubeVisible: false,
                    isColorbarVisible: true,
                    showRender: SHOW_RENDER.ALWAYS,
                    sliceAlignment: 'image',
                    volumeIsNearestInterpolation: true,
                    volumeOutlineWidth: OUTLINE_WIDTH,
                });
                niivueRef.current.attachToCanvas(canvasRef.current);
                niivueRef.current.addEventListener('locationChange', (event) => handleChangeLocation(event.detail));
                underlayLoadRef.current = niivueRef.current
                    .addVolume({
                        // we can assume that maps will only be in MNI space
                        url: 'https://neurovault.org/static/images/GenericMNI.nii.gz',
                        colormap: 'gray',
                        opacity: 1,
                        isColorbarVisible: false,
                    })
                    .then(() => undefined);
            }

            await underlayLoadRef.current;
            if (cancelled) return;

            const niivue = niivueRef.current;
            if (!niivue) return;

            const preparedOverlay = await niivue.prepareVolume({
                url: file,
                colormap: 'warm',
                calMin: 0, // default
                calMax: 6, // default
                opacity: 1,
            });

            if (cancelled) return;

            // The crosshair is a fraction of the scene, and an overlay can resize the scene: keep its mm position
            const crosshairMM = niivue.getCrosshairPos();
            const overlay = await niivue.addVolume(preparedOverlay);
            if (cancelled || !overlay) return;
            niivue.setCrosshairPos(crosshairMM);

            const globalMax = overlay.globalMax || 2.58;
            const globalMin = overlay.globalMin || 0;
            const largestAbsoluteValue = Math.max(Math.abs(globalMin), globalMax);

            updateCrosshairsInNiivue(showCrosshairs); // update crosshair settings in case they have been updated in other maps
            updateSoftThresholdInNiivue(softThreshold); // update threshold settings in case they have been updated in other maps
            // update negative settings in case they have been updated in other maps. If no negatives, disable
            if (globalMin < 0) {
                setShowNegatives(false);
                setDisableNegatives(false);
                updateNegativesInNiivue(false);
            } else {
                setShowNegatives(false);
                setDisableNegatives(true);
                updateNegativesInNiivue(false);
            }

            let startingValue;
            let maxOrThreshold;
            if (filename.startsWith('z_')) {
                startingValue = 2.58;
                maxOrThreshold = largestAbsoluteValue < 2.58 ? 2.58 : largestAbsoluteValue;
            } else {
                startingValue = 0;
                maxOrThreshold = largestAbsoluteValue;
            }

            setThreshold({
                min: 0,
                max: Math.round(maxOrThreshold * 100) / 100,
                value: Math.round(startingValue * 100) / 100,
            });

            niivue.setVolume(1, { calMin: startingValue, calMax: maxOrThreshold });
            niivue.createOnLocationChange();
        };

        updateNiivue();

        return () => {
            cancelled = true;
            const niivue = niivueRef.current;
            if (!niivue?.volumes[1]) return;
            const crosshairMM = niivue.getCrosshairPos();
            niivue.removeVolume(1);
            niivue.setCrosshairPos(crosshairMM);
        };
    }, [file, filename]);

    useEffect(
        () => () => {
            niivueRef.current?.destroy();
            niivueRef.current = null;
        },
        []
    );

    useEffect(() => {
        if (view !== 'volume') return;
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.altKey || event.ctrlKey || event.metaKey) return;
            const target = event.target;
            if (target instanceof HTMLElement && target.closest(INTERACTIVE_TARGET_SELECTOR)) return;

            const step = event.shiftKey ? axialStepByKey[event.code] : crosshairStepByKey[event.code];
            const niivue = niivueRef.current;
            if (!step || !niivue?.volumes[0]) return;

            event.preventDefault();
            event.stopPropagation();
            niivue.moveCrosshairInVox(step[0], step[1], step[2]);
        };

        window.addEventListener('keydown', handleKeyDown, true);
        return () => window.removeEventListener('keydown', handleKeyDown, true);
    }, [view]);

    const handleDownloadImage = () => {
        const niivue = view === 'volume' ? niivueRef.current : surfaceNiivueRef.current;
        niivue?.saveBitmap(filename + '.png');
    };

    const updateThresholdNiivue = (update: { thresholdValue: number; thresholdMax: number; thresholdMin: number }) => {
        if (!niivueRef.current) return;
        if (!niivueRef.current.volumes[1]) return;

        // the negative range mirrors calMin and calMax
        niivueRef.current.setVolume(1, { calMin: update.thresholdValue, calMax: update.thresholdMax });
    };

    const handleUpdateThreshold = useCallback(
        (update: { thresholdValue: number; thresholdMax: number; thresholdMin: number }) => {
            setThreshold({
                min: update.thresholdMin,
                max: update.thresholdMax,
                value: update.thresholdValue,
            });

            updateThresholdNiivue(update);
        },
        []
    );

    return (
        <Box>
            <Box sx={{ marginBottom: '10px', display: 'flex', justifyContent: 'space-between' }}>
                <Box width="250px">
                    <ThresholdSlider
                        thresholdMin={threshold.min}
                        thresholdMax={threshold.max}
                        threshold={threshold.value}
                        onDebouncedThresholdChange={handleUpdateThreshold}
                    />
                </Box>
                <TextField
                    select
                    size="small"
                    label="View"
                    value={view}
                    onChange={(event) => setSelectedView(event.target.value as typeof selectedView)}
                    helperText={surfaceFiles ? undefined : 'No surface files for this map'}
                    sx={{ width: '210px' }}
                >
                    <MenuItem value="volume">Volume</MenuItem>
                    {surfaceOptions.map(({ value, label }) => (
                        <MenuItem key={value} value={value} disabled={!surfaceFiles}>
                            {label}
                        </MenuItem>
                    ))}
                </TextField>
                <Box width="140px" display="flex" flexDirection="column">
                    <Box display="flex" justifyContent="space-between" alignItems="center">
                        <Typography variant="caption" gutterBottom={false}>
                            Soft Threshold
                        </Typography>
                        <Tooltip
                            title={
                                <Typography variant="caption">
                                    Checking this option will also highlight areas of activation below the current
                                    selected threshold
                                </Typography>
                            }
                            placement="top"
                        >
                            <Icon fontSize="small">
                                <HelpOutline fontSize="small" sx={{ color: 'muted.main' }} />
                            </Icon>
                        </Tooltip>
                        <Checkbox sx={{ padding: 0 }} checked={softThreshold} onChange={handleToggleSoftThreshold} />
                    </Box>
                    <Box display="flex" justifyContent="space-between" alignItems="center">
                        <Typography variant="caption" gutterBottom={false}>
                            Show Crosshairs
                        </Typography>
                        <Checkbox
                            sx={{ padding: 0 }}
                            disabled={view !== 'volume'}
                            value={showCrosshairs}
                            checked={showCrosshairs}
                            onChange={handleToggleShowCrosshairs}
                        />
                    </Box>
                    <Box display="flex" justifyContent="space-between" alignItems="center">
                        <Typography
                            variant="caption"
                            color={disableNegatives ? 'muted.main' : 'inherit'}
                            gutterBottom={false}
                        >
                            {disableNegatives ? 'No Negatives' : 'Show Negatives'}
                            {/* Show Negatives */}
                        </Typography>
                        <Checkbox
                            sx={{ padding: 0 }}
                            disabled={disableNegatives}
                            checked={showNegatives}
                            onChange={handleToggleNegatives}
                        />
                    </Box>
                </Box>
            </Box>
            <Box
                data-testid="brain-coordinates"
                sx={{
                    display: view === 'volume' ? 'flex' : 'none',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 2,
                    boxSizing: 'border-box',
                    width: '100%',
                    px: 1.5,
                    py: 0.75,
                    backgroundColor: '#333',
                    borderTopLeftRadius: '4px',
                    borderTopRightRadius: '4px',
                }}
            >
                <Stack direction="row" spacing={2} alignItems="baseline">
                    <CoordinateReadout axis="X" millimeters={brainCoordinates.x} />
                    <CoordinateReadout axis="Y" millimeters={brainCoordinates.y} />
                    <CoordinateReadout axis="Z" millimeters={brainCoordinates.z} />
                    <Typography
                        component="span"
                        variant="body2"
                        sx={{
                            color: brainCoordinates.value == null ? 'grey.500' : 'common.white',
                            fontVariantNumeric: 'tabular-nums',
                        }}
                    >
                        {brainCoordinates.value == null ? '—' : brainCoordinates.value.toFixed(3)}
                    </Typography>
                </Stack>
                <Link
                    component="button"
                    type="button"
                    underline="always"
                    onClick={() => setIsCrosshairControlsOpen(true)}
                    sx={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 0.5,
                        color: 'common.white',
                        typography: 'body2',
                    }}
                >
                    <HelpOutline sx={{ fontSize: '1.1rem' }} />
                    Controls
                </Link>
            </Box>
            <CrosshairControlsDialog
                isOpen={isCrosshairControlsOpen}
                onCloseDialog={() => setIsCrosshairControlsOpen(false)}
            />
            {view !== 'volume' && surfaceFiles && (
                <Box sx={{ height: '400px', backgroundColor: 'black' }}>
                    <SurfaceCanvas
                        niivueRef={surfaceNiivueRef}
                        files={surfaceFiles}
                        shape={view}
                        threshold={threshold.value}
                        max={threshold.max}
                        softThreshold={softThreshold}
                        showNegatives={showNegatives}
                    />
                </Box>
            )}
            <Box sx={{ display: view === 'volume' ? 'block' : 'none', height: '300px', backgroundColor: 'black' }}>
                <canvas ref={canvasRef} tabIndex={0} style={{ display: 'block', width: '100%', height: '100%' }} />
            </Box>
            <Box display="flex" alignItems="center" justifyContent="space-between">
                <Box>
                    <Button
                        size="small"
                        variant="contained"
                        endIcon={<Download />}
                        href={file}
                        sx={{ marginTop: '0.5rem', marginRight: '0.5rem' }}
                    >
                        Download NIfTI
                    </Button>
                    <Button
                        size="small"
                        variant="contained"
                        onClick={handleDownloadImage}
                        endIcon={<Image />}
                        sx={{ marginTop: '0.5rem' }}
                    >
                        Download image
                    </Button>
                </Box>
                {neurovaultCollectionLink && (
                    <Button
                        component={Link}
                        sx={{ marginTop: '0.5rem' }}
                        href={
                            neurovaultCollectionLink.includes('/api')
                                ? neurovaultCollectionLink.replace(/\/api/, '')
                                : neurovaultCollectionLink
                        }
                        rel="noreferrer"
                        size="small"
                        target="_blank"
                        disableElevation
                    >
                        Open in neurovault
                        <OpenInNew sx={{ marginLeft: '4px' }} fontSize="small" />
                    </Button>
                )}
            </Box>
        </Box>
    );
};

export default NiiVueVisualizer;
