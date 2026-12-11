import { render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import HubSections from './HubSections';

vi.mock('@auth0/auth0-react');
vi.mock('react-router-dom');
vi.mock('hooks/useAuthenticate', () => ({ default: () => ({ handleLogin: vi.fn() }) }));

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
    ['Explore meta-analyses', 'Create a meta-analysis', 'Data stories'].map(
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
});
