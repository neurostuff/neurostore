import { OpenInNew } from '@mui/icons-material';
import { Box, Button, Link, List, ListItemButton, ListItemText, Typography } from '@mui/material';
import StateHandlerComponent from 'components/StateHandlerComponent/StateHandlerComponent';
import NiiVueVisualizer from 'components/Visualizer/NiiVueVisualizer';
import { getLatestMetaAnalysisResultId } from 'helpers/MetaAnalysis.helpers';
import { useGetMetaAnalysisResultById, useGetNeurovaultImages } from 'hooks';
import { INeurovault } from 'hooks/metaAnalyses/useGetNeurovaultImages';
import useGetSpecificationById from 'hooks/metaAnalyses/useGetSpecificationById';
import { MetaAnalysisReturn, NeurovaultFile, SpecificationReturn } from 'neurosynth-compose-typescript-sdk';
import { useEffect, useMemo, useState } from 'react';
import { sortNimareFiles } from '../Nimare.helpers';
import DisplayParsedNiMareFile from './DisplayParsedNiMareFile';
import DisplayMetaAnalysisActivations from './DisplayMetaAnalysisActivations';

const DisplayMetaAnalysisResults = ({  metaAnalysis  }: {
    metaAnalysis: MetaAnalysisReturn | undefined;
}) => {
    const latestResultId = getLatestMetaAnalysisResultId(metaAnalysis);
    const { data, isLoading, isError } = useGetMetaAnalysisResultById(latestResultId);
    const { data: specification } = useGetSpecificationById((metaAnalysis?.specification as string | undefined) || '');
    const neurovaultCollectionLink = data?.neurovault_collection?.url || '';

    const neurovaultFileURLs = ((data?.neurovault_collection?.files || []) as NeurovaultFile[])
        .map((file) => file.url || '')
        .filter((url) => !!url);
    const {
        data: neurovaultFiles,
        isLoading: neurovaultFilesIsLoading,
        isError: neurovaultFilesIsError,
    } = useGetNeurovaultImages(neurovaultFileURLs);
    const [selectedNeurovaultImage, setSelectedNeurovaultImage] = useState<INeurovault>();

    const sortedNeurovaultFiles = useMemo(
        () =>
            sortNimareFiles(neurovaultFiles ?? [], (specification as SpecificationReturn | undefined)?.estimator?.type),
        [neurovaultFiles, specification]
    );

    useEffect(() => {
        if (!sortedNeurovaultFiles) return;
        setSelectedNeurovaultImage(sortedNeurovaultFiles[0]);
    }, [sortedNeurovaultFiles]);

    return (
        <StateHandlerComponent
            errorMessage={
                neurovaultCollectionLink ? (
                    <Button
                        component={Link}
                        sx={{ marginTop: '1rem' }}
                        href={
                            neurovaultCollectionLink.includes('/api')
                                ? neurovaultCollectionLink.replace(/\/api/, '')
                                : neurovaultCollectionLink
                        }
                        rel="noreferrer"
                        size="small"
                        variant="contained"
                        target="_blank"
                        disableElevation
                    >
                        Open in neurovault
                        <OpenInNew sx={{ marginLeft: '4px' }} fontSize="small" />
                    </Button>
                ) : (
                    'There was an error'
                )
            }
            isLoading={isLoading || neurovaultFilesIsLoading}
            isError={isError || neurovaultFilesIsError}
        >
            <Box display="flex" sx={{ height: '100%', minHeight: '600px' }}>
                <Box sx={{ width: '27%', maxHeight: '650px', overflowY: 'auto' }}>
                    <List sx={{ padding: 0 }}>
                        {(sortedNeurovaultFiles || []).map((neurovaultFile) => (
                            <ListItemButton
                                key={neurovaultFile.id}
                                onClick={() => setSelectedNeurovaultImage(neurovaultFile)}
                                selected={selectedNeurovaultImage?.id === neurovaultFile.id}
                            >
                                <ListItemText primary={neurovaultFile.name} />
                            </ListItemButton>
                        ))}
                    </List>
                </Box>
                <Box
                    sx={{
                        width: '73%',
                        padding: '1.5rem',
                        paddingTop: 0,
                        borderTopRightRadius: '0px',
                        borderBottomRightRadius: '8',
                    }}
                >
                    <Box sx={{ margin: '1rem 0' }}>
                        <DisplayParsedNiMareFile nimareFileName={selectedNeurovaultImage?.name} />
                    </Box>
                    {selectedNeurovaultImage?.file ? (
                        <>
                            <NiiVueVisualizer
                                file={selectedNeurovaultImage.file}
                                filename={selectedNeurovaultImage.name || ''}
                                neurovaultCollectionLink={neurovaultCollectionLink}
                            />
                        </>
                    ) : (
                        <Typography color="warning.dark">No image selected</Typography>
                    )}
                </Box>
            </Box>
            <DisplayMetaAnalysisActivations metaAnalysis={metaAnalysis} metaAnalysisResult={data} />
        </StateHandlerComponent>
    );
};

export default DisplayMetaAnalysisResults;
