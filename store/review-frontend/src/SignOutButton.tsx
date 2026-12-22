import { Button, Tooltip } from '@mui/material';
import { useAccount } from './account';

export function SignOutButton() {
    const account = useAccount();
    if (!account) return null;
    return (
        <Tooltip title={`Signed in as ${account.name}`} describeChild>
            <Button size="small" color="inherit" sx={{ whiteSpace: 'nowrap' }} onClick={account.signOut}>
                Sign out
            </Button>
        </Tooltip>
    );
}
