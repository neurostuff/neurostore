import { Box, Button, Chip, Divider, ListItemText, Menu, MenuItem, Stack, TextField, Typography } from '@mui/material';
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
 * With ``selected`` the analyses are checkboxes and nothing is sent until Apply: a map can be on
 * two analyses when they are its opposite sides, so the author ticks them and applies the
 * set. Without it a click moves everything to the one analysis chosen. */
function MenuBody({
    analyses,
    current,
    selected,
    fits,
    title,
    onSelect,
    onApply,
    onClose,
}: {
    analyses: Choice[];
    current: string | null;
    selected?: string[];
    fits: Record<string, Alert | undefined>;
    title: string;
    onSelect: (key: string) => void;
    onApply?: (keys: string[]) => void;
    onClose: () => void;
}) {
    const [query, setQuery] = useState('');
    const [picked, setPicked] = useState<string[]>(selected ?? []);
    const multiple = onApply !== undefined;
    const shown = filterAnalyses(analyses, query);
    const ordered = analyses.map((analysis) => analysis.key).filter((key) => picked.includes(key));
    const sides = new Set(ordered.map((key) => fits[key]?.side));
    // Two analyses are only allowed as opposite sides of the map: one it matches and one on its
    // negative values.
    const badPair = ordered.length === 2 && !(sides.has('positive') && sides.has('negative'));
    const canApply = multiple && ordered.length > 0 && !badPair && !sameKeys(ordered, selected ?? []);
    const toggle = (key: string) =>
        setPicked(picked.includes(key) ? picked.filter((other) => other !== key) : [...picked, key]);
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
                                      // Two is the most; the rest wait until one is unticked.
                                      disabled: picked.length >= 2 && !picked.includes(analysis.key),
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
                        {badPair && (
                            <Typography variant="caption" color="error">
                                Two analyses must be opposite sides of the map: one it matches, and one it matches on its
                                negative values.
                            </Typography>
                        )}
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
    movable = true,
    children,
}: {
    anchorEl: HTMLElement | null;
    onClose: () => void;
    analyses: Choice[];
    current: string | null;
    /** The analyses the map is on now: with it (and ``onApply``) they are ticked and edited. */
    selected?: string[];
    onSelect: (key: string) => void;
    /** The analyses ticked when the author presses Apply. */
    onApply?: (keys: string[]) => void;
    title?: string;
    /** The fit alert for each analysis (by key), shown beside it. */
    fits?: Record<string, Alert | undefined>;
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
                    onSelect={onSelect}
                    onApply={onApply}
                    onClose={onClose}
                />
            )}
            {children}
        </Menu>
    );
}
