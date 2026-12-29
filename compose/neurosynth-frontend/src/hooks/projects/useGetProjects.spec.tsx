import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import API from 'api/api.config';
import type { ReactNode } from 'react';
import { vi } from 'vitest';
import useGetProjects, { ProjectSearchCriteria } from './useGetProjects';

vi.mock('api/api.config', () => ({
    default: { NeurosynthServices: { ProjectsService: { projectsGet: vi.fn() } } },
}));

describe('useGetProjects', () => {
    let queryClient: QueryClient;

    const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    beforeEach(() => {
        vi.clearAllMocks();
        queryClient = new QueryClient();
        vi.mocked(API.NeurosynthServices.ProjectsService.projectsGet).mockResolvedValue({
            data: { results: [{ id: 'p1' }] },
        } as never);
    });

    afterEach(() => {
        queryClient.clear();
    });

    it('requests nothing while disabled', () => {
        renderHook(() => useGetProjects(new ProjectSearchCriteria(), undefined, false), { wrapper });

        expect(API.NeurosynthServices.ProjectsService.projectsGet).not.toHaveBeenCalled();
    });

    it("requests the user's projects when enabled", async () => {
        const { result } = renderHook(() => useGetProjects(new ProjectSearchCriteria(), 'github|user-1', true), {
            wrapper,
        });

        await waitFor(() => expect(result.current.data).toEqual([{ id: 'p1' }]));
        expect(vi.mocked(API.NeurosynthServices.ProjectsService.projectsGet).mock.calls[0][7]).toBe('github|user-1');
    });
});
