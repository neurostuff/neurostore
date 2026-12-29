import { useAuth0 } from '@auth0/auth0-react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useNavigate } from 'react-router-dom';
import { vi } from 'vitest';
import HubSections from './HubSections';

const { authenticate, createProjectFlow } = vi.hoisted(() => ({
    authenticate: { handleLogin: vi.fn() },
    createProjectFlow: { startCreateProject: vi.fn(), isCreating: false },
}));

vi.mock('@auth0/auth0-react');
vi.mock('react-router-dom');
vi.mock('hooks/useAuthenticate', () => ({ default: () => authenticate }));
vi.mock('components/Buttons/useCreateProjectFlow', () => ({
    default: () => ({ ...createProjectFlow, dialogs: null }),
}));

const PASTEL_TINTS = ['rgb(142, 214, 255)', 'rgb(255, 194, 122)', 'rgb(255, 159, 184)', 'rgb(208, 184, 255)'];

const parseRgb = (color: string) => (color.match(/\d+(\.\d+)?/g) || []).slice(0, 3).map(Number);

const luminance = (rgb: number[]) => {
    const [r, g, b] = rgb.map((value) => {
        const channel = value / 255;
        return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrastWithWhite = (color: string) => 1.05 / (luminance(parseRgb(color)) + 0.05);

const iconColors = () =>
    screen.getAllByRole('button').map((tile) => getComputedStyle(tile.querySelector('svg')!.parentElement!).color);

const sectionBorderColors = () =>
    ['Explore', 'Create a meta-analysis'].map(
        (title) =>
            getComputedStyle(screen.getAllByText(title).find((element) => !element.closest('button'))!)
                .borderBottomColor
    );

describe('HubSections', () => {
    it('gives icons and section borders at least 3:1 contrast on the light tone', () => {
        render(<HubSections tone="light" />);

        [...iconColors(), ...sectionBorderColors()].forEach((color) => {
            expect(contrastWithWhite(color)).toBeGreaterThanOrEqual(3);
        });
    });

    it('keeps the pastel tints on the dark tone', () => {
        render(<HubSections tone="dark" />);

        [...iconColors(), ...sectionBorderColors()].forEach((color) => {
            expect(PASTEL_TINTS).toContain(color);
        });
    });

    describe('Compose it yourself', () => {
        const signIn = (isAuthenticated: boolean) => {
            vi.mocked(useAuth0).mockReturnValue({ ...vi.mocked(useAuth0)(), isAuthenticated });
        };
        const composeTile = () => screen.getByRole('button', { name: /compose it yourself/i });

        beforeEach(() => {
            vi.clearAllMocks();
            createProjectFlow.isCreating = false;
        });

        afterAll(() => {
            signIn(false);
        });

        it('says it starts a new project, and starts one for a signed-in user', async () => {
            signIn(true);
            render(<HubSections tone="light" />);

            expect(composeTile()).toHaveTextContent('Start a new project');
            await userEvent.click(composeTile());

            expect(createProjectFlow.startCreateProject).toHaveBeenCalled();
            expect(useNavigate()).not.toHaveBeenCalled();
        });

        it('asks a signed-out visitor to sign in before starting a project', async () => {
            signIn(false);
            render(<HubSections tone="dark" />);

            await userEvent.click(composeTile());

            expect(authenticate.handleLogin).toHaveBeenCalled();
            expect(createProjectFlow.startCreateProject).not.toHaveBeenCalled();
        });

        it('is busy, and says so, while the project is created', () => {
            signIn(true);
            createProjectFlow.isCreating = true;
            render(<HubSections tone="light" />);

            expect(composeTile()).toBeDisabled();
            expect(composeTile()).toHaveAttribute('aria-busy', 'true');
            expect(composeTile()).toHaveTextContent('Creating your project…');
        });
    });
});
