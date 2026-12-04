import { Stack, Typography } from '@mui/material';
import { ordered, shownPath, TYPE_LABELS } from './review';
import { StepCard } from './StepCard';
import type { ShareView } from './types';

/** What the author submitted: each file and what it is for, so the thank-you page is
 * not the last they see of it. */
export function Sent({ view, folder }: { view: ShareView; folder: string }) {
    const names = (keys: string[]) => keys.map((key) => view.analyses.find((a) => a.key === key)?.name).join(', ');
    const files = ordered(view).filter((upload) => upload.check_status === 'ok');
    const issues = view.issues.filter((issue) => issue.kind === 'extraction_error').length;
    return (
        <StepCard title="What you sent">
            <Stack spacing={0.75}>
                {files.map((upload) => {
                    const partner = view.uploads.find((other) => other.id === upload.partner_id);
                    const what =
                        upload.analysis_keys.length > 0
                            ? names(upload.analysis_keys)
                            : partner
                              ? `with ${shownPath(partner, folder)}`
                              : 'no analysis';
                    return (
                        <Typography
                            key={upload.id}
                            variant="body2"
                            sx={{ overflowWrap: 'anywhere', pl: partner ? 2 : 0 }}
                        >
                            {shownPath(upload, folder)}{' '}
                            <Typography component="span" variant="body2" color="text.secondary">
                                · {TYPE_LABELS[upload.map_type ?? 'other']} · {what}
                            </Typography>
                        </Typography>
                    );
                })}
                {issues > 0 && (
                    <Typography variant="body2" color="text.secondary">
                        You also told us about {issues} {issues === 1 ? 'problem' : 'problems'} with the analyses we
                        found. Thank you.
                    </Typography>
                )}
            </Stack>
        </StepCard>
    );
}
