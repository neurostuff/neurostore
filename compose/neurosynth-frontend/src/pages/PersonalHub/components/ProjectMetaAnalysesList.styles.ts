import { Style } from 'index';

const ProjectMetaAnalysesListStyles: Style = {
    list: {
        display: 'flex',
        flexDirection: 'column',
        gap: '0.15rem',
        minWidth: 0,
        margin: 0,
        // Lines the names up with the step labels above them.
        padding: '0 0 0 21px',
        listStyle: 'none',
    },
    link: {
        display: 'block',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
        fontSize: '0.75rem',
        lineHeight: 1.35,
    },
    more: {
        fontSize: '0.72rem',
        color: 'text.secondary',
    },
};

export default ProjectMetaAnalysesListStyles;
