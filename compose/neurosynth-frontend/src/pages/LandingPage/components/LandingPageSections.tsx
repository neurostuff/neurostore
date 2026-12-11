import { AutoAwesomeMotion, IosShare, KeyboardArrowDown, OpenInNew, Search, Settings } from '@mui/icons-material';
import { Box, Button, Card, CardContent, Typography } from '@mui/material';
import NavToolbarPopupSubMenu from 'components/Navbar/NavToolbarPopupSubMenu';
import { useCitationCopy } from 'hooks/useCitationCopy';
import { NEUROSYNTH_COMPOSE_CITATION } from 'hooks/useCitationCopy.consts';
import PlatformComparisonTable from 'pages/LandingPage/components/PlatformComparisonTable';
import { LOGOS } from 'pages/LandingPage/LandingPage.helpers';
import LandingPageStyles from 'pages/LandingPage/LandingPage.styles';

const LandingPageSections = () => {
    const { copyCitations } = useCitationCopy();

    return (
        <>
            <Box sx={[LandingPageStyles.sectionContainer, { backgroundColor: 'primary.dark' }]}>
                <Box sx={LandingPageStyles.sectionContents}>
                    <Card
                        elevation={0}
                        sx={{
                            px: { xs: 2, md: 4 },
                            py: 3,
                            borderRadius: 2,
                            backgroundColor: 'rgba(255, 255, 255, 0.06)',
                            border: '1px solid rgba(255, 255, 255, 0.12)',
                        }}
                    >
                        <Typography
                            variant="overline"
                            sx={{
                                color: 'primary.contrastText',
                                fontSize: '1rem',
                                letterSpacing: 1.5,
                            }}
                        >
                            Featured in Imaging Neuroscience
                        </Typography>
                        <Typography
                            variant="h5"
                            color="primary.contrastText"
                            sx={{
                                mb: 2,
                                fontWeight: 'bold',
                            }}
                        >
                            Read our recent publication on flexible and reproducible neuroimaging meta-analysis
                        </Typography>
                        <Box
                            sx={{
                                display: 'flex',
                                flexWrap: 'wrap',
                                gap: 1.5,
                                alignItems: 'center',
                            }}
                        >
                            <Button
                                variant="contained"
                                sx={[LandingPageStyles.getStartedButton, { color: 'primary.dark' }]}
                                endIcon={<OpenInNew sx={{ color: 'primary.dark' }} />}
                                target="_blank"
                                size="large"
                                rel="noreferrer"
                                href={NEUROSYNTH_COMPOSE_CITATION.doiUrl}
                            >
                                Go to publication
                            </Button>
                            <NavToolbarPopupSubMenu
                                buttonProps={{
                                    variant: 'outlined',
                                    size: 'large',
                                    endIcon: <KeyboardArrowDown />,
                                    sx: {
                                        color: 'primary.contrastText',
                                        borderColor: 'primary.contrastText',
                                        '&:hover': {
                                            borderColor: 'primary.contrastText',
                                            backgroundColor: 'rgba(255, 255, 255, 0.08)',
                                        },
                                    },
                                }}
                                options={[
                                    { label: 'APA format', onClick: () => copyCitations('apa') },
                                    { label: 'Vancouver format', onClick: () => copyCitations('vancouver') },
                                    { label: 'Harvard format', onClick: () => copyCitations('harvard1') },
                                    { label: 'BibTeX format', onClick: () => copyCitations('bibtex') },
                                ]}
                                compactOptions
                                buttonLabel="Cite Me"
                            />
                        </Box>
                    </Card>
                </Box>
            </Box>
            <Box
                sx={[
                    LandingPageStyles.sectionContainer,
                    { backgroundColor: 'primary.contrastText', overflow: 'visible !important' },
                ]}
            >
                <Box sx={LandingPageStyles.sectionContents}>
                    <Box sx={LandingPageStyles.cardsContainer}>
                        <Card elevation={0} sx={LandingPageStyles.card}>
                            <CardContent>
                                <Search sx={LandingPageStyles.cardIcon} />
                                <Typography variant="h5" sx={LandingPageStyles.cardTitle}>
                                    Find Studies
                                </Typography>
                                <Typography variant="h6">
                                    Search across thousands of indexed neuroimaging studies, or import custom studies
                                    from PubMed and other sources
                                </Typography>
                            </CardContent>
                        </Card>
                        <Card elevation={0} sx={LandingPageStyles.card}>
                            <CardContent>
                                <AutoAwesomeMotion sx={LandingPageStyles.cardIcon} />
                                <Typography variant="h5" sx={LandingPageStyles.cardTitle}>
                                    Curate collections
                                </Typography>
                                <Typography variant="h6">
                                    Systematically select relevant studies, and track exclusion criteria using a
                                    PRISMA-compliant workflow
                                </Typography>
                            </CardContent>
                        </Card>
                        <Card elevation={0} sx={LandingPageStyles.card}>
                            <CardContent>
                                <Settings sx={LandingPageStyles.cardIcon} />
                                <Typography variant="h5" sx={LandingPageStyles.cardTitle}>
                                    Specify & Execute Meta-analysis
                                </Typography>
                                <Typography variant="h6">
                                    Choose from dozens of meta-analysis algorithms, and execute either locally or in the
                                    cloud
                                </Typography>
                            </CardContent>
                        </Card>
                        <Card elevation={0} sx={LandingPageStyles.card}>
                            <CardContent>
                                <IosShare sx={LandingPageStyles.cardIcon} />
                                <Typography variant="h5" sx={LandingPageStyles.cardTitle}>
                                    Share your results!
                                </Typography>
                                <Typography variant="h6">
                                    Automatically upload results to NeuroVault for easy sharing and complete analysis
                                    provenance. Geneate comprehensive reports to facilitate interpretation
                                </Typography>
                            </CardContent>
                        </Card>
                    </Box>
                </Box>
            </Box>
            <Box sx={[LandingPageStyles.sectionContainer, { backgroundColor: 'secondary.main' }]}>
                <Box sx={LandingPageStyles.sectionContents}>
                    <Typography
                        variant="h3"
                        color="primary.main"
                        sx={{
                            marginBottom: '2rem',
                            color: 'secondary.contrastText',
                            textAlign: {
                                xs: 'center',
                                lg: 'left',
                            },
                        }}
                    >
                        Platform Comparison
                    </Typography>

                    <PlatformComparisonTable />
                </Box>
            </Box>
            <Box sx={{ width: '100%', backgroundColor: 'lightgray' }}>
                <Box
                    sx={{
                        width: '80%',
                        margin: '0 auto',
                    }}
                >
                    <Typography variant="h5" sx={{ padding: '3rem 0', textAlign: { xs: 'center', sm: 'left' } }}>
                        Neurosynth compose is supported by the following organizations:
                    </Typography>

                    <Box sx={{ width: '100%' }}>
                        <Box sx={LandingPageStyles.sponsorsImgContainer}>
                            {LOGOS.map((logo) => (
                                <Box key={logo.logoPath} sx={LandingPageStyles.sponsorLogoContainer}>
                                    <Box
                                        component="img"
                                        sx={LandingPageStyles.sponsorLogo}
                                        src={logo.logoPath}
                                        alt={logo.alt}
                                    />
                                </Box>
                            ))}
                        </Box>
                        <Typography
                            sx={{
                                padding: '2rem 0 4rem 0',
                                textAlign: { sx: 'center', lg: 'left' },
                            }}
                        >
                            Supported by NIH award 5R01MH096906-06
                        </Typography>
                    </Box>
                </Box>
            </Box>
        </>
    );
};

export default LandingPageSections;
