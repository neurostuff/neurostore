import { useEditLock } from 'components/ManagedEditLock/ManagedEditLock.context';
import useUserIsOwner from './useUserIsOwner';

const useUserCanEdit = (owner: string | undefined) => {
    const isOwner = useUserIsOwner(owner);
    const { locked } = useEditLock();
    return isOwner && !locked;
};

export default useUserCanEdit;
