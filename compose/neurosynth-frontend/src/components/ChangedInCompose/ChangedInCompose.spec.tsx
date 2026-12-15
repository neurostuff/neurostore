import { useAuth0 } from '@auth0/auth0-react';
import { render, screen } from '@testing-library/react';
import { IStandingEdit } from 'hooks/decisionEdits/decisionEdits.standing';
import { Mock, vi } from 'vitest';
import ChangedInCompose from './ChangedInCompose';

vi.mock('@auth0/auth0-react');

const edit: IStandingEdit = {
    kind: 'study',
    item: { stub_id: 's1', pmid: '111' },
    from: { column_id: 'c1', column: 'Screening', exclusion_tag_id: 't1', exclusion: 'Not fMRI' },
    to: { column_id: 'c2', column: 'Included', exclusion_tag_id: null, exclusion: null },
    at: '2026-12-15T12:00:00Z',
    userId: 'me',
};

describe('ChangedInCompose', () => {
    it('says the owner’s own change was theirs, with what it changed', () => {
        (useAuth0 as Mock).mockReturnValue({ user: { sub: 'me' } });
        render(<ChangedInCompose edit={edit} />);

        const label = screen.getByTestId('changed-in-compose');
        expect(label).toHaveTextContent(/^Changed in Compose by you on .+: Screening, excluded: Not fMRI → Included$/);
    });

    it('names the owner when someone else (an admin) reads it', () => {
        (useAuth0 as Mock).mockReturnValue({ user: { sub: 'admin' } });
        render(<ChangedInCompose edit={{ ...edit, userId: null }} />);

        expect(screen.getByTestId('changed-in-compose')).toHaveTextContent('Changed in Compose by the owner on');
    });
});
