import { useAuth0 } from '@auth0/auth0-react';
import LandingPage from 'pages/LandingPage/LandingPage';
import PersonalHub from 'pages/PersonalHub/PersonalHub';

const HomePage = () => {
    const { isAuthenticated, isLoading } = useAuth0();

    if (isAuthenticated && !isLoading) return <PersonalHub />;
    return <LandingPage />;
};

export default HomePage;
