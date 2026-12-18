import { Box, Link, Typography } from '@mui/material';
import { ErrorBoundary } from '@sentry/react';
import ProgressLoader from 'components/ProgressLoader';
import AnnotationsPage from 'pages/Annotations/AnnotationsPage';
import ProtectedProjectRoute from 'pages/BaseNavigation/components/ProtectedProjectRoute';
import ProtectedMetaAnalysisRoute from 'pages/BaseNavigation/components/ProtectedMetaAnalysisRoute';
import CurationSearchPage from 'pages/CurationImport/CurationSearchPage';
import ExtractionPage from 'pages/Extraction/ExtractionPage';
import ForbiddenPage from 'pages/Forbidden/Forbidden';
import HelpPage from 'pages/HelpPage/HelpPage';
import NotFoundPage from 'pages/NotFound/NotFoundPage';
import ProjectEditMetaAnalyses from 'pages/Project/components/ProjectEditMetaAnalyses';
import ProjectViewMetaAnalyses from 'pages/Project/components/ProjectViewMetaAnalyses';
import ProjectReview from 'pages/Project/components/ProjectReview';
import ProjectPage from 'pages/Project/ProjectPage';
import ProjectIndexRedirect from 'pages/Project/components/ProjectIndexRedirect';
import ProjectsPage from 'pages/Projects/ProjectsPage';
import BaseStudyPage from 'pages/Study/BaseStudyPage';
import TermsAndConditions from 'pages/TermsAndConditions/TermsAndConditions';
import UserProfilePage from 'pages/UserProfile/UserProfilePage';
import React, { Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import HomePage from 'pages/HomePage/HomePage';
import BaseNavigationStyles from './BaseNavigation.styles';
import ProtectedRoute from './components/ProtectedRoute';
import { CurationBoardGroupsProvider } from 'pages/Curation/context/CurationBoardGroupsContext';
import AnnotationGuard from './components/AnnotationGuard';
import { ManagedEditLockProvider } from 'components/ManagedEditLock/ManagedEditLock';

const EditStudyPage = React.lazy(() => import('pages/Study/EditStudyPage'));
const ProjectStudyPage = React.lazy(() => import('pages/Study/ProjectStudyPage'));
const StudiesPage = React.lazy(() => import('pages/Studies/StudiesPage'));
const SynthesizerPage = React.lazy(() => import('pages/Synthesizer/SynthesizerPage'));

const MetaAnalysesPage = React.lazy(() => import('pages/MetaAnalyses/MetaAnalysesPage'));
const MetaAnalysisPage = React.lazy(() => import('pages/MetaAnalysis/MetaAnalysisPage'));

// const ProjectsPage = React.lazy(() => import('pages/Projects/ProjectsPage'));

const CurationPage = React.lazy(() => import('pages/Curation/CurationPage'));

const BaseNavigation = () => {
    return (
        <ErrorBoundary
            fallback={
                <Box sx={BaseNavigationStyles.pagesContainer}>
                    <Typography color="error">
                        There was an error.{' '}
                        <Link style={{ cursor: 'pointer' }} href="/" underline="hover">
                            Click here
                        </Link>{' '}
                        to go back to the home page.
                    </Typography>
                </Box>
            }
        >
            <Suspense
                fallback={
                    <div
                        style={{
                            display: 'flex',
                            width: '100%',
                            height: '100%',
                            justifyContent: 'center',
                            margin: '2rem 0',
                        }}
                    >
                        <ProgressLoader />
                    </div>
                }
            >
                <Routes>
                    <Route path="/" element={<HomePage />} />
                    <Route
                        path="/projects"
                        element={
                            <ProtectedRoute errorMessage="Please log in or sign up to access your projects">
                                <Box sx={BaseNavigationStyles.pagesContainer}>
                                    <ProjectsPage />
                                </Box>
                            </ProtectedRoute>
                        }
                    />
                    <Route
                        path="/projects/:projectId"
                        element={
                            <ProtectedProjectRoute errorMessage="You do not have access to this page">
                                <Box sx={BaseNavigationStyles.pagesContainer}>
                                    <ProjectPage />
                                </Box>
                            </ProtectedProjectRoute>
                        }
                        children={[
                            <Route key="project-id-project" path="project" element={<ProjectEditMetaAnalyses />} />,
                            <Route
                                key="project-id-meta-analyses"
                                path="meta-analyses"
                                element={<ProjectViewMetaAnalyses />}
                            />,
                            <Route key="project-id-review" path="review" element={<ProjectReview />} />,
                            <Route key="project-id-index" index element={<ProjectIndexRedirect />} />,
                        ]}
                    />
                    <Route
                        path="/projects/:projectId/curation"
                        element={
                            <ProtectedProjectRoute errorMessage="You do not have access to this page">
                                <Box sx={BaseNavigationStyles.curationPageContainer}>
                                    <ManagedEditLockProvider part="curation" area="curation">
                                        <CurationBoardGroupsProvider>
                                            <CurationPage />
                                        </CurationBoardGroupsProvider>
                                    </ManagedEditLockProvider>
                                </Box>
                            </ProtectedProjectRoute>
                        }
                    />
                    <Route
                        path="/projects/:projectId/curation/search"
                        element={
                            <ProtectedProjectRoute
                                onlyOwnerCanAccess
                                errorMessage="You do not own this project, so you cannot search for studies in it."
                            >
                                <Box sx={BaseNavigationStyles.pagesContainer}>
                                    <ManagedEditLockProvider part="curation" area="curation" showNotice inertWhenLocked>
                                        <CurationSearchPage />
                                    </ManagedEditLockProvider>
                                </Box>
                            </ProtectedProjectRoute>
                        }
                    />
                    <Route
                        path="/projects/:projectId/extraction"
                        element={
                            <ProtectedProjectRoute errorMessage="You do not have access to this page">
                                <AnnotationGuard>
                                    <Box sx={BaseNavigationStyles.pagesContainer}>
                                        <ManagedEditLockProvider part="studyset" area="extraction" showNotice>
                                            <ExtractionPage />
                                        </ManagedEditLockProvider>
                                    </Box>
                                </AnnotationGuard>
                            </ProtectedProjectRoute>
                        }
                    />
                    <Route
                        path="/projects/:projectId/extraction/studies/:studyId/edit"
                        element={
                            <ProtectedProjectRoute
                                onlyOwnerCanAccess
                                errorMessage="You do not have access to this page"
                            >
                                <AnnotationGuard>
                                    <ManagedEditLockProvider part="studyset" area="study" showNotice inertWhenLocked>
                                        <EditStudyPage />
                                    </ManagedEditLockProvider>
                                </AnnotationGuard>
                            </ProtectedProjectRoute>
                        }
                    />
                    <Route
                        path="/projects/:projectId/extraction/studies/:studyId"
                        element={
                            <ProtectedProjectRoute errorMessage="You do not have access to this page">
                                <Box sx={BaseNavigationStyles.pagesContainer}>
                                    <ProjectStudyPage />
                                </Box>
                            </ProtectedProjectRoute>
                        }
                    />
                    <Route
                        path="/projects/:projectId/extraction/annotations"
                        element={
                            <ProtectedProjectRoute errorMessage="You do not have access to this page">
                                <Box sx={BaseNavigationStyles.pagesContainer}>
                                    <ManagedEditLockProvider part="annotation" area="annotation" showNotice>
                                        <AnnotationsPage />
                                    </ManagedEditLockProvider>
                                </Box>
                            </ProtectedProjectRoute>
                        }
                    />
                    <Route
                        path="/projects/:projectId/meta-analyses/:metaAnalysisId"
                        element={
                            <ProtectedMetaAnalysisRoute errorMessage="You do not have access to this meta-analysis">
                                <Box sx={BaseNavigationStyles.pagesContainer}>
                                    <MetaAnalysisPage />
                                </Box>
                            </ProtectedMetaAnalysisRoute>
                        }
                    />
                    <Route
                        path="/base-studies"
                        element={
                            <Box sx={BaseNavigationStyles.pagesContainer}>
                                <StudiesPage />
                            </Box>
                        }
                    />
                    {['/base-studies/:baseStudyId', '/base-studies/:baseStudyId/:studyVersionId'].map((path) => (
                        <Route
                            key={path}
                            path={path}
                            element={
                                <Box sx={BaseNavigationStyles.pagesContainer}>
                                    <BaseStudyPage />
                                </Box>
                            }
                        />
                    ))}
                    <Route
                        path="/meta-analyses"
                        element={
                            <Box sx={BaseNavigationStyles.pagesContainer}>
                                <MetaAnalysesPage />
                            </Box>
                        }
                    />
                    <Route
                        path="/meta-analyses/:metaAnalysisId"
                        element={
                            <ProtectedMetaAnalysisRoute errorMessage="You do not have access to this meta-analysis">
                                <Box sx={BaseNavigationStyles.pagesContainer}>
                                    <MetaAnalysisPage />
                                </Box>
                            </ProtectedMetaAnalysisRoute>
                        }
                    />
                    <Route
                        path="/user-profile"
                        element={
                            <ProtectedRoute errorMessage="Please log in to view your user profile">
                                <Box sx={BaseNavigationStyles.pagesContainer}>
                                    <UserProfilePage />
                                </Box>
                            </ProtectedRoute>
                        }
                    />
                    <Route path="/help" element={<HelpPage />} />
                    <Route path="/synthesizer" element={<SynthesizerPage />} />
                    <Route
                        path="/forbidden"
                        element={
                            <Box sx={BaseNavigationStyles.pagesContainer}>
                                <ForbiddenPage />
                            </Box>
                        }
                    />
                    <Route
                        path="/termsandconditions"
                        element={
                            <Box sx={BaseNavigationStyles.pagesContainer}>
                                <TermsAndConditions />
                            </Box>
                        }
                    />

                    <Route
                        path="*"
                        element={
                            <Box sx={BaseNavigationStyles.pagesContainer}>
                                <NotFoundPage />
                            </Box>
                        }
                    />
                </Routes>
            </Suspense>
        </ErrorBoundary>
    );
};

export default BaseNavigation;
