import { useAuth0 } from '@auth0/auth0-react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import useUserCanEdit from 'hooks/useUserCanEdit';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { useProjectOrigin } from 'stores/projects/ProjectStore';
import { Mock } from 'vitest';
import { SynthesizerEditLockProvider } from './SynthesizerEditLock';

vi.mock('@auth0/auth0-react');
vi.mock('stores/projects/ProjectStore');

const OWNER = 'owner-sub';

const EditButton = () => {
    const canEdit = useUserCanEdit(OWNER);
    return <button disabled={!canEdit}>edit</button>;
};

const renderInProject = (ui: React.ReactNode) =>
    render(
        <MemoryRouter initialEntries={['/projects/abc/curation']}>
            <Routes>
                <Route path="/projects/:projectId/curation" element={ui} />
            </Routes>
        </MemoryRouter>
    );

describe('SynthesizerEditLock', () => {
    beforeEach(() => {
        sessionStorage.clear();
        (useAuth0 as Mock).mockReturnValue({ isAuthenticated: true, user: { sub: OWNER } });
    });

    it('leaves a project made in Compose editable, with no notice', () => {
        (useProjectOrigin as Mock).mockReturnValue(undefined);
        renderInProject(
            <SynthesizerEditLockProvider area="curation">
                <EditButton />
            </SynthesizerEditLockProvider>
        );

        expect(screen.getByRole('button', { name: 'edit' })).toBeEnabled();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('makes a Synthesizer project read-only for its owner until they choose to edit, and remembers it', async () => {
        (useProjectOrigin as Mock).mockReturnValue({ source: 'synthesizer' });
        const { unmount } = renderInProject(
            <SynthesizerEditLockProvider area="curation">
                <EditButton />
            </SynthesizerEditLockProvider>
        );

        expect(screen.getByRole('button', { name: 'edit' })).toBeDisabled();
        expect(screen.getByRole('alert')).toHaveTextContent('Synthesizer made this curation');

        await userEvent.click(screen.getByRole('button', { name: 'Edit here anyway' }));
        expect(screen.getByRole('button', { name: 'edit' })).toBeEnabled();
        expect(screen.getByRole('alert')).toHaveTextContent('The next push from Synthesizer will replace');

        // Another page of the same project, in the same browser session, stays unlocked.
        unmount();
        renderInProject(
            <SynthesizerEditLockProvider area="extraction">
                <EditButton />
            </SynthesizerEditLockProvider>
        );
        expect(screen.getByRole('button', { name: 'edit' })).toBeEnabled();

        await userEvent.click(screen.getByRole('button', { name: 'Make read-only' }));
        expect(screen.getByRole('button', { name: 'edit' })).toBeDisabled();
    });

    it('blocks an editing-only page whole while locked', () => {
        (useProjectOrigin as Mock).mockReturnValue({ source: 'synthesizer' });
        renderInProject(
            <SynthesizerEditLockProvider area="study" inertWhenLocked>
                <input aria-label="field" />
            </SynthesizerEditLockProvider>
        );

        expect(screen.getByLabelText('field').closest('[inert]')).not.toBeNull();
    });
});
