import type { ReactNode } from 'react';
import { useAuth0 } from '@auth0/auth0-react';
import DecisionEditRecorder from 'components/DecisionEditRecorder/DecisionEditRecorder';
import NeurosynthLoader from 'components/NeurosynthLoader/NeurosynthLoader';
import { useGetProjectById, useUserIsOwner } from 'hooks';
import { Navigate, useLocation, useParams } from 'react-router-dom';
import { useGetProjectIsLoading, useInitProjectStoreIfRequired } from 'stores/projects/ProjectStore';

const ProtectedProjectRoute = ({
    onlyOwnerCanAccess,
    errorMessage = '',
    children,
}: {
    onlyOwnerCanAccess?: boolean;
    errorMessage?: string;
    children?: ReactNode;
}) => {
    const { projectId } = useParams<{ projectId: string }>();
    const { data, isLoading: getProjectIsLoading, isError, error } = useGetProjectById(projectId);
    const storeIsLoading = useGetProjectIsLoading();
    const { isLoading: getAuthIsLoading } = useAuth0();
    const { pathname } = useLocation();
    const isOwner = useUserIsOwner(data?.user ?? undefined);

    useInitProjectStoreIfRequired();

    let isOk = true;
    if (onlyOwnerCanAccess) {
        isOk = isOwner;
    } else {
        isOk = isOwner || !!data?.public;
    }

    const isLoading = getProjectIsLoading || getAuthIsLoading || storeIsLoading;

    if (isLoading) {
        return <NeurosynthLoader loaded={false} />;
    }

    if (isError) {
        console.error('There was an error loading the project: ' + projectId, error);
        throw new Error(JSON.stringify(error)); // go to fallback page
    }

    if (!isOk) {
        return (
            <Navigate
                to="/forbidden"
                replace
                state={{ errorMessage: errorMessage || `You do not have access to ${pathname}` }}
            />
        );
    }

    return <DecisionEditRecorder enabled={isOwner}>{children}</DecisionEditRecorder>;
};

export default ProtectedProjectRoute;
