import { Box, Chip, Divider, ListItemText, Menu, MenuItem, Stack, TextField, Typography } from '@mui/material';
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

/** The inside of the menu. Menu only mounts it while open, so the search starts empty
 * each time without any resetting. */
function MenuBody({
    analyses,
    current,
    fits,
    title,
    onSelect,
    onClose,
}: {
    analyses: Choice[];
    current: string | null;
    fits: Record<string, Alert | undefined>;
    title: string;
    onSelect: (key: string) => void;
    onClose: () => void;
}) {
    const [query, setQuery] = useState('');
    const shown = filterAnalyses(analyses, query);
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
                            selected={analysis.key === current}
                            // Choosing where it already is just closes the menu.
                            onClick={() => (analysis.key === current ? onClose() : onSelect(analysis.key))}
                            sx={{ whiteSpace: 'normal', py: 0.5, px: 2, minHeight: 0 }}
                        >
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
    onSelect,
    title = 'Assign to analysis',
    fits = {},
    movable = true,
    children,
}: {
    anchorEl: HTMLElement | null;
    onClose: () => void;
    analyses: Choice[];
    current: string | null;
    onSelect: (key: string) => void;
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
                    fits={fits}
                    title={title}
                    onSelect={onSelect}
                    onClose={onClose}
                />
            )}
            {children}
        </Menu>
    );
}
