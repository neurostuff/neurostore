import { vi } from 'vitest';
import { useAuth0 } from '@auth0/auth0-react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useNavigate } from 'react-router-dom';
import NavToolbar from './NavToolbar';

vi.mock('@auth0/auth0-react');
vi.mock('hooks');
vi.mock('react-router-dom');

const signIn = (isAuthenticated: boolean) => {
    vi.mocked(useAuth0).mockReturnValue({ ...vi.mocked(useAuth0)(), isAuthenticated });
};

const expectComingSoonTooltip = async (label: string) => {
    const button = screen.getByRole('button', { name: label });
    expect(button).toBeDisabled();
    await userEvent.hover(button.parentElement as HTMLElement);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Coming soon');
};

const expectComingSoonMenuItem = (name: RegExp) => {
    const item = within(screen.getByRole('menu')).getByRole('button', { name });
    expect(item).toHaveAttribute('aria-disabled', 'true');
    expect(item).toHaveTextContent('Coming soon');
};

describe('NavToolbar Component', () => {
    const mockLogin = vi.fn();
    const mockLogout = vi.fn();

    beforeEach(() => {
        vi.clearAllMocks();
        signIn(false);
    });

    it('lays out explore, compose, data stories, team, help and sign in from left to right', () => {
        render(<NavToolbar onLogin={mockLogin} onLogout={mockLogout} />);

        const labels = screen
            .getAllByRole('button')
            .map((button) => button.getAttribute('aria-label') || button.textContent);
        expect(labels).toEqual([
            'explore',
            'Open explore menu',
            'compose',
            'data stories',
            'team',
            'help',
            'Sign In/Sign Up',
        ]);
    });

    it('shows the avatar instead of sign in when signed in', () => {
        signIn(true);
        render(<NavToolbar onLogin={mockLogin} onLogout={mockLogout} />);

        expect(screen.getByTestId('PersonIcon')).toBeInTheDocument();
        expect(screen.queryByText('Sign In/Sign Up')).not.toBeInTheDocument();
    });

    it('no longer offers new project or my projects in the bar', () => {
        signIn(true);
        render(<NavToolbar onLogin={mockLogin} onLogout={mockLogout} />);

        expect(screen.queryByRole('button', { name: /new project/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /my projects/i })).not.toBeInTheDocument();
    });

    it('disables the main explore button until the explore page exists', async () => {
        render(<NavToolbar onLogin={mockLogin} onLogout={mockLogout} />);

        await expectComingSoonTooltip('explore');
    });

    it('opens the explore menu from its arrow, with studies live and decode and location search coming soon', async () => {
        render(<NavToolbar onLogin={mockLogin} onLogout={mockLogout} />);

        await userEvent.click(screen.getByRole('button', { name: 'Open explore menu' }));

        expectComingSoonMenuItem(/decode/i);
        expectComingSoonMenuItem(/location search/i);
        expect(within(screen.getByRole('menu')).queryByText(/meta-analyses/i)).not.toBeInTheDocument();

        await userEvent.click(screen.getByRole('button', { name: 'Studies' }));
        expect(useNavigate()).toHaveBeenCalledWith('/base-studies');
    });

    it('opens the compose menu for a signed-in user, with my meta-analyses coming soon', async () => {
        signIn(true);
        render(<NavToolbar onLogin={mockLogin} onLogout={mockLogout} />);

        await userEvent.click(screen.getByRole('button', { name: 'compose' }));

        expectComingSoonMenuItem(/my meta-analyses/i);
        await userEvent.click(screen.getByRole('button', { name: 'My projects' }));
        expect(useNavigate()).toHaveBeenCalledWith('/projects');
    });

    it('starts login instead of opening the compose menu when signed out', async () => {
        render(<NavToolbar onLogin={mockLogin} onLogout={mockLogout} />);

        await userEvent.click(screen.getByRole('button', { name: 'compose' }));

        expect(mockLogin).toHaveBeenCalled();
        expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    });

    it('dims data stories until it exists', async () => {
        render(<NavToolbar onLogin={mockLogin} onLogout={mockLogout} />);

        await expectComingSoonTooltip('data stories');
    });

    it('dims team until it exists', async () => {
        render(<NavToolbar onLogin={mockLogin} onLogout={mockLogout} />);

        await expectComingSoonTooltip('team');
    });

    it('keeps the help menu', async () => {
        render(<NavToolbar onLogin={mockLogin} onLogout={mockLogout} />);

        await userEvent.click(screen.getByRole('button', { name: 'help' }));
        await userEvent.click(screen.getByRole('button', { name: 'Get Help' }));

        expect(useNavigate()).toHaveBeenCalledWith('/help');
    });

    it('should login', async () => {
        render(<NavToolbar onLogin={mockLogin} onLogout={mockLogout} />);

        await userEvent.click(screen.getByText('Sign In/Sign Up'));
        expect(mockLogin).toHaveBeenCalled();
    });

    it('should logout', async () => {
        signIn(true);
        render(<NavToolbar onLogin={mockLogin} onLogout={mockLogout} />);

        await userEvent.click(screen.getByTestId('PersonIcon'));
        await userEvent.click(screen.getByText('Logout'));
        expect(mockLogout).toHaveBeenCalled();
    });
});
