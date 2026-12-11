import { Mock, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { clearUnloadHandlers } from 'helpers/BeforeUnload.helpers';
import { useCreateProject } from 'hooks';
import { useNavigate } from 'react-router-dom';
import CreateProjectButton from './CreateProjectButton';

const { mockMutate, mockProjectsSearchHelper } = vi.hoisted(() => ({
    mockMutate: vi.fn(),
    mockProjectsSearchHelper: vi.fn(),
}));

vi.mock('@auth0/auth0-react');
vi.mock('react-router-dom');
vi.mock('hooks');
vi.mock('hooks/projects/useGetProjects', async (importOriginal) => ({
    ...(await importOriginal<typeof import('hooks/projects/useGetProjects')>()),
    projectsSearchHelper: mockProjectsSearchHelper,
}));
vi.mock('components/Dialogs/ConfirmationDialog');

describe('CreateProjectButton', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        clearUnloadHandlers();
        mockProjectsSearchHelper.mockResolvedValue({ data: { results: [] } });
        mockMutate.mockImplementation((_project, options) => {
            options?.onSuccess?.({ data: { id: 'new-project-id' } });
        });
        (useCreateProject as Mock).mockReturnValue({ isPending: false, isError: false, mutate: mockMutate });
    });

    it('creates a CBMA project and opens it', async () => {
        render(<CreateProjectButton />);

        await userEvent.click(screen.getByRole('button', { name: 'NEW PROJECT' }));
        await userEvent.click(screen.getByRole('button', { name: 'Create new project' }));

        await waitFor(() => {
            expect(mockMutate).toHaveBeenCalledWith(
                expect.objectContaining({ name: 'Untitled CBMA' }),
                expect.objectContaining({ onSuccess: expect.any(Function) })
            );
        });
        expect(useNavigate()).toHaveBeenCalledWith('/projects/new-project-id');
    });

    it('creates an IBMA project when IBMA is chosen', async () => {
        render(<CreateProjectButton />);

        await userEvent.click(screen.getByRole('button', { name: 'NEW PROJECT' }));
        await userEvent.click(screen.getByRole('button', { name: /IBMA BETA/i }));
        await userEvent.click(screen.getByRole('button', { name: 'Create new project' }));

        await waitFor(() => {
            expect(mockMutate).toHaveBeenCalledWith(
                expect.objectContaining({ name: 'Untitled IBMA' }),
                expect.objectContaining({ onSuccess: expect.any(Function) })
            );
        });
        expect(useNavigate()).toHaveBeenCalledWith('/projects/new-project-id');
    });
});
