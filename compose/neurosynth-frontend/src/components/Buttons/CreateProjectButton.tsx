import { ButtonProps } from '@mui/material';
import LoadingButton from 'components/Buttons/LoadingButton';
import NavToolbarStyles from 'components/Navbar/NavToolbar.styles';
import useCreateProjectFlow from 'components/Buttons/useCreateProjectFlow';
import { AddCircleOutline } from '@mui/icons-material';

const CreateProjectButton = (props?: { buttonProps?: ButtonProps }) => {
    const { startCreateProject, isCreating, dialogs } = useCreateProjectFlow();

    const sx = {
        ...NavToolbarStyles.menuItem,
        ...NavToolbarStyles.createProjectButton,
        ...props?.buttonProps?.sx,
    };

    return (
        <>
            {dialogs}
            <LoadingButton
                variant="contained"
                color="secondary"
                disableElevation
                loaderColor="primary"
                onClick={startCreateProject}
                isLoading={isCreating}
                sx={sx}
                startIcon={<AddCircleOutline />}
                text="NEW PROJECT"
            />
        </>
    );
};

export default CreateProjectButton;
