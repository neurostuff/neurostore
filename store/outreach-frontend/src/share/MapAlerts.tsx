import { Alert, Box, Chip, Link, Stack, Tooltip } from '@mui/material';
import { useState } from 'react';
import type { Alert as AlertItem } from './alerts';

/** Take the page to an analysis, from a link in an alert. */
const scrollToAnalysis = (key: string) =>
    document.getElementById(`analysis-${key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

/** A map's alert chips on one line, and the detail of the one that is open below them. */
export function MapAlerts({ about }: { about: AlertItem[] }) {
    // The chips share one line: the more there are, the smaller the text, and a label that still
    // does not fit is cut short rather than wrapped.
    const chipFit = {
        minWidth: 0,
        fontSize:
            about.length <= 1
                ? '0.8125rem'
                : about.length === 2
                  ? '0.75rem'
                  : about.length === 3
                    ? '0.6875rem'
                    : '0.625rem',
        '& .MuiChip-label': { overflow: 'hidden', textOverflow: 'ellipsis' },
    };
    // One alert is open at a time. Until the author picks one, the first that needs a look is open: one
    // that says it opens (an unreadable file), then a warning or an error, then the note that the file sits
    // on several analyses. Clicking the open chip closes it.
    const [picked, setPicked] = useState<string | null | undefined>(undefined);
    const firstOpen =
        about.find((alert) => alert.open) ??
        about.find((alert) => alert.color === 'warning' || alert.color === 'error') ??
        about.find((alert) => alert.swatch);
    const shown: AlertItem | undefined = picked === undefined ? firstOpen : about.find((alert) => alert.id === picked);
    return (
        <>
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
                                            sx={{
                                                width: 10,
                                                height: 10,
                                                borderRadius: '50%',
                                                // The file's colour, the same as the band on its rows. A white ring keeps
                                                // the dot visible on the filled chip.
                                                bgcolor: alert.swatch,
                                                boxShadow: shown?.id === alert.id ? '0 0 0 1.5px #fff' : 'none',
                                            }}
                                        />
                                    ) : undefined
                                }
                                variant={shown?.id === alert.id ? 'filled' : 'outlined'}
                                sx={alert.swatch ? { '& .MuiChip-icon': { ml: 1, mr: -0.25 }, ...chipFit } : chipFit}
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
        </>
    );
}
