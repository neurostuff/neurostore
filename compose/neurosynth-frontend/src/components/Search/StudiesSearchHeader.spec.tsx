import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import StudiesSearchHeader from './StudiesSearchHeader';

const renderHeader = (url = '/base-studies', onSearch = vi.fn()) => {
    render(
        <MemoryRouter initialEntries={[url]}>
            <StudiesSearchHeader onSearch={onSearch} />
        </MemoryRouter>
    );
    return onSearch;
};

describe('StudiesSearchHeader', () => {
    it('submits the typed search string', async () => {
        const onSearch = renderHeader();
        await userEvent.type(screen.getByRole('textbox'), 'working memory');
        await userEvent.click(screen.getByRole('button', { name: 'Search' }));

        expect(onSearch).toHaveBeenCalledWith(expect.objectContaining({ genericSearchStr: 'working memory' }));
    });

    it('resets every search argument', async () => {
        const onSearch = renderHeader('/base-studies?genericSearchStr=pain&authorSearch=smith');
        await userEvent.click(screen.getByRole('button', { name: 'Reset' }));

        expect(onSearch).toHaveBeenCalledWith(
            expect.objectContaining({
                genericSearchStr: undefined,
                authorSearch: undefined,
                dataType: 'all',
                descOrder: true,
            })
        );
    });

    it('shows the data type as "Contains" and applies a change immediately', async () => {
        const onSearch = renderHeader();
        await userEvent.click(screen.getByRole('button', { name: 'Contains: All' }));
        await userEvent.click(screen.getByRole('menuitem', { name: 'Images' }));

        expect(onSearch).toHaveBeenCalledWith(expect.objectContaining({ dataType: 'image' }));
    });

    it('only shows the map type chip for image studies', () => {
        renderHeader('/base-studies?dataType=image');
        expect(screen.getByRole('button', { name: /Map Type/ })).toBeInTheDocument();
    });

    it('does not show the map type chip for other data types', () => {
        renderHeader();
        expect(screen.queryByRole('button', { name: /Map Type/ })).not.toBeInTheDocument();
    });

    it('changes the sort and the sort order from one popper', async () => {
        const onSearch = renderHeader();
        await userEvent.click(screen.getByRole('button', { name: /Sort by Relevance/ }));
        await userEvent.click(screen.getByRole('menuitem', { name: 'Authors' }));
        expect(onSearch).toHaveBeenLastCalledWith(expect.objectContaining({ sortBy: 'authors' }));

        await userEvent.click(screen.getByRole('button', { name: /ASC/ }));
        expect(onSearch).toHaveBeenLastCalledWith(expect.objectContaining({ descOrder: false }));
    });

    it('shows unset text filters as ghost chips and sets one from its popper', async () => {
        const onSearch = renderHeader();
        await userEvent.click(screen.getByRole('button', { name: 'Journal' }));
        await userEvent.type(screen.getByRole('textbox', { name: 'Journal' }), 'Nature');
        await userEvent.click(screen.getByRole('button', { name: 'Apply' }));

        expect(onSearch).toHaveBeenCalledWith(expect.objectContaining({ journalSearch: 'Nature' }));
    });

    it('shows a set text filter as an editable chip with a space after the colon', async () => {
        const onSearch = renderHeader('/base-studies?authorSearch=smith');
        const chip = screen.getByRole('button', { name: 'Authors: smith' });
        expect(chip).toBeInTheDocument();

        await userEvent.click(within(chip).getByTestId('CancelIcon'));
        expect(onSearch).toHaveBeenCalledWith(expect.objectContaining({ authorSearch: undefined }));
    });

    it('removes a set text filter from its popper', async () => {
        const onSearch = renderHeader('/base-studies?nameSearch=memory');
        await userEvent.click(screen.getByRole('button', { name: 'Title: memory' }));
        await userEvent.click(screen.getByRole('button', { name: 'Remove' }));

        expect(onSearch).toHaveBeenCalledWith(expect.objectContaining({ nameSearch: undefined }));
    });
    describe('modality', () => {
        it('shows no modality as "Any"', () => {
            renderHeader();
            expect(screen.getByRole('button', { name: 'Modality (any of): Any' })).toBeInTheDocument();
        });

        it('shows the modalities from the URL on the chip', () => {
            renderHeader('/base-studies?modality=fMRI&modality=EEG&modality=PET');
            expect(screen.getByRole('button', { name: 'Modality (any of): fMRI, EEG +1' })).toBeInTheDocument();
        });

        it('runs one search with every ticked modality when the popper closes', async () => {
            const onSearch = renderHeader();
            await userEvent.click(screen.getByRole('button', { name: 'Modality (any of): Any' }));
            await userEvent.click(screen.getByRole('checkbox', { name: 'fMRI' }));
            await userEvent.click(screen.getByRole('checkbox', { name: 'EEG' }));
            expect(onSearch).not.toHaveBeenCalled();

            await userEvent.keyboard('{Escape}');
            expect(onSearch).toHaveBeenCalledTimes(1);
            expect(onSearch).toHaveBeenCalledWith(expect.objectContaining({ modality: ['fMRI', 'EEG'] }));
        });

        it('labels MRI as including its children', async () => {
            renderHeader();
            await userEvent.click(screen.getByRole('button', { name: 'Modality (any of): Any' }));
            expect(screen.getByRole('checkbox', { name: 'MRI (all)' })).toBeInTheDocument();
        });

        it('does not search when the popper closes without a change', async () => {
            const onSearch = renderHeader('/base-studies?modality=fMRI');
            await userEvent.click(screen.getByRole('button', { name: 'Modality (any of): fMRI' }));
            await userEvent.keyboard('{Escape}');
            expect(onSearch).not.toHaveBeenCalled();
        });

        it('clears the selection from the chip', async () => {
            const onSearch = renderHeader('/base-studies?modality=fMRI');
            const chip = screen.getByRole('button', { name: 'Modality (any of): fMRI' });
            await userEvent.click(within(chip).getByTestId('CancelIcon'));
            expect(onSearch).toHaveBeenCalledWith(expect.objectContaining({ modality: [] }));
        });

        it('clears the modalities on reset', async () => {
            const onSearch = renderHeader('/base-studies?modality=fMRI');
            await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
            expect(onSearch).toHaveBeenCalledWith(expect.objectContaining({ modality: [] }));
        });
    });
});
