import { Style } from 'index';

const ProjectStepIndicatorStyles: Style = {
    stepper: {
        width: '100%',
        marginTop: '0.4rem',
        '.MuiStepConnector-root': {
            marginLeft: '7px',
        },
        '.MuiStepConnector-lineVertical': {
            minHeight: '0px !important',
            height: '0px !important',
        },
        '.MuiStepLabel-root': {
            paddingY: '1px',
        },
        '.MuiStepLabel-iconContainer': {
            paddingRight: '6px',
        },
        '.MuiStepIcon-root': {
            fontSize: '0.95rem',
        },
        '.MuiStepIcon-text': {
            display: 'none',
        },
        '.MuiStepLabel-label': {
            fontSize: '0.72rem',
            lineHeight: 1.3,
            color: 'text.disabled',
        },
        '.MuiStepIcon-root.Mui-completed, .MuiStepLabel-label.Mui-completed': {
            color: 'success.main',
        },
        '.MuiStepIcon-root.Mui-active, .MuiStepLabel-label.Mui-active': {
            color: 'warning.dark',
            fontWeight: 700,
        },
    },
};

export default ProjectStepIndicatorStyles;
