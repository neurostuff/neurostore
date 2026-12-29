import { expectTypeOf, vi } from 'vitest';
import { fireEvent, render, screen, waitForElementToBeRemoved } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import NavToolbarPopupSubMenu, { INavToolbarPopupSubMenu } from './NavToolbarPopupSubMenu';

type Option = INavToolbarPopupSubMenu['options'][number];

describe('NavToolbarPopupSubMenu', () => {
    it('takes options that are either live with an onClick or coming soon, never neither or both', () => {
        expectTypeOf<{ label: string; onClick: () => void }>().toExtend<Option>();
        expectTypeOf<{ label: string; comingSoon: true }>().toExtend<Option>();
        expectTypeOf<{ label: string }>().not.toExtend<Option>();
        expectTypeOf<{ label: string; comingSoon: true; onClick: () => void }>().not.toExtend<Option>();
    });

    const mockOptions = [
        {
            label: 'test-primary-text-1',
            secondary: 'test-secondary-text-1',
            onClick: vi.fn(),
        },
        {
            label: 'test-primary-text-2',
            secondary: 'test-secondary-text-2',
            onClick: vi.fn(),
        },
    ];

    it('should render', async () => {
        render(<NavToolbarPopupSubMenu buttonProps={{}} buttonLabel="button-name" options={[]} />);
    });

    it('should not show the options by default', async () => {
        render(<NavToolbarPopupSubMenu buttonProps={{}} buttonLabel="button-name" options={mockOptions} />);

        mockOptions.forEach((mockOption) => {
            expect(screen.queryByText(mockOption.label)).not.toBeInTheDocument();
            expect(screen.queryByText(mockOption.secondary)).not.toBeInTheDocument();
        });
    });

    it('should show the options when clicked', async () => {
        render(<NavToolbarPopupSubMenu buttonProps={{}} buttonLabel="button-name" options={mockOptions} />);
        await userEvent.click(screen.getByText('button-name'));

        mockOptions.forEach((mockOption) => {
            expect(screen.queryByText(mockOption.label)).toBeInTheDocument();
            expect(screen.queryByText(mockOption.secondary)).toBeInTheDocument();
        });
    });

    it('should hide the options when clicked away', async () => {
        render(<NavToolbarPopupSubMenu buttonProps={{}} buttonLabel="button-name" options={mockOptions} />);

        await userEvent.click(screen.getByText('button-name'));

        // It is really annoying to test the Menu Popover. We must select the backdrop that is generated
        // and then get its first child, as that is what the click event listener is attached to.
        // UserEvent.click(documet.body) does not seem to work
        const backdrop = screen.getByRole('presentation').firstChild;
        if (!backdrop) throw new Error('Expected backdrop but did not receive anything');

        // wait for menu to disappear
        fireEvent.click(backdrop);
        await waitForElementToBeRemoved(() => screen.queryByText(mockOptions[0].label));

        mockOptions.forEach((mockOption) => {
            expect(screen.queryByText(mockOption.label)).not.toBeInTheDocument();
            expect(screen.queryByText(mockOption.secondary)).not.toBeInTheDocument();
        });
    });

    it('should close the options menu when an option has been selected', async () => {
        render(<NavToolbarPopupSubMenu buttonProps={{}} buttonLabel="button-name" options={mockOptions} />);

        await userEvent.click(screen.getByText('button-name'));

        await userEvent.click(screen.getByText(mockOptions[0].label));

        mockOptions.forEach((mockOption) => {
            expect(screen.queryByText(mockOption.label)).not.toBeInTheDocument();
            expect(screen.queryByText(mockOption.secondary)).not.toBeInTheDocument();
        });
    });

    it('should call the click handler when the option has been clicked', async () => {
        render(<NavToolbarPopupSubMenu buttonProps={{}} buttonLabel="button-name" options={mockOptions} />);

        await userEvent.click(screen.getByText('button-name'));

        await userEvent.click(screen.getByText(mockOptions[0].label));

        expect(mockOptions[0].onClick).toHaveBeenCalled();
    });
});
