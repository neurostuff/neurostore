import { useAuth0 } from '@auth0/auth0-react';

const useUserIsOwner = (owner: string | undefined) => {
    const { user, isAuthenticated } = useAuth0();
    return isAuthenticated && (user?.sub || undefined) === (owner || null);
};

export default useUserIsOwner;
