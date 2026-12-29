import { useAuth0 } from '@auth0/auth0-react';
import CreateProjectDialog from 'components/Buttons/CreateProjectDialog';
import ConfirmationDialog from 'components/Dialogs/ConfirmationDialog';
import { hasUnsavedChanges, unsetUnloadHandler } from 'helpers/BeforeUnload.helpers';
import { useCreateProject } from 'hooks';
import { EAnalysisType } from 'hooks/projects/Project.types';
import { ProjectSearchCriteria, projectsSearchHelper } from 'hooks/projects/useGetProjects';
import { generateNewProjectData, getNextUntitledProjectName } from 'stores/projects/ProjectStore.helpers';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

const projectSearchCriteria = new ProjectSearchCriteria(1, 1000);

/**
 * Creating a project: confirm leaving unsaved changes, pick the analysis type, then create an
 * untitled project and open it. Render `dialogs` wherever `startCreateProject` is offered.
 */
const useCreateProjectFlow = () => {
    const { mutate, isPending: createProjectIsLoading } = useCreateProject();
    const navigate = useNavigate();
    const [createProjectDialogIsOpen, setCreateProjectDialogIsOpen] = useState(false);
    const [confirmationDialogIsOpen, setConfirmationDialogIsOpen] = useState(false);
    const { user } = useAuth0();
    const [getProjectsIsLoading, setGetProjectsIsLoading] = useState(false);

    const handleCreateProject = async (analysisType: EAnalysisType) => {
        try {
            setGetProjectsIsLoading(true);
            const userProjects = await projectsSearchHelper(projectSearchCriteria, user?.sub, false);
            const newProjectName = getNextUntitledProjectName(
                analysisType,
                userProjects?.data?.results?.map((p) => p.name ?? '') ?? []
            );
            mutate(generateNewProjectData(analysisType, newProjectName, ''), {
                onSuccess: (arg) => {
                    navigate(`/projects/${arg.data.id || ''}`);
                },
            });
        } catch (error) {
            console.error(error);
        } finally {
            setGetProjectsIsLoading(false);
        }
    };

    const startCreateProject = () => {
        const unsavedChangesExist = hasUnsavedChanges();
        if (unsavedChangesExist) {
            setConfirmationDialogIsOpen(true);
            return;
        }
        setCreateProjectDialogIsOpen(true);
    };

    const handleConfirmationDialogClose = (ok: boolean | undefined) => {
        setConfirmationDialogIsOpen(false);
        if (ok) {
            unsetUnloadHandler('project');
            unsetUnloadHandler('study');
            unsetUnloadHandler('annotation');
            setCreateProjectDialogIsOpen(true);
        }
    };

    const handleCreateProjectDialogClose = (analysisType: EAnalysisType | undefined) => {
        setCreateProjectDialogIsOpen(false);
        if (analysisType) {
            handleCreateProject(analysisType);
        }
    };

    const dialogs = (
        <>
            <CreateProjectDialog isOpen={createProjectDialogIsOpen} onCloseDialog={handleCreateProjectDialogClose} />
            <ConfirmationDialog
                dialogTitle="You have unsaved changes"
                dialogMessage="Are you sure you want to continue? You'll lose your unsaved changes"
                confirmText="Continue"
                rejectText="Cancel"
                onCloseDialog={handleConfirmationDialogClose}
                isOpen={confirmationDialogIsOpen}
            />
        </>
    );

    return { startCreateProject, isCreating: createProjectIsLoading || getProjectsIsLoading, dialogs };
};

export default useCreateProjectFlow;
