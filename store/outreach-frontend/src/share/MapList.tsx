import { alpha, type Theme } from '@mui/material/styles';
import {
    Alert,
    Box,
    Button,
    Chip,
    CircularProgress,
    IconButton,
    Link,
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
import KeyboardDoubleArrowRightIcon from '@mui/icons-material/KeyboardDoubleArrowRight';
import SwapVertIcon from '@mui/icons-material/SwapVert';
import { useState, type MouseEvent } from 'react';
import { confirm, isSuggestionOn, type Group } from './grouping';
import { alerts as buildAlerts, type Alert as AlertItem, type Alerts } from './alerts';
import { fileColor } from './fileColor';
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
interface RowListProps {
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
    /** The author's answers to the suggestions among these maps, on the analysis they sit on. */
    onConfirm: (group: Group, key: string) => void;
    onReject: (group: Group, key: string) => void;
}

/** Take the page to an analysis, from a link in an alert. */
const scrollToAnalysis = (key: string) =>
    document.getElementById(`analysis-${key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

function MapRow({ upload, shared }: { upload: ShareUpload; shared: RowListProps }) {
    const {
        from,
        view,
        folder,
        disabled,
        loadingId,
        alerts,
        onMenu,
        onKind,
        onUnassign,
        onConfirm,
        onReject,
    } = shared;
    // Every row acts on its own placement: it moves, comes off and is answered alone. The
    // grouping header moves the maps together.
    const single: Group = { lead: upload, members: [] };
    // A file on several analyses has its own colour, the same on each of its rows.
    const color = fileColor(view, upload.id);
    const path = shownPath(upload, folder);
    const inside = parentFolder(upload);
    // Fit alerts are about one analysis, so only the one this row sits on shows.
    const about = (alerts.map[upload.id] ?? []).filter(
        (alert) => alert.analysisKey === undefined || alert.analysisKey === from,
    );
    // The chips share one line: the more there are, the smaller the text, and a label that still
    // does not fit is cut short rather than wrapped.
    const chipFit = {
        minWidth: 0,
        fontSize: about.length <= 1 ? '0.8125rem' : about.length === 2 ? '0.75rem' : about.length === 3 ? '0.6875rem' : '0.625rem',
        '& .MuiChip-label': { overflow: 'hidden', textOverflow: 'ellipsis' },
    };
    // One alert is open at a time. Every one starts closed, except those that say they open
    // (an unreadable file).
    const [picked, setPicked] = useState<string | null | undefined>(undefined);
    const shown: AlertItem | undefined =
        picked === undefined ? about.find((alert) => alert.open) : about.find((alert) => alert.id === picked);
    const answerable = isSuggestionOn(upload, from);
    const dashed = answerable;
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
                // A file on several analyses: a slim band of its colour on the left of every row,
                // solid whichever the rest of the border is. After the shorthands, so it wins.
                ...(color ? { borderLeftWidth: '4px', borderLeftStyle: 'solid', borderLeftColor: color } : {}),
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
                            component="div"
                            sx={{
                                overflowWrap: 'anywhere',
                                fontSize: '0.75rem',
                                display: '-webkit-box',
                                WebkitBoxOrient: 'vertical',
                                WebkitLineClamp: 2,
                                overflow: 'hidden',
                                lineHeight: 'normal',
                            }}
                        >
                            <span title={upload.path ?? upload.filename}>{upload.filename}</span>
                            <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 0.75 }}>
                                {formatBytes(upload.size_bytes)}
                            </Typography>
                        </Typography>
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
                    {from !== null && (
                        <Tooltip title="Unassign from analysis">
                            <span style={{ flexShrink: 0 }}>
                                <IconButton
                                    aria-label={`Unassign ${path}`}
                                    disabled={disabled || loadingId === upload.id}
                                    onClick={() => onUnassign(single, from)}
                                    sx={{ width: 34, height: 34 }}
                                >
                                    <CloseIcon fontSize="small" color="error" />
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
                    // One line, whatever the count: the more chips, the smaller their text.
                    <Stack direction="row" spacing={0.5} flexWrap="nowrap" useFlexGap sx={{ mt: 0.75, minWidth: 0 }}>
                        {about.map((alert) => (
                            // describeChild keeps the chip named by its label, not the tooltip.
                            <Tooltip
                                key={alert.id}
                                title={
                                    alert.swatch
                                        ? `${alert.fileName ?? 'This map'} is also assigned to: ${(alert.links ?? []).map((link) => link.name).join(', ')}. Click for more.`
                                        : 'Click for more information'
                                }
                                describeChild
                            >
                                <Chip
                                    size="small"
                                    color={alert.color}
                                    label={alert.label}
                                    icon={
                                        alert.swatch ? (
                                            <Box
                                                component="span"
                                                sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: alert.swatch }}
                                            />
                                        ) : undefined
                                    }
                                    // The file's chip stays outlined and greys when open, so its text stays readable.
                                    variant={!alert.swatch && shown?.id === alert.id ? 'filled' : 'outlined'}
                                    sx={
                                        alert.swatch
                                            ? {
                                                  bgcolor: shown?.id === alert.id ? 'action.selected' : 'transparent',
                                                  '& .MuiChip-icon': { ml: 1, mr: -0.25 },
                                                  ...chipFit,
                                              }
                                            : chipFit
                                    }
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
                            '& .MuiAlert-message': { py: 0.75, whiteSpace: 'pre-line' },
                        }}
                    >
                        {shown.description}
                        {shown.links && (
                            <Box component="span" sx={{ display: 'block' }}>
                                {shown.links.map((link) => (
                                    <Box key={link.key} component="span" sx={{ display: 'block' }}>
                                        <Link
                                            component="button"
                                            type="button"
                                            underline="always"
                                            variant="caption"
                                            onClick={() => scrollToAnalysis(link.key)}
                                            sx={{ textAlign: 'left', verticalAlign: 'baseline' }}
                                        >
                                            {link.name}
                                        </Link>
                                    </Box>
                                ))}
                            </Box>
                        )}
                    </Alert>
                )}
                {answerable && from !== null && (
                    <Answer
                        disabled={disabled}
                        what={path}
                        onConfirm={() => onConfirm(single, from)}
                        onReject={() => onReject(single, from)}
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
    count,
}: {
    what: string;
    disabled: boolean;
    onConfirm: () => void;
    onReject: () => void;
    /** On a container's own pair: how many rows it answers for, so it reads "all". */
    count?: number;
}) {
    const all = count !== undefined;
    const noun = count === 1 ? 'suggestion' : 'suggestions';
    const text = {
        textTransform: 'none',
        fontSize: '0.75rem',
        lineHeight: 1.5,
        whiteSpace: 'nowrap',
        minWidth: 0,
        minHeight: 0,
        py: 0,
        px: 0.5,
        '& .MuiButton-startIcon': { mr: 0.25, ml: 0, '& svg': { fontSize: 14 } },
    } as const;
    const approve = (
        <Button
            size="small"
            color="success"
            startIcon={<CheckIcon />}
            aria-label={all ? 'Approve all' : `Approve ${what}`}
            disabled={disabled}
            onClick={onConfirm}
            sx={text}
        >
            {all ? 'Approve all' : 'Approve'}
        </Button>
    );
    const reject = (
        <Button
            size="small"
            color="error"
            startIcon={<CloseIcon />}
            aria-label={all ? 'Reject all' : `Reject ${what}`}
            disabled={disabled}
            onClick={onReject}
            sx={text}
        >
            {all ? 'Reject all' : 'Reject'}
        </Button>
    );
    return (
        <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
            {all ? (
                <>
                    <Tooltip title={`Approve ${count} ${noun}`}>
                        <span>{approve}</span>
                    </Tooltip>
                    <Tooltip title={`Reject ${count} ${noun}`}>
                        <span>{reject}</span>
                    </Tooltip>
                </>
            ) : (
                <>
                    {approve}
                    {reject}
                </>
            )}
        </Stack>
    );
}

/** The line above two or more maps that share a list: they are the system's recommendation of
 * what belongs together. Its arrow moves them all at once, and in an analysis the unlink
 * button after it takes them all off. */
function GroupingHeader({ group, shared }: { group: Group; shared: RowListProps }) {
    const { from, disabled, onMenu, onUnassign } = shared;
    return (
        <Stack direction="row" alignItems="center" spacing={0.5} sx={{ pl: 0.5, minHeight: 34 }}>
            <Typography variant="caption" color="text.secondary" sx={{ flexGrow: 1 }}>
                Autogrouped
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
                        {from === null ? <KeyboardDoubleArrowRightIcon /> : <SwapVertIcon fontSize="small" />}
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
                            <CloseIcon fontSize="small" color="error" />
                        </IconButton>
                    </span>
                </Tooltip>
            )}
        </Stack>
    );
}

/** The groupings on one analysis (``from``), or in Unassigned (null). A lead and its members
 * sit as sibling rows; with two or more of them in a list they share an "Autogrouped"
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
    onMenu: RowListProps['onMenu'];
    onKind: RowListProps['onKind'];
    onUnassign: RowListProps['onUnassign'];
    onConfirm: RowListProps['onConfirm'];
    onReject: RowListProps['onReject'];
}) {
    const shared: RowListProps = {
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
                const rows = maps.map((map) => <MapRow key={map.id} upload={map} shared={shared} />);
                // A lone map is no grouping. Two or more sit together in a container of their own.
                if (maps.length === 1) return <Box key={group.lead.id}>{rows}</Box>;
                return (
                    <Stack
                        key={group.lead.id}
                        role="group"
                        aria-label="Autogrouped"
                        spacing={0.5}
                        sx={{
                            p: 1.5,
                            // Solid and light grey: quieter than the rows' own (dashed or solid) borders.
                            border: 1,
                            borderStyle: 'solid',
                            borderColor: 'grey.300',
                            borderRadius: 1,
                            bgcolor: (theme) => alpha(theme.palette.primary.main, 0.04),
                        }}
                    >
                        <GroupingHeader group={group} shared={shared} />
                        {rows}
                        {from !== null && confirm(group, from).length > 0 && (
                            <Answer
                                disabled={disabled}
                                what="grouping"
                                count={confirm(group, from).length}
                                onConfirm={() => onConfirm(group, from)}
                                onReject={() => onReject(group, from)}
                            />
                        )}
                    </Stack>
                );
            })}
        </Stack>
    );
}
