import { vi } from 'vitest';
import { useAuth0 } from '@auth0/auth0-react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useNavigate } from 'react-router-dom';
import NavDrawer from './NavDrawer';

vi.mock('@auth0/auth0-react');
vi.mock('react-router-dom');

const signIn = (isAuthenticated: boolean) => {
    vi.mocked(useAuth0).mockReturnValue({ ...vi.mocked(useAuth0)(), isAuthenticated });
};

const expectComingSoon = (name: RegExp) => {
    const item = screen.getByRole('button', { name });
    expect(item).toHaveAttribute('aria-disabled', 'true');
    expect(item).toHaveTextContent('Coming soon');
};

describe('NavDrawer component', () => {
    const mockOnLogin = vi.fn();
    const mockOnLogout = vi.fn();

    const openDrawer = async () => {
        render(<NavDrawer onLogin={mockOnLogin} onLogout={mockOnLogout} />);
        await userEvent.click(screen.getByTestId('MenuIcon'));
    };

    beforeEach(() => {
        vi.clearAllMocks();
        signIn(false);
    });

    it('should open the drawer', async () => {
        await openDrawer();

        expect(screen.getByRole('presentation')).toBeInTheDocument();
    });

    it('mirrors the navbar: explore, compose, data stories, team, help, then sign in', async () => {
        await openDrawer();

        const labels = screen.getAllByRole('button').map((button) => button.textContent);
        expect(labels).toEqual([
            'EXPLORE',
            'COMPOSE',
            'DATA STORIESComing soon',
            'TEAMComing soon',
            'Help',
            'SIGN IN/SIGN UP',
        ]);
    });

    it('no longer offers new project or my projects at the top level', async () => {
        signIn(true);
        await openDrawer();

        expect(screen.queryByRole('button', { name: /new project/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /my projects/i })).not.toBeInTheDocument();
    });

    it('expands explore into studies, with decode and location search coming soon', async () => {
        await openDrawer();

        await userEvent.click(screen.getByRole('button', { name: 'EXPLORE' }));

        expectComingSoon(/decode/i);
        expectComingSoon(/location search/i);
        expect(screen.queryByText(/meta-analyses/i)).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'STUDIES' }));
        expect(useNavigate()).toHaveBeenCalledWith('/base-studies');
    });

    it('expands compose into my projects, with my meta-analyses coming soon, when signed in', async () => {
        signIn(true);
        await openDrawer();

        await userEvent.click(screen.getByRole('button', { name: 'COMPOSE' }));

        expectComingSoon(/my meta-analyses/i);
        await userEvent.click(screen.getByRole('button', { name: 'MY PROJECTS' }));
        expect(useNavigate()).toHaveBeenCalledWith('/projects');
    });

    it('shows compose like the other top-level rows when signed out, without an expand arrow', async () => {
        await openDrawer();

        const compose = screen.getByRole('button', { name: 'COMPOSE' });
        const helpLabel = within(screen.getByRole('button', { name: 'Help' })).getByText('Help');

        expect(within(compose).queryByTestId('KeyboardArrowDownOutlinedIcon')).not.toBeInTheDocument();
        expect(within(compose).getByText('COMPOSE').className).toBe(helpLabel.className);
    });

    it('starts login instead of expanding compose when signed out', async () => {
        await openDrawer();

        await userEvent.click(screen.getByRole('button', { name: 'COMPOSE' }));

        expect(mockOnLogin).toHaveBeenCalled();
        expect(screen.queryByRole('button', { name: 'MY PROJECTS' })).not.toBeInTheDocument();
    });

    it('marks data stories and team as coming soon', async () => {
        await openDrawer();

        expectComingSoon(/data stories/i);
        expectComingSoon(/team/i);
    });

    it('expands help into get help', async () => {
        await openDrawer();

        await userEvent.click(screen.getByRole('button', { name: 'Help' }));
        await userEvent.click(screen.getByRole('button', { name: 'Get Help' }));

        expect(useNavigate()).toHaveBeenCalledWith('/help');
    });

    it('should login', async () => {
        await openDrawer();

        await userEvent.click(screen.getByText('SIGN IN/SIGN UP'));

        expect(mockOnLogin).toHaveBeenCalled();
    });

    it('should logout', async () => {
        signIn(true);
        await openDrawer();

        await userEvent.click(screen.getByText('LOGOUT'));

        expect(mockOnLogout).toHaveBeenCalled();
    });
});
