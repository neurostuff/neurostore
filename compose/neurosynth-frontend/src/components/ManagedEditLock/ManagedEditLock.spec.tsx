import { useAuth0 } from '@auth0/auth0-react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import useUserCanEdit from 'hooks/useUserCanEdit';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { useProjectManaged, useProjectOrigin } from 'stores/projects/ProjectStore';
import { Mock } from 'vitest';
import { ManagedEditLockProvider } from './ManagedEditLock';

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

describe('ManagedEditLock', () => {
    beforeEach(() => {
        sessionStorage.clear();
        (useAuth0 as Mock).mockReturnValue({ isAuthenticated: true, user: { sub: OWNER } });
        (useProjectManaged as Mock).mockReturnValue(undefined);
    });

    it('leaves a project made in Compose editable, with no notice', () => {
        (useProjectOrigin as Mock).mockReturnValue(undefined);
        renderInProject(
            <ManagedEditLockProvider part="curation" area="curation" showNotice>
                <EditButton />
            </ManagedEditLockProvider>
        );

        expect(screen.getByRole('button', { name: 'edit' })).toBeEnabled();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('makes the parts a tool manages read-only for the owner until they choose to edit, and remembers it', async () => {
        (useProjectManaged as Mock).mockReturnValue({
            by: 'synthesizer',
            parts: ['curation', 'studyset', 'annotation'],
        });
        const { unmount } = renderInProject(
            <ManagedEditLockProvider part="curation" area="curation" showNotice>
                <EditButton />
            </ManagedEditLockProvider>
        );

        expect(screen.getByRole('button', { name: 'edit' })).toBeDisabled();
        expect(screen.getByRole('alert')).toHaveTextContent('Synthesizer manages this curation');

        await userEvent.click(screen.getByRole('button', { name: 'Edit here anyway' }));
        expect(screen.getByRole('button', { name: 'edit' })).toBeEnabled();
        expect(screen.getByRole('alert')).toHaveTextContent('The next push from Synthesizer will overwrite');

        unmount();
        renderInProject(
            <ManagedEditLockProvider part="studyset" area="extraction" showNotice>
                <EditButton />
            </ManagedEditLockProvider>
        );
        expect(screen.getByRole('button', { name: 'edit' })).toBeEnabled();

        await userEvent.click(screen.getByRole('button', { name: 'Make read-only' }));
        expect(screen.getByRole('button', { name: 'edit' })).toBeDisabled();
    });

    it('leaves a part the tool does not manage editable', () => {
        (useProjectManaged as Mock).mockReturnValue({ by: 'some-tool', parts: ['curation'] });
        renderInProject(
            <ManagedEditLockProvider part="annotation" area="annotation" showNotice>
                <EditButton />
            </ManagedEditLockProvider>
        );

        expect(screen.getByRole('button', { name: 'edit' })).toBeEnabled();
    });

    it('names an unknown tool as it declared itself', () => {
        (useProjectManaged as Mock).mockReturnValue({ by: 'my-pipeline', parts: ['curation'] });
        renderInProject(
            <ManagedEditLockProvider part="curation" area="curation" showNotice>
                <EditButton />
            </ManagedEditLockProvider>
        );

        expect(screen.getByRole('alert')).toHaveTextContent('my-pipeline manages this curation');
    });

    it('locks a Synthesizer project pushed before provenance.managed existed', () => {
        (useProjectOrigin as Mock).mockReturnValue({ source: 'synthesizer' });
        renderInProject(
            <ManagedEditLockProvider part="annotation" area="annotation" showNotice>
                <EditButton />
            </ManagedEditLockProvider>
        );

        expect(screen.getByRole('button', { name: 'edit' })).toBeDisabled();
    });

    it('blocks an editing-only page whole while locked', () => {
        (useProjectOrigin as Mock).mockReturnValue({ source: 'synthesizer' });
        renderInProject(
            <ManagedEditLockProvider part="studyset" area="study" showNotice inertWhenLocked>
                <input aria-label="field" />
            </ManagedEditLockProvider>
        );

        expect(screen.getByLabelText('field').closest('[inert]')).not.toBeNull();
    });

    describe('a tool that keeps edits', () => {
        beforeEach(() => {
            (useProjectManaged as Mock).mockReturnValue({
                by: 'synthesizer',
                parts: ['curation', 'studyset', 'annotation'],
                keeps: 'edits',
            });
        });

        it('leaves its parts editable and says the edits are kept and learned from', () => {
            renderInProject(
                <ManagedEditLockProvider part="curation" area="curation" showNotice>
                    <EditButton />
                </ManagedEditLockProvider>
            );

            expect(screen.getByRole('button', { name: 'edit' })).toBeEnabled();
            expect(screen.getByRole('alert')).toHaveTextContent(
                'Synthesizer made this curation. Synthesizer keeps your edits here when it pushes again. Synthesizer can use them to suggest criteria changes.'
            );
            expect(screen.queryByRole('button', { name: /read-only|anyway/ })).not.toBeInTheDocument();
        });

        it('does not promise to learn from studyset edits', () => {
            renderInProject(
                <ManagedEditLockProvider part="studyset" area="study" showNotice inertWhenLocked>
                    <EditButton />
                </ManagedEditLockProvider>
            );

            expect(screen.getByRole('button', { name: 'edit' })).toBeEnabled();
            expect(screen.getByRole('alert')).toHaveTextContent(
                'Synthesizer keeps your edits here when it pushes again.'
            );
            expect(screen.getByRole('alert')).not.toHaveTextContent('criteria');
        });

        it('still leaves alone a part it does not manage', () => {
            (useProjectManaged as Mock).mockReturnValue({ by: 'synthesizer', parts: ['curation'], keeps: 'edits' });
            renderInProject(
                <ManagedEditLockProvider part="annotation" area="annotation" showNotice>
                    <EditButton />
                </ManagedEditLockProvider>
            );

            expect(screen.getByRole('button', { name: 'edit' })).toBeEnabled();
            expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        });
    });
});
