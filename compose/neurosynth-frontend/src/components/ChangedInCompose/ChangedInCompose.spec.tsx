import { useAuth0 } from '@auth0/auth0-react';
import { render, screen } from '@testing-library/react';
import { IDecisionEdit } from 'hooks/decisionEdits/decisionEdits.helpers';
import { Mock, vi } from 'vitest';
import ChangedInCompose from './ChangedInCompose';

vi.mock('@auth0/auth0-react');

const from = { column_id: 'c1', column: 'Screening', exclusion_tag_id: 't1', exclusion: 'Not fMRI' };
const to = { column_id: 'c2', column: 'Included', exclusion_tag_id: null, exclusion: null };
const record: IDecisionEdit = {
    id: 1,
    project_id: 'p1',
    kind: 'study',
    item: { stub_id: 's1', pmid: '111' },
    before: from,
    after: to,
    created_at: '2026-12-15T12:00:00Z',
    user_id: 'me',
    username: 'me-the-owner',
    channel: 'browser',
};

describe('ChangedInCompose', () => {
    beforeEach(() => {
        (useAuth0 as Mock).mockReturnValue({ user: { sub: 'me' } });
    });

    it('marks the owner’s own override with "Overridden by you" and date', () => {
        render(<ChangedInCompose kind="study" from={from} to={to} record={record} />);

        expect(screen.getByTestId('changed-in-compose')).toHaveTextContent(/^Overridden by you · Dec 15$/);
    });

    it('names a collaborator or admin by their username', () => {
        render(
            <ChangedInCompose
                kind="study"
                from={from}
                to={to}
                record={{ ...record, user_id: null, username: 'admin1' }}
            />
        );

        expect(screen.getByTestId('changed-in-compose')).toHaveTextContent(/^Overridden by admin1 · Dec 15$/);
    });

    it('shows plain "Overridden" when nobody recorded who made the change', () => {
        render(<ChangedInCompose kind="analysis" from={{ included: true }} to={{ included: false }} />);

        expect(screen.getByTestId('changed-in-compose')).toHaveTextContent(/^Overridden$/);
    });

    it('says when an agent made the override, and for whom', () => {
        render(
            <ChangedInCompose
                kind="study"
                from="excluded (E1)"
                to={to}
                record={{ ...record, channel: 'on-behalf-of' }}
            />
        );

        expect(screen.getByTestId('changed-in-compose')).toHaveTextContent(/^Overridden by an agent for you · Dec 15$/);
    });

    it('shows plain "Overridden" to someone who cannot read the edit records', () => {
        render(
            <ChangedInCompose
                kind="analysis"
                from="included"
                to={{ included: false }}
                record={record}
                recordsReadable={false}
            />
        );

        expect(screen.getByTestId('changed-in-compose')).toHaveTextContent(/^Overridden$/);
    });
});
