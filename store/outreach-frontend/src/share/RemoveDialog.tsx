import { Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from '@mui/material';

/** Asks before maps are deleted. Open while ``ids`` holds the maps waiting on the answer. */
export function RemoveDialog({
    ids,
    onCancel,
    onDelete,
}: {
    ids: string[] | null;
    onCancel: () => void;
    onDelete: (ids: string[]) => void;
}) {
    return (
        <Dialog open={ids !== null} onClose={onCancel}>
            <DialogTitle>Delete {ids && ids.length > 1 ? 'these maps' : 'this map'}?</DialogTitle>
            <DialogContent>
                <DialogContentText>
                    {ids && ids.length > 1
                        ? `Are you sure you want to delete these ${ids.length} maps?`
                        : 'Are you sure you want to delete this map?'}
                </DialogContentText>
            </DialogContent>
            <DialogActions>
                <Button onClick={onCancel}>Cancel</Button>
                <Button color="error" onClick={() => onDelete(ids ?? [])}>
                    Delete
                </Button>
            </DialogActions>
        </Dialog>
    );
}
