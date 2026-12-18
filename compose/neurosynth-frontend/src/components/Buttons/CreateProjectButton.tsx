import { ButtonProps } from '@mui/material';
import LoadingButton from 'components/Buttons/LoadingButton';
import useCreateProjectFlow from 'components/Buttons/useCreateProjectFlow';
import { AddCircleOutline } from '@mui/icons-material';
import CreateProjectButtonStyles from './CreateProjectButton.styles';

const CreateProjectButton = (props?: { buttonProps?: ButtonProps }) => {
    const { startCreateProject, isCreating, dialogs } = useCreateProjectFlow();

    const sx = {
        ...CreateProjectButtonStyles.button,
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
