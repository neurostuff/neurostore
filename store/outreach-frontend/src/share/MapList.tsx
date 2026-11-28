import { alpha, type Theme } from '@mui/material/styles';
import {
    Alert,
    Box,
    Chip,
    CircularProgress,
    IconButton,
    MenuItem,
    Paper,
    Select,
    Stack,
    Tooltip,
    Typography,
} from '@mui/material';
import FolderIcon from '@mui/icons-material/Folder';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import LinkIcon from '@mui/icons-material/Link';
import KeyboardDoubleArrowRightIcon from '@mui/icons-material/KeyboardDoubleArrowRight';
import SwapVertIcon from '@mui/icons-material/SwapVert';
import LinkOffIcon from '@mui/icons-material/LinkOff';
import { useState, type MouseEvent } from 'react';
import { confirm, isSuggestion, type Group } from './grouping';
import { alerts as buildAlerts, type Alert as AlertItem, type Alerts } from './alerts';
import { formatBytes, parentFolder, shownPath, TYPE_LABELS } from './review';
import { MAP_TYPES, type MapType, type ShareUpload, type ShareView } from './types';

/** The colour of a map's kind, so the same kinds look alike everywhere: statistic maps (t, z, F)
 * are primary, the effect and variance maps that attach to them secondary, anything else grey. */
function kindColor(theme: Theme, type: MapType | null) {
    if (type === 't' || type === 'z' || type === 'f') return theme.palette.primary.main;
    if (type === 'effect' || type === 'variance') return theme.palette.secondary.main;
    return theme.palette.grey[600];
}

/** What every row of one list has in common. */
interface Shared {
    from: string | null;
    view: ShareView;
    folder: string;
    disabled: boolean;
    loadingId: string | null;
    alerts: Alerts;
    /** Open the move menu for these maps: one map, or a whole group. */
    onMenu: (event: MouseEvent<HTMLElement>, group: Group, from: string | null, single: boolean) => void;
    onKind: (id: string, type: MapType) => void;
    /** Take these maps off the analysis they are on. */
    onUnassign: (group: Group, from: string) => void;
    /** The author's answers to the suggestions among these maps. */
    onConfirm: (group: Group) => void;
    onReject: (group: Group) => void;
}

function MapRow({
    upload,
    lone,
    shared,
}: {
    upload: ShareUpload;
    /** The only map in its grouping here, so its Confirm and Reject sit on its own row. */
    lone: boolean;
    shared: Shared;
}) {
    const {
        from,
        folder,
        disabled,
        loadingId,
        alerts,
        view,
        onMenu,
        onKind,
        onUnassign,
        onConfirm,
        onReject,
    } = shared;
    // Every map moves on its own from its row; the grouping header moves them together.
    const single: Group = { lead: upload, members: [] };
    // Only a map on an analysis has a last button: it comes off that analysis.
    const canUnassign = from !== null;
    const path = shownPath(upload, folder);
    const inside = parentFolder(upload);
    // Fit alerts are about one analysis, so only the one this row sits on shows.
    const about = (alerts.map[upload.id] ?? []).filter(
        (alert) => alert.analysisKey === undefined || alert.analysisKey === from,
    );
    // One alert is open at a time. Every one starts closed, but an unreadable file stays open.
    const [picked, setPicked] = useState<string | null | undefined>(undefined);
    const shown: AlertItem | undefined =
        picked === undefined ? about.find((alert) => alert.color === 'error') : about.find((alert) => alert.id === picked);
    const elsewhere = from === null
        ? ''
        : upload.analysis_keys
              .filter((key) => key !== from)
              .map((key) => `“${view.analyses.find((analysis) => analysis.key === key)?.name ?? key}”`)
              .join(', ');
    const answerable = lone && from !== null && isSuggestion(upload);
    const dashed = from !== null && isSuggestion(upload);
    return (
        <Paper
            variant="outlined"
            elevation={0}
            sx={{
                width: '100%',
                bgcolor: 'grey.100',
                p: 1.5,
                borderWidth: '1px',
                // Dashed while the system's placement stands, solid once it is the author's. The
                // dashed one is a darker grey so it reads against the pale background.
                ...(dashed ? { borderStyle: 'dashed', borderColor: 'grey.500' } : { borderStyle: 'solid' }),
            }}
        >
            <Stack>
                <Stack direction="row" alignItems="center">
                    <Select
                        size="small"
                        value={upload.map_type ?? 'other'}
                        disabled={disabled}
                        onChange={(event) => onKind(upload.id, event.target.value as MapType)}
                        SelectDisplayProps={{ 'aria-label': `Kind of map for ${path}` }}
                        sx={{
                            flexShrink: 0,
                            // Coloured like a chip by kind: the select stays so a wrong kind can be fixed.
                            bgcolor: (theme) => alpha(kindColor(theme, upload.map_type), 0.12),
                            color: (theme) => kindColor(theme, upload.map_type),
                            fontSize: 13,
                            fontWeight: 600,
                            '& .MuiSelect-select': { py: 0.5, pl: 1 },
                            '& .MuiSelect-icon': { color: 'inherit' },
                            '& .MuiOutlinedInput-notchedOutline': {
                                borderColor: (theme) => alpha(kindColor(theme, upload.map_type), 0.5),
                            },
                        }}
                    >
                        {MAP_TYPES.map((type) => (
                            <MenuItem key={type} value={type}>
                                {TYPE_LABELS[type]}
                            </MenuItem>
                        ))}
                    </Select>
                    <Box sx={{ minWidth: 0, flexGrow: 1, mx: 1 }}>
                        <Typography
                            variant="subtitle2"
                            title={upload.path ?? upload.filename}
                            sx={{
                                overflowWrap: 'anywhere',
                                fontSize: "0.75rem",
                                display: '-webkit-box',
                                WebkitBoxOrient: 'vertical',
                                WebkitLineClamp: 2,
                                overflow: 'hidden',
                                lineHeight: "normal"
                            }}
                        >
                            {upload.filename}
                        </Typography>
                        <Stack direction="row" alignItems="center" spacing={0.5}>
                            <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.2 }}>
                                {formatBytes(upload.size_bytes)}
                            </Typography>
                            {elsewhere && (
                                // The same map shows on both its analyses; this says where the other is.
                                <Tooltip title={`Also on ${elsewhere}`}>
                                    <LinkIcon sx={{ fontSize: 14, color: 'text.secondary' }} />
                                </Tooltip>
                            )}
                        </Stack>
                    </Box>
                    {loadingId === upload.id ? (
                        <Box sx={{ width: 34, height: 34, flexShrink: 0, display: 'grid', placeItems: 'center' }}>
                            <CircularProgress size={18} aria-label="Moving" />
                        </Box>
                    ) : (
                        // The span lets the tooltip show on a disabled button too.
                        <Tooltip title={from === null ? 'Assign this map' : 'Move this map'}>
                            <span style={{ flexShrink: 0 }}>
                                <IconButton
                                    aria-label={`Options for ${path}`}
                                    aria-haspopup="menu"
                                    disabled={disabled}
                                    onClick={(event) => onMenu(event, single, from, true)}
                                    sx={{ width: 34, height: 34 }}
                                >
                                    {from === null ? <ArrowForwardIcon fontSize="small" /> : <SwapVertIcon fontSize="small" />}
                                </IconButton>
                            </span>
                        </Tooltip>
                    )}
                    {canUnassign && (
                        <Tooltip title="Unassign from analysis">
                            <span style={{ flexShrink: 0 }}>
                                <IconButton
                                    aria-label={`Unassign ${path}`}
                                    disabled={disabled || loadingId === upload.id}
                                    onClick={() => onUnassign(single, from)}
                                    sx={{ width: 34, height: 34 }}
                                >
                                    <LinkOffIcon fontSize="small" />
                                </IconButton>
                            </span>
                        </Tooltip>
                    )}
                </Stack>
                {inside && (
                    <Stack direction="row" spacing={0.75} alignItems="center" title={upload.path ?? undefined}>
                        <FolderIcon sx={{ color: 'text.secondary', fontSize: '16px' }} />
                        <Typography variant="caption" color="text.secondary" noWrap>
                            {inside}
                        </Typography>
                    </Stack>
                )}
                {about.length > 0 && (
                    <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
                        {about.map((alert) => (
                            // describeChild keeps the chip named by its label, not the tooltip.
                            <Tooltip key={alert.id} title="Click for more information" describeChild>
                                <Chip
                                    size="small"
                                    color={alert.color}
                                    label={alert.label}
                                    variant={shown?.id === alert.id ? 'filled' : 'outlined'}
                                    aria-expanded={shown?.id === alert.id}
                                    onClick={() => setPicked(shown?.id === alert.id ? null : alert.id)}
                                />
                            </Tooltip>
                        ))}
                    </Stack>
                )}
                {shown && (
                    <Alert
                        severity={shown.color}
                        sx={{
                            py: 0,
                            px: 1,
                            mt: 1,
                            fontSize: '0.75rem',
                            '& .MuiAlert-icon': { fontSize: 16, py: 0.75, mr: 1 },
                            '& .MuiAlert-message': { py: 0.75 },
                        }}
                    >
                        {shown.description}
                    </Alert>
                )}
                {answerable && (
                    <Answer
                        disabled={disabled}
                        what={path}
                        onConfirm={() => onConfirm(single)}
                        onReject={() => onReject(single)}
                    />
                )}
            </Stack>
        </Paper>
    );
}

/** The author's answer to a suggestion: a tick to approve it and a cross to reject it. ``what``
 * names the maps for screen readers ("grouping" or a file). */
function Answer({
    what,
    disabled,
    onConfirm,
    onReject,
}: {
    what: string;
    disabled: boolean;
    onConfirm: () => void;
    onReject: () => void;
}) {
    return (
        <Stack direction="row" alignItems="center" spacing={0.25} sx={{ mt: 0.5 }}>
            <Tooltip title="Approve">
                <span>
                    <IconButton
                        size="small"
                        color="success"
                        aria-label={`Confirm ${what}`}
                        disabled={disabled}
                        onClick={onConfirm}
                    >
                        <CheckIcon fontSize="small" />
                    </IconButton>
                </span>
            </Tooltip>
            <Tooltip title="Reject">
                <span>
                    <IconButton
                        size="small"
                        color="error"
                        aria-label={`Reject ${what}`}
                        disabled={disabled}
                        onClick={onReject}
                    >
                        <CloseIcon fontSize="small" />
                    </IconButton>
                </span>
            </Tooltip>
            <Typography variant="caption" color="text.secondary" sx={{ pl: 0.5 }}>
                Approve this suggestion
            </Typography>
        </Stack>
    );
}

/** The line above two or more maps that share a list: they are the system's recommendation of
 * what belongs together. Its arrow moves them all at once, and in an analysis the unlink
 * button after it takes them all off. */
function GroupingHeader({ group, shared }: { group: Group; shared: Shared }) {
    const { from, disabled, onMenu, onUnassign } = shared;
    return (
        <Stack direction="row" alignItems="center" spacing={0.5} sx={{ pl: 0.5, minHeight: 34 }}>
            <Typography variant="caption" color="text.secondary" sx={{ flexGrow: 1 }}>
                Automatic Grouping
            </Typography>
            <Tooltip title={from === null ? 'Assign this grouping' : 'Move this grouping'}>
                <span style={{ flexShrink: 0 }}>
                    <IconButton
                        aria-label={from === null ? 'Assign this grouping' : 'Move this grouping'}
                        aria-haspopup="menu"
                        disabled={disabled}
                        onClick={(event) => onMenu(event, group, from, false)}
                        sx={{ width: 34, height: 34 }}
                    >
                        {from === null ? (
                            <KeyboardDoubleArrowRightIcon fontSize="small" />
                        ) : (
                            <SwapVertIcon fontSize="small" />
                        )}
                    </IconButton>
                </span>
            </Tooltip>
            {from !== null && (
                <Tooltip title="Unassign grouping from analysis">
                    <span style={{ flexShrink: 0 }}>
                        <IconButton
                            aria-label="Unassign this grouping"
                            disabled={disabled}
                            onClick={() => onUnassign(group, from)}
                            sx={{ width: 34, height: 34 }}
                        >
                            <LinkOffIcon fontSize="small" />
                        </IconButton>
                    </span>
                </Tooltip>
            )}
        </Stack>
    );
}

/** The groupings on one analysis (``from``), or in Unassigned (null). A lead and its members
 * sit as sibling rows; with two or more of them in a list they share a "Automatic Grouping"
 * container, whose header moves them together and whose foot answers the suggestion. Each row
 * moves on its own. */
export function MapList({
    groups,
    from,
    view,
    folder,
    disabled,
    loadingId,
    onMenu,
    onKind,
    onUnassign,
    onConfirm,
    onReject,
}: {
    groups: Group[];
    from: string | null;
    view: ShareView;
    /** The folder every upload sits in, left off each row's path. */
    folder: string;
    disabled: boolean;
    /** The map whose move is going through. */
    loadingId: string | null;
    onMenu: Shared['onMenu'];
    onKind: Shared['onKind'];
    onUnassign: Shared['onUnassign'];
    onConfirm: Shared['onConfirm'];
    onReject: Shared['onReject'];
}) {
    const shared: Shared = {
        from,
        view,
        folder,
        disabled,
        loadingId,
        alerts: buildAlerts(view),
        onMenu,
        onKind,
        onUnassign,
        onConfirm,
        onReject,
    };

    return (
        <Stack spacing={1}>
            {groups.map((group) => {
                const maps = [group.lead, ...group.members];
                const rows = maps.map((map) => (
                    <MapRow key={map.id} upload={map} lone={maps.length === 1} shared={shared} />
                ));
                // A lone map is no grouping. Two or more sit together in a container of their own.
                if (maps.length === 1) return <Box key={group.lead.id}>{rows}</Box>;
                return (
                    <Stack
                        key={group.lead.id}
                        role="group"
                        aria-label="Automatic Grouping"
                        spacing={0.5}
                        sx={{
                            p: 1.5,
                            border: 1,
                            borderStyle: 'dashed',
                            borderColor: 'grey.400',
                            borderRadius: 1,
                            bgcolor: (theme) => alpha(theme.palette.primary.main, 0.04),
                        }}
                    >
                        <GroupingHeader group={group} shared={shared} />
                        {rows}
                        {from !== null && confirm(group).length > 0 && (
                            <Answer
                                disabled={disabled}
                                what="grouping"
                                onConfirm={() => onConfirm(group)}
                                onReject={() => onReject(group)}
                            />
                        )}
                    </Stack>
                );
            })}
        </Stack>
    );
}
