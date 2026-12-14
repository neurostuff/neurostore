import { useAuth0 } from '@auth0/auth0-react';
import { useEditLock } from 'components/ManagedEditLock/ManagedEditLock.context';
import { useMemo } from 'react';

const useUserCanEdit = (user: string | undefined) => {
    const { user: currentAuthenticatedUser, isAuthenticated } = useAuth0();
    // Inside a part of a project a tool manages, nobody edits until the owner unlocks it.
    const { locked } = useEditLock();
    return useMemo(() => {
        if (!isAuthenticated || locked) return false;
        return (currentAuthenticatedUser?.sub || undefined) === (user || null);
    }, [currentAuthenticatedUser?.sub, isAuthenticated, user, locked]);
};

export default useUserCanEdit;
