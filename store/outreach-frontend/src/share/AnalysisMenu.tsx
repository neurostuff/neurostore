import {
    Box,
    Button,
    Chip,
    Divider,
    Link,
    ListItemText,
    Menu,
    MenuItem,
    Stack,
    TextField,
    Typography,
} from '@mui/material';
import CheckBoxIcon from '@mui/icons-material/CheckBox';
import CheckBoxOutlineBlankIcon from '@mui/icons-material/CheckBoxOutlineBlank';
import { useState, type ReactNode } from 'react';
import { filterAnalyses } from './grouping';
import type { Alert } from './alerts';

interface Choice {
    key: string;
    name: string;
    points?: number;
    /** How many maps are on it now. */
    count?: number;
}

const sameKeys = (a: string[], b: string[]) => a.length === b.length && a.every((key) => b.includes(key));

/** The inside of the menu. Menu only mounts it while open, so the search starts empty, and
 * the ticks start on where the map is now, each time without any resetting.
 *
 * A click on an analysis moves the map there. For one map (with ``onApply``) a link in the header
 * turns the list into checkboxes, and nothing is sent until Apply: the map can sit on any number
 * of analyses, the first of them its original and the rest clones. A map already on several
 * opens in the checkbox view. */
function MenuBody({
    analyses,
    current,
    selected,
    fits,
    title,
    original,
    onSelect,
    onApply,
    onClose,
}: {
    analyses: Choice[];
    current: string | null;
    selected?: string[];
    fits: Record<string, Alert | undefined>;
    title: string;
    /** Which of these analyses the map would be the original on. */
    original?: (keys: string[]) => string | null;
    onSelect: (key: string) => void;
    onApply?: (keys: string[]) => void;
    onClose: () => void;
}) {
    const [query, setQuery] = useState('');
    const [picked, setPicked] = useState<string[]>(selected ?? []);
    const [checkboxes, setCheckboxes] = useState((selected?.length ?? 0) > 1);
    const multiple = onApply !== undefined && checkboxes;
    const shown = filterAnalyses(analyses, query);
    const ordered = analyses.map((analysis) => analysis.key).filter((key) => picked.includes(key));
    const originalNow = original?.(ordered) ?? ordered[0] ?? null;
    const canApply = multiple && ordered.length > 0 && !sameKeys(ordered, selected ?? []);
    // The original is the map's place; without it the clones have nothing to be clones of, so
    // unticking it clears the rest.
    const toggle = (key: string) =>
        setPicked(
            !picked.includes(key)
                ? [...picked, key]
                : key === originalNow
                  ? []
                  : picked.filter((other) => other !== key),
        );
    return (
        <Box>
            <Box
                sx={{ px: 2, pt: 1, pb: 0.75 }}
                // Typing in the search box must not trigger the menu's own type-ahead.
                onKeyDown={(event) => event.stopPropagation()}
            >
                <Typography variant="caption" sx={{ display: 'block', mb: 0.5, fontWeight: 600, lineHeight: 1.3 }}>
                    {title}
                </Typography>
                {onApply !== undefined && !checkboxes && (
                    <Link
                        component="button"
                        type="button"
                        variant="caption"
                        underline="always"
                        onClick={() => setCheckboxes(true)}
                        sx={{ display: 'block', mb: 0.5, textAlign: 'left' }}
                    >
                        This map is part of other analyses
                    </Link>
                )}
                <TextField
                    size="small"
                    fullWidth
                    autoFocus
                    placeholder="Filter analyses"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    inputProps={{ 'aria-label': 'Filter analyses' }}
                    sx={{ '& .MuiInputBase-input': { py: 0.5, px: 1, fontSize: 13 } }}
                />
            </Box>
            <Divider />
            <Box sx={{ maxHeight: 300, overflow: 'auto', py: 0.5 }}>
                {analyses.length === 0 && (
                    <MenuItem disabled>
                        <ListItemText primary="No analyses" primaryTypographyProps={{ variant: 'body2' }} />
                    </MenuItem>
                )}
                {analyses.length > 0 && shown.length === 0 && (
                    <MenuItem disabled>
                        <ListItemText primary="No matching analyses" primaryTypographyProps={{ variant: 'body2' }} />
                    </MenuItem>
                )}
                {shown.map((analysis) => (
                    <Box key={analysis.key}>
                        <MenuItem
                            {...(multiple
                                ? {
                                      role: 'menuitemcheckbox',
                                      'aria-checked': picked.includes(analysis.key),
                                      selected: picked.includes(analysis.key),
                                      onClick: () => toggle(analysis.key),
                                  }
                                : {
                                      selected: analysis.key === current,
                                      // Choosing where it already is just closes the menu.
                                      onClick: () => (analysis.key === current ? onClose() : onSelect(analysis.key)),
                                  })}
                            sx={{ whiteSpace: 'normal', py: 0.5, px: 2, minHeight: 0 }}
                        >
                            {multiple &&
                                (picked.includes(analysis.key) ? (
                                    <CheckBoxIcon fontSize="small" color="primary" sx={{ mr: 1 }} />
                                ) : (
                                    <CheckBoxOutlineBlankIcon fontSize="small" sx={{ mr: 1, color: 'text.secondary' }} />
                                ))}
                            <Stack spacing={0.125} alignItems="flex-start" sx={{ width: '100%' }}>
                                <Typography
                                    variant="body2"
                                    sx={{ wordBreak: 'break-word', fontSize: 13, lineHeight: 1.3 }}
                                >
                                    {analysis.name}
                                </Typography>
                                <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap>
                                    {(analysis.points !== undefined || analysis.count !== undefined) && (
                                        <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.3 }}>
                                            {[
                                                analysis.points !== undefined && `${analysis.points} coordinates`,
                                                analysis.count !== undefined &&
                                                    `${analysis.count} ${analysis.count === 1 ? 'map' : 'maps'}`,
                                            ]
                                                .filter(Boolean)
                                                .join(' · ')}
                                        </Typography>
                                    )}
                                    {multiple && picked.includes(analysis.key) && (
                                        <Chip
                                            size="small"
                                            label={analysis.key === originalNow ? 'Original' : 'Clone'}
                                            color={analysis.key === originalNow ? 'primary' : 'default'}
                                            sx={{ height: 18, fontSize: 11, '& .MuiChip-label': { px: 0.75 } }}
                                        />
                                    )}
                                    {fits[analysis.key] && (
                                        <Chip
                                            size="small"
                                            variant="outlined"
                                            color={fits[analysis.key]!.color}
                                            label={fits[analysis.key]!.label}
                                            sx={{ height: 18, fontSize: 11, '& .MuiChip-label': { px: 0.75 } }}
                                        />
                                    )}
                                </Stack>
                            </Stack>
                        </MenuItem>
                    </Box>
                ))}
            </Box>
            {multiple && (
                <>
                    <Divider />
                    <Stack spacing={0.5} sx={{ px: 2, py: 1 }}>
                        <Typography variant="caption" color="text.secondary">
                            The first analysis is the original. The others are copies that follow it.
                        </Typography>
                        <Button
                            size="small"
                            variant="contained"
                            disabled={!canApply}
                            onClick={() => onApply?.(ordered)}
                            sx={{ alignSelf: 'flex-end' }}
                        >
                            Apply
                        </Button>
                    </Stack>
                </>
            )}
        </Box>
    );
}

/** The menu behind a map's three dots: a searchable list of the paper's analyses to move
 * it to, then whatever else can be done to it. ``current`` is the analysis it is on now
 * (null from Unassigned). Taking a map off its analysis is not done here. */
export function AnalysisMenu({
    anchorEl,
    onClose,
    analyses,
    current,
    selected,
    onSelect,
    onApply,
    title = 'Assign to analysis',
    fits = {},
    original,
    movable = true,
    children,
}: {
    anchorEl: HTMLElement | null;
    onClose: () => void;
    analyses: Choice[];
    current: string | null;
    /** The analyses the map is on now: with ``onApply`` they are ticked and edited once the
     * author asks for the checkboxes. */
    selected?: string[];
    onSelect: (key: string) => void;
    /** The analyses ticked when the author presses Apply. */
    onApply?: (keys: string[]) => void;
    title?: string;
    /** The fit alert for each analysis (by key), shown beside it. */
    fits?: Record<string, Alert | undefined>;
    /** Which of some analyses the map would be the original on. */
    original?: (keys: string[]) => string | null;
    /** False to hide the list (nothing to choose). */
    movable?: boolean;
    /** What else the author can do to this map, under the analyses. */
    children?: ReactNode;
}) {
    return (
        <Menu
            open={anchorEl !== null}
            anchorEl={anchorEl}
            onClose={onClose}
            MenuListProps={{ autoFocusItem: false, sx: { py: 0, width: 300 } }}
        >
            {movable && (
                <MenuBody
                    analyses={analyses}
                    current={current}
                    selected={selected}
                    fits={fits}
                    title={title}
                    original={original}
                    onSelect={onSelect}
                    onApply={onApply}
                    onClose={onClose}
                />
            )}
            {children}
        </Menu>
    );
}
