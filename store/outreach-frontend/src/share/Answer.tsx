import { Button, Stack, Tooltip } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';

/** The author's answer to a suggestion: a tick to approve it and a cross to reject it. ``what``
 * names the maps for screen readers ("grouping" or a file). */
export function Answer({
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
