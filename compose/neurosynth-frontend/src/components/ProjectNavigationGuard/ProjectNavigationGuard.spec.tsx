import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryRouter, Link, RouterProvider } from 'react-router-dom';
import ProjectNavigationGuard from 'components/ProjectNavigationGuard/ProjectNavigationGuard';
import { useProjectStore } from 'stores/projects/ProjectStore';
import { disposeAllProjectSaveQueues, peekProjectSaveQueue } from 'stores/projects/ProjectStore.saveQueue';

const { projectsIdGet, projectsIdPut } = vi.hoisted(() => ({ projectsIdGet: vi.fn(), projectsIdPut: vi.fn() }));
vi.mock('api/api.config', () => ({
    default: { NeurosynthServices: { ProjectsService: { projectsIdGet, projectsIdPut } } },
}));
vi.mock('@sentry/react', () => ({ captureException: vi.fn() }));

const T0 = '2026-12-04T10:00:00Z';
const T1 = '2026-12-04T10:00:05Z';

const renderGuard = () => {
    const router = createMemoryRouter(
        [
            {
                path: '*',
                element: (
                    <>
                        <Link to="/projects">leave</Link>
                        <Link to="/projects/p1/extraction">within</Link>
                        <ProjectNavigationGuard />
                    </>
                ),
            },
        ],
        { initialEntries: ['/projects/p1/curation'] }
    );
    render(<RouterProvider router={router} />);
    return router;
};

describe('ProjectNavigationGuard', () => {
    beforeEach(() => {
        disposeAllProjectSaveQueues();
        projectsIdGet.mockReset().mockResolvedValue({ data: { updated_at: T0 } });
        projectsIdPut.mockReset().mockResolvedValue({ data: { id: 'p1', updated_at: T1 } });
        useProjectStore.getState().clearProjectStore();
        useProjectStore.getState().initProjectStore({ id: 'p1', name: 'start', updated_at: T0 } as never);
    });

    afterEach(() => {
        disposeAllProjectSaveQueues();
    });

    it('lets the user leave straight away when nothing is unsent', async () => {
        const router = renderGuard();
        await userEvent.click(screen.getByText('leave'));
        expect(router.state.location.pathname).toBe('/projects');
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('does not interrupt moves within the project', async () => {
        const router = renderGuard();
        act(() => useProjectStore.getState().updateProjectName('edited'));
        await userEvent.click(screen.getByText('within'));
        expect(router.state.location.pathname).toBe('/projects/p1/extraction');
        expect(projectsIdPut).not.toHaveBeenCalled();
    });

    it('saves first, then leaves', async () => {
        const router = renderGuard();
        act(() => useProjectStore.getState().updateProjectName('edited'));
        await userEvent.click(screen.getByText('leave'));

        await waitFor(() => expect(router.state.location.pathname).toBe('/projects'));
        expect(projectsIdPut).toHaveBeenCalledTimes(1);
        expect(projectsIdPut.mock.calls[0][2]).toMatchObject({ name: 'edited' });
    });

    it('stays, keeps the edit, and offers to try again when the save fails', async () => {
        projectsIdPut.mockRejectedValue(Object.assign(new Error('x'), { response: { status: 422, data: {} } }));
        const router = renderGuard();
        act(() => useProjectStore.getState().updateProjectName('edited'));
        await userEvent.click(screen.getByText('leave'));

        expect(await screen.findByText('Your changes could not be saved')).toBeTruthy();
        expect(screen.getByText(/We tried several times but could not save them/)).toBeTruthy();
        expect(screen.queryByText(/changed somewhere else/)).toBeNull();
        expect(router.state.location.pathname).toBe('/projects/p1/curation');
        expect(peekProjectSaveQueue('p1')?.getSnapshot().pendingCount).toBe(1);

        // the server recovers, and the user tries again
        projectsIdPut.mockResolvedValue({ data: { id: 'p1', updated_at: T1 } });
        await userEvent.click(screen.getByText('Try again'));
        await waitFor(() => expect(router.state.location.pathname).toBe('/projects'));
    });

    it('cancels the navigation when the user chooses to stay', async () => {
        projectsIdPut.mockRejectedValue(Object.assign(new Error('x'), { response: { status: 422, data: {} } }));
        const router = renderGuard();
        act(() => useProjectStore.getState().updateProjectName('edited'));
        await userEvent.click(screen.getByText('leave'));
        await userEvent.click(await screen.findByText('Stay on this page'));

        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        expect(router.state.location.pathname).toBe('/projects/p1/curation');
    });

    it('offers only Stay when the project is out of sync', async () => {
        projectsIdGet.mockResolvedValue({ data: { updated_at: T1 } });
        renderGuard();
        act(() => useProjectStore.getState().updateProjectName('edited'));
        await userEvent.click(screen.getByText('leave'));

        expect(await screen.findByText(/changed somewhere else/)).toBeTruthy();
        expect(screen.getByText('Your changes could not be saved')).toBeTruthy();
        expect(screen.queryByText(/We tried several times/)).toBeNull();
        expect(screen.queryByText('Try again')).toBeNull();
        expect(screen.getByText('Stay on this page')).toBeTruthy();
    });

    it('shows a saving message, with no buttons, while the save is sent', async () => {
        let resolvePut!: (v: unknown) => void;
        projectsIdPut.mockReturnValueOnce(new Promise((r) => (resolvePut = r)));
        const router = renderGuard();
        act(() => useProjectStore.getState().updateProjectName('edited'));
        await userEvent.click(screen.getByText('leave'));

        expect(await screen.findByText('Saving your changes')).toBeTruthy();
        expect(screen.getByText('Please wait, we will take you there as soon as they are saved.')).toBeTruthy();
        expect(screen.queryByText('Stay on this page')).toBeNull();
        expect(screen.queryByText('Try again')).toBeNull();
        expect(router.state.location.pathname).toBe('/projects/p1/curation');

        await act(async () => resolvePut({ data: { id: 'p1', updated_at: T1 } }));
        await waitFor(() => expect(router.state.location.pathname).toBe('/projects'));
    });

    it('says it is trying again while a failed save waits to retry', async () => {
        projectsIdPut
            .mockRejectedValueOnce(Object.assign(new Error('x'), { response: { status: 500, data: {} } }))
            .mockReturnValueOnce(new Promise(() => undefined));
        renderGuard();
        act(() => useProjectStore.getState().updateProjectName('edited'));
        await userEvent.click(screen.getByText('leave'));

        expect(await screen.findByText('There was a problem saving. Trying again…')).toBeTruthy();
        expect(screen.getByText('Saving your changes')).toBeTruthy();
        expect(screen.queryByText('Stay on this page')).toBeNull();
    });
});
