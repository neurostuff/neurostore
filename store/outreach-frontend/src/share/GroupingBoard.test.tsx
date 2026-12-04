import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import { fileColor } from './fileColor';
import { GroupingBoard } from './GroupingBoard';
import type { ShareUpload, ShareView } from './types';

const upload = (id: string, keys: string[], over: Partial<ShareUpload> = {}): ShareUpload => ({
    id,
    filename: `${id}.nii.gz`,
    path: null,
    kind: 'statistic',
    map_type_by: 'name',
    partner_id: null,
    partner_r: null,
    partner_by: null,
    reversed: false,
    size_bytes: 1000,
    check_status: 'ok',
    problem: null,
    thresholded: false,
    analysis_keys: keys,
    key_by: Object.fromEntries(keys.map((key) => [key, 'suggestion'])),
    map_type: 'z',
    fits: {},
    ...over,
});

const view = (uploads: ShareUpload[]): ShareView => ({
    preview: false,
    status: 'uploading',
    open: true,
    closed_reason: null,
    paper: {
        title: 'A paper',
        journal: null,
        year: 2026,
        authors: null,
        doi: null,
        pmid: null,
        pmcid: null,
    },
    analyses: [
        { key: 'a', name: 'Faces > Houses', description: null, points: 5 },
        { key: 'b', name: 'Houses > Faces', description: null, points: 5 },
    ],
    collection: {},
    software: null,
    uploads,
    issues: [],
    submitter_name: null,
    submitter_orcid: null,
    limits: {
        max_files: 9,
        max_file_bytes: 200 * 1024 * 1024,
        extensions: ['.nii.gz'],
        map_types: [],
    },
});

function renderBoard(v: ShareView, over: Partial<Parameters<typeof GroupingBoard>[0]> = {}) {
    const handlers = {
        onAssign: vi.fn(),
        onChange: vi.fn(),
        onRemoveFile: vi.fn(),
        onIssue: vi.fn(),
    };
    render(<GroupingBoard view={v} folder="" disabled={false} busy={false} {...handlers} {...over} />);
    return handlers;
}

// The analysis is found by its heading, as its name also turns up in the links of alerts.
const panel = (name: string) =>
    within(
        screen
            .getAllByText(name)
            .find((element) => element.closest('.MuiAccordionSummary-root'))!
            .closest('.MuiAccordion-root') as HTMLElement,
    );

test('a map with a saved guess is on its analysis, one without waits under "Unassigned maps"', () => {
    renderBoard(view([upload('1', ['a']), upload('2', [])]));
    expect(panel('Faces > Houses').getByText('1.nii.gz')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Unassigned maps' })).toBeInTheDocument();
    expect(screen.getByText('2.nii.gz')).toBeInTheDocument();
    expect(panel('Houses > Faces').getByText('0 maps')).toBeInTheDocument();
    expect(panel('Faces > Houses').getByText('1 map')).toBeInTheDocument();
});

test('moving a map out of Unassigned sends it to the chosen analysis', async () => {
    const { onAssign } = renderBoard(view([upload('2', [])]));
    await userEvent.click(screen.getByRole('button', { name: 'Options for 2.nii.gz' }));
    await userEvent.click(screen.getByRole('menuitem', { name: /Houses > Faces/ }));
    expect(onAssign).toHaveBeenCalledWith([{ id: '2', keys: ['b'] }]);
});

test('moving a suggested map to another analysis replaces the suggestion', async () => {
    const { onAssign } = renderBoard(view([upload('1', ['a'])]));
    await userEvent.click(screen.getByRole('button', { name: 'Options for 1.nii.gz' }));
    await userEvent.click(screen.getByRole('menuitem', { name: /Houses > Faces/ }));
    expect(onAssign).toHaveBeenCalledWith([{ id: '1', keys: ['b'] }]);
});

test('ticking and unticking the analysis a map is on changes nothing, and Apply stays off', async () => {
    const { onAssign } = renderBoard(view([upload('1', ['a'])]));
    await userEvent.click(screen.getByRole('button', { name: 'Options for 1.nii.gz' }));
    await userEvent.click(screen.getByRole('button', { name: 'This map belongs to multiple analyses' }));
    await userEvent.click(screen.getByRole('menuitemcheckbox', { name: /Faces > Houses/ }));
    await userEvent.click(screen.getByRole('menuitemcheckbox', { name: /Faces > Houses/ }));
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
    expect(onAssign).not.toHaveBeenCalled();
});

test('the Unassign button on a map takes it off its analysis, recording the choice', async () => {
    const { onAssign } = renderBoard(view([upload('1', ['a'])]));
    await userEvent.click(screen.getByRole('button', { name: 'Unassign 1.nii.gz' }));
    expect(onAssign).toHaveBeenCalledWith([{ id: '1', keys: [] }]);
});

test('the move menu only assigns: it has no Unassign, on an analysis or in Unassigned', async () => {
    for (const keys of [['a'], []]) {
        renderBoard(view([upload('1', keys)]));
        await userEvent.click(screen.getByRole('button', { name: 'Options for 1.nii.gz' }));
        expect(screen.getByRole('textbox', { name: 'Filter analyses' })).toBeInTheDocument();
        expect(within(screen.getByRole('menu')).queryByText(/Unassign/)).not.toBeInTheDocument();
        cleanup();
    }
});

test('a map on an analysis has Unassign, and a map in Unassigned has no remove or unassign button', () => {
    renderBoard(view([upload('1', ['a']), upload('2', [])]));
    expect(screen.getByRole('button', { name: 'Unassign 1.nii.gz' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove 1.nii.gz' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove 2.nii.gz' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Unassign 2.nii.gz' })).not.toBeInTheDocument();
});

test('the move menu has no attach-to-a-t/z-map items, and no describe link is shown', async () => {
    const effect = upload('2', [], { kind: 'effect', map_type: 'effect' });
    renderBoard(view([upload('1', ['a']), effect]));
    await userEvent.click(screen.getByRole('button', { name: 'Options for 2.nii.gz' }));
    expect(within(screen.getByRole('menu')).queryByText('attach to')).not.toBeInTheDocument();
    expect(screen.queryByText("Not reported in the paper's tables")).not.toBeInTheDocument();
});

test('the move menu searches analyses by name', async () => {
    renderBoard(view([upload('2', [])]));
    await userEvent.click(screen.getByRole('button', { name: 'Options for 2.nii.gz' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Filter analyses' }), 'houses >');
    expect(screen.getByRole('menuitem', { name: /Houses > Faces/ })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /Faces > Houses/ })).not.toBeInTheDocument();
    await userEvent.clear(screen.getByRole('textbox', { name: 'Filter analyses' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Filter analyses' }), 'nothing like it');
    expect(screen.getByText('No matching analyses')).toBeInTheDocument();
});

test('an effect map is offered the analyses only, with nothing to attach it to', async () => {
    const effect = upload('2', [], { kind: 'effect', map_type: 'effect' });
    renderBoard(view([upload('1', ['a']), effect]));
    await userEvent.click(screen.getByRole('button', { name: 'Options for 2.nii.gz' }));
    const menu = within(screen.getByRole('menu'));
    expect(menu.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
        expect.stringMatching(/Faces > Houses/),
        expect.stringMatching(/Houses > Faces/),
    ]);
});

test('an effect map put on an analysis stays on its own there', async () => {
    const effect = upload('2', [], { kind: 'effect', map_type: 'effect' });
    const { onAssign, onChange } = renderBoard(view([upload('1', ['a']), effect]));
    await userEvent.click(screen.getByRole('button', { name: 'Options for 2.nii.gz' }));
    await userEvent.click(screen.getByRole('menuitem', { name: /Houses > Faces/ }));
    expect(onAssign).toHaveBeenCalledWith([{ id: '2', keys: ['b'] }]);
    expect(onChange).not.toHaveBeenCalled();
});

test('a file that could not be read is listed with its error and can be removed', async () => {
    const bad = upload('3', [], {
        check_status: 'problem',
        problem: 'This map holds no numbers.',
    });
    const { onRemoveFile } = renderBoard(view([bad]));
    expect(screen.getByText(/This map holds no numbers\./)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(onRemoveFile).toHaveBeenCalledWith('3');
});

test('nothing can be moved while a change is going through', () => {
    renderBoard(view([upload('1', ['a'])]), { busy: true });
    expect(screen.getByRole('button', { name: 'Options for 1.nii.gz' })).toBeDisabled();
});

test('reporting a problem with an analysis names it', async () => {
    const { onIssue } = renderBoard(view([]));
    await userEvent.click(
        within(screen.getByText('Houses > Faces').closest('.MuiAccordion-root') as HTMLElement).getByText(
            /something wrong with this analysis/i
        )
    );
    expect(onIssue).toHaveBeenCalledWith('b');
    await userEvent.click(screen.getByRole('button', { name: 'An analysis is missing' }));
    expect(onIssue).toHaveBeenLastCalledWith(null);
});

test("\"something wrong\" sits under the analysis name and does not open or close the analysis", async () => {
    const { onIssue } = renderBoard(view([]));
    const summary = screen.getByText('Houses > Faces').closest('.MuiAccordionSummary-root') as HTMLElement;
    const link = within(summary).getByRole('button', { name: /something wrong with this analysis/i });
    expect(summary).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(link);
    expect(onIssue).toHaveBeenCalledWith('b');
    expect(summary).toHaveAttribute('aria-expanded', 'true');
});

test('the problem link sits under the analysis name and does not toggle the accordion', async () => {
    const { onIssue } = renderBoard(view([]));
    const accordion = screen.getByText('Houses > Faces').closest('.MuiAccordion-root') as HTMLElement;
    const summary = accordion.querySelector('.MuiAccordionSummary-root') as HTMLElement;
    const link = within(summary).getByRole('button', { name: /something wrong with this analysis/i });
    expect(summary.getAttribute('aria-expanded')).toBe('true');
    await userEvent.click(link);
    expect(onIssue).toHaveBeenCalledWith('b');
    expect(summary.getAttribute('aria-expanded')).toBe('true');
});

test('the map type is set from a dropdown on the map', async () => {
    const { onChange } = renderBoard(view([upload('1', ['a'])]));
    await userEvent.click(screen.getByRole('combobox', { name: 'Kind of map for 1.nii.gz' }));
    await userEvent.click(screen.getByRole('option', { name: 't map' }));
    expect(onChange).toHaveBeenCalledWith('1', { map_type: 't' });
});

test('the move menu shows how well the map fits each analysis', async () => {
    const fits: ShareUpload['fits'] = {
        a: { outcome: 'no_match', score: null, reason: null },
        b: { outcome: 'match', score: null, reason: null },
    };
    renderBoard(view([upload('1', [], { fits })]));
    await userEvent.click(screen.getByRole('button', { name: 'Options for 1.nii.gz' }));
    expect(screen.getByRole('menuitem', { name: /Faces > Houses.*Peaks not found/ })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Houses > Faces.*Peaks match/ })).toBeInTheDocument();
    expect(screen.getAllByText('5 coordinates').length).toBeGreaterThanOrEqual(2);
});

test('a map shows the folder it is in above its type, file name and size', () => {
    renderBoard(
        view([
            upload('1', ['a'], {
                path: 'study/stats/z.nii.gz',
                filename: 'z.nii.gz',
                size_bytes: 2048,
            }),
        ])
    );
    const row = within(panel('Faces > Houses').getByText('z.nii.gz').closest('.MuiPaper-root') as HTMLElement);
    expect(row.getByText('stats')).toBeInTheDocument();
    expect(row.getByText('2 KB')).toBeInTheDocument();
    expect(row.getByRole('combobox', { name: /Kind of map for/ })).toBeInTheDocument();
});

describe('alerts on a map row', () => {
    const noMatch = "We couldn't find the peaks of “Faces > Houses” in this file. Is it the right file?";
    const thresholded = 'This map looks thresholded. If you have the unthresholded one, please upload that instead.';
    const renderFlagged = () =>
        renderBoard(
            view([
                upload('1', ['a'], {
                    thresholded: true,
                    fits: { a: { outcome: 'no_match', score: 0.2, reason: null } },
                }),
            ]),
        );

    test('the first warning starts open and the other alerts start closed, as chips', () => {
        renderFlagged();
        expect(screen.getByRole('button', { name: 'Peaks not found' })).toHaveAttribute('aria-expanded', 'true');
        expect(screen.getByRole('button', { name: 'Thresholded' })).toHaveAttribute('aria-expanded', 'false');
        expect(screen.getByText(noMatch)).toBeInTheDocument();
        expect(screen.queryByText(thresholded)).not.toBeInTheDocument();
    });

    test('a map with nothing but a success chip starts with nothing open', () => {
        renderBoard(view([upload('1', ['a'], { fits: { a: { outcome: 'match', score: 0.9, reason: null } } })]));
        expect(screen.getByRole('button', { name: 'Peaks match' })).toHaveAttribute('aria-expanded', 'false');
        expect(screen.queryByText(/line up with this map/)).not.toBeInTheDocument();
    });

    test('hovering a chip says to click it for more information, and keeps its own name', async () => {
        renderFlagged();
        const chip = screen.getByRole('button', { name: 'Peaks not found' });
        await userEvent.hover(chip);
        expect(await screen.findByRole('tooltip')).toHaveTextContent('Click for more information');
    });

    test('clicking the open chip closes its description, and clicking it again opens it', async () => {
        renderFlagged();
        await userEvent.click(screen.getByRole('button', { name: 'Peaks not found' }));
        expect(screen.queryByText(noMatch)).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Peaks not found' }));
        expect(screen.getByText(noMatch)).toBeInTheDocument();
    });

    test('a row shows one open alert: clicking another chip replaces it', async () => {
        renderFlagged();
        await userEvent.click(screen.getByRole('button', { name: 'Thresholded' }));
        expect(screen.getByText(thresholded)).toBeInTheDocument();
        expect(screen.queryByText(noMatch)).not.toBeInTheDocument();
    });
});

describe('automatic groupings', () => {
    const effect = (id: string, partner: string, keys: string[], over: Partial<ShareUpload> = {}) =>
        upload(id, keys, { kind: 'effect', map_type: 'effect', partner_id: partner, ...over });
    const pair = (keys: string[], over: Partial<ShareUpload> = {}) => [
        upload('1', keys, over),
        effect('2', '1', keys, over),
    ];

    test('two maps sharing a list sit as siblings under one muted "Autogrouped" header', () => {
        renderBoard(view(pair(['a'])));
        const lead = screen.getByText('1.nii.gz').closest('.MuiPaper-root') as HTMLElement;
        expect(lead).not.toContainElement(screen.getByText('2.nii.gz'));
        expect(screen.getAllByText('Autogrouped')).toHaveLength(1);
        expect(panel('Faces > Houses').getByText('1.nii.gz')).toBeInTheDocument();
        expect(panel('Faces > Houses').getByText('2.nii.gz')).toBeInTheDocument();
    });

    test('the grouping is one container holding its header and every map in it', () => {
        renderBoard(view(pair(['a'])));
        const container = screen.getByRole('group', { name: 'Autogrouped' });
        expect(container).toContainElement(screen.getByText('Autogrouped'));
        expect(container).toContainElement(screen.getByText('1.nii.gz'));
        expect(container).toContainElement(screen.getByText('2.nii.gz'));
    });

    test('a lone map is not wrapped in a container', () => {
        renderBoard(view([upload('1', ['a'])]));
        expect(screen.queryByRole('group', { name: 'Autogrouped' })).not.toBeInTheDocument();
    });

    test('a lone map shows no grouping header, and neither do maps in different lists', () => {
        renderBoard(view([upload('1', ['a']), effect('2', '1', ['b'])]));
        expect(screen.queryByText('Autogrouped')).not.toBeInTheDocument();
    });

    test('the header also shows in Unassigned, with no Approve or Reject there', () => {
        renderBoard(view(pair([])));
        expect(screen.getAllByText('Autogrouped')).toHaveLength(1);
        expect(screen.queryByRole('button', { name: /Approve/ })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Reject/ })).not.toBeInTheDocument();
    });

    describe('Approve and Reject', () => {
        test('the container has Approve all, and it confirms every suggestion on that analysis', async () => {
            const { onAssign } = renderBoard(view(pair(['a'])));
            await userEvent.click(screen.getByRole('button', { name: 'Approve all' }));
            expect(onAssign).toHaveBeenCalledWith([
                { id: '1', confirm: ['a'] },
                { id: '2', confirm: ['a'] },
            ]);
        });

        test('Approve all and Reject all sit at the foot of the container, after every row', () => {
            renderBoard(view(pair(['a'])));
            const container = screen.getByRole('group', { name: 'Autogrouped' });
            const confirm = screen.getByRole('button', { name: 'Approve all' });
            const rejectButton = screen.getByRole('button', { name: 'Reject all' });
            expect(container).toContainElement(confirm);
            const last = screen.getByText('2.nii.gz').closest('.MuiPaper-root') as HTMLElement;
            expect(last.compareDocumentPosition(confirm) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
            expect(confirm.compareDocumentPosition(rejectButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        });

        test('every row in the container also has its own Approve and Reject chips', () => {
            renderBoard(view(pair(['a'])));
            expect(screen.getByRole('button', { name: 'Approve 1.nii.gz' })).toBeInTheDocument();
            expect(screen.getByRole('button', { name: 'Reject 2.nii.gz' })).toBeInTheDocument();
            expect(screen.getAllByText('Approve')).toHaveLength(2);
            expect(screen.getAllByText('Reject')).toHaveLength(2);
        });

        test('a row answers only for itself', async () => {
            const { onAssign } = renderBoard(view(pair(['a'])));
            await userEvent.click(screen.getByRole('button', { name: 'Approve 2.nii.gz' }));
            expect(onAssign).toHaveBeenLastCalledWith([{ id: '2', confirm: ['a'] }]);
            await userEvent.click(screen.getByRole('button', { name: 'Reject 2.nii.gz' }));
            expect(onAssign).toHaveBeenLastCalledWith([{ id: '2', keys: [] }]);
        });

        test('a lone map has the same Approve and Reject chips under it, and no Approve all', () => {
            renderBoard(view([upload('1', ['a'])]));
            expect(screen.getByRole('button', { name: 'Approve 1.nii.gz' })).toBeInTheDocument();
            expect(screen.getByRole('button', { name: 'Reject 1.nii.gz' })).toBeInTheDocument();
            expect(screen.getByText('Approve')).toBeInTheDocument();
            expect(screen.getByText('Reject')).toBeInTheDocument();
            expect(screen.queryByRole('button', { name: 'Approve all' })).not.toBeInTheDocument();
        });

        test('Reject all sends every suggestion to Unassigned as a choice of no analysis', async () => {
            const { onAssign } = renderBoard(view(pair(['a'])));
            await userEvent.click(screen.getByRole('button', { name: 'Reject all' }));
            expect(onAssign).toHaveBeenCalledWith([
                { id: '1', keys: [] },
                { id: '2', keys: [] },
            ]);
        });

        test('act only on what is still a suggestion, and the pair goes once none is left', async () => {
            const chosen = effect('2', '1', ['a'], { key_by: { a: 'author' } });
            const { onAssign } = renderBoard(view([upload('1', ['a']), chosen]));
            await userEvent.click(screen.getByRole('button', { name: 'Approve all' }));
            expect(onAssign).toHaveBeenCalledWith([{ id: '1', confirm: ['a'] }]);
            cleanup();
            renderBoard(view(pair(['a'], { key_by: { a: 'author' } })));
            expect(screen.queryByRole('button', { name: /Approve/ })).not.toBeInTheDocument();
            expect(screen.queryByRole('button', { name: /Reject/ })).not.toBeInTheDocument();
            expect(screen.queryByText('suggested')).not.toBeInTheDocument();
        });

        test('the header also shows in Unassigned, with no Approve or Reject there', () => {
            renderBoard(view(pair([])));
            expect(screen.queryByRole('button', { name: /Approve/ })).not.toBeInTheDocument();
        });
    });

    describe('moving', () => {
        test('the arrow on a row in Unassigned moves that one map, not its grouping', async () => {
            const { onAssign } = renderBoard(view(pair([])));
            await userEvent.click(screen.getByRole('button', { name: 'Options for 2.nii.gz' }));
            await userEvent.click(screen.getByRole('menuitem', { name: /Houses > Faces/ }));
            expect(onAssign).toHaveBeenCalledWith([{ id: '2', keys: ['b'] }]);
        });

        test('the double arrow on the grouping header moves every map in it', async () => {
            const { onAssign } = renderBoard(view(pair([])));
            await userEvent.click(screen.getByRole('button', { name: 'Assign this grouping' }));
            await userEvent.click(screen.getByRole('menuitem', { name: /Houses > Faces/ }));
            expect(onAssign).toHaveBeenCalledWith([
                { id: '1', keys: ['b'] },
                { id: '2', keys: ['b'] },
            ]);
        });

        test('in an analysis the grouping header moves the grouping off that analysis', async () => {
            const { onAssign } = renderBoard(view(pair(['a'])));
            await userEvent.click(screen.getByRole('button', { name: 'Move this grouping' }));
            await userEvent.click(screen.getByRole('menuitem', { name: /Houses > Faces/ }));
            expect(onAssign).toHaveBeenCalledWith([
                { id: '1', keys: ['b'] },
                { id: '2', keys: ['b'] },
            ]);
        });

        test('a row in an analysis moves only that map', async () => {
            const { onAssign } = renderBoard(view(pair(['a'])));
            await userEvent.click(screen.getByRole('button', { name: 'Options for 2.nii.gz' }));
            await userEvent.click(screen.getByRole('menuitem', { name: /Houses > Faces/ }));
            expect(onAssign).toHaveBeenCalledWith([{ id: '2', keys: ['b'] }]);
        });

        test('Unassign on the grouping header takes every map in it off that analysis', async () => {
            const { onAssign } = renderBoard(view(pair(['a'])));
            await userEvent.click(screen.getByRole('button', { name: 'Unassign this grouping' }));
            expect(onAssign).toHaveBeenCalledWith([
                { id: '1', keys: [] },
                { id: '2', keys: [] },
            ]);
        });

        test('unassigning a grouping from one analysis leaves each map on its others', async () => {
            const lead = upload('1', ['a', 'b']);
            const member = upload('2', ['a'], { kind: 'effect', map_type: 'effect', partner_id: '1' });
            const { onAssign } = renderBoard(view([lead, member]));
            await userEvent.click(within(panel('Faces > Houses').getByRole('group')).getByRole('button', { name: 'Unassign this grouping' }));
            expect(onAssign).toHaveBeenCalledWith([
                { id: '1', keys: ['b'] },
                { id: '2', keys: [] },
            ]);
        });

        test('the grouping header moves every map in it that is on the analysis, shared ones too', async () => {
            const lead = upload('1', ['a', 'b']);
            const member = upload('2', ['a'], { kind: 'effect', map_type: 'effect', partner_id: '1' });
            const { onAssign } = renderBoard(view([lead, member]));
            await userEvent.click(within(panel('Faces > Houses').getByRole('group')).getByRole('button', { name: 'Move this grouping' }));
            const menu = screen.getByRole('menu');
            await userEvent.click(within(menu).getByRole('menuitem', { name: /Houses > Faces/ }));
            expect(onAssign).toHaveBeenCalledWith([
                { id: '1', keys: ['b'], confirm: ['b'] },
                { id: '2', keys: ['b'] },
            ]);
        });

        test('the container is a solid light grey box, not a dashed one', () => {
            renderBoard(view(pair(['a'])));
            expect(screen.getByRole('group', { name: 'Autogrouped' })).toHaveStyle({ borderStyle: 'solid' });
        });

        test('the unassign button comes after the move arrow on the header', () => {
            renderBoard(view(pair(['a'])));
            const move = screen.getByRole('button', { name: 'Move this grouping' });
            const unassign = screen.getByRole('button', { name: 'Unassign this grouping' });
            expect(move.compareDocumentPosition(unassign) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        });

        test('Unassigned has no such button, since nothing there is on an analysis', () => {
            renderBoard(view(pair([])));
            expect(screen.queryByRole('button', { name: 'Unassign this grouping' })).not.toBeInTheDocument();
        });

        test('Unassign on a row takes only that map off its analysis', async () => {
            const { onAssign } = renderBoard(view(pair(['a'])));
            await userEvent.click(screen.getByRole('button', { name: 'Unassign 2.nii.gz' }));
            expect(onAssign).toHaveBeenCalledWith([{ id: '2', keys: [] }]);
        });
    });
});

describe('a map row\'s border says whose placement it is', () => {
    const rowOf = (name: string) => screen.getByText(name).closest('.MuiPaper-root') as HTMLElement;

    test('a map the system placed on an analysis has a dashed border', () => {
        renderBoard(view([upload('1', ['a'])]));
        expect(rowOf('1.nii.gz')).toHaveStyle({ borderStyle: 'dashed' });
    });

    test('the border is the same thin width either way, so a row does not change size when decided', () => {
        renderBoard(
            view([upload('1', ['a']), upload('2', ['b'], { key_by: { b: 'author' } })]),
        );
        expect(rowOf('1.nii.gz')).toHaveStyle({ borderWidth: '1px' });
        expect(rowOf('2.nii.gz')).toHaveStyle({ borderWidth: '1px' });
    });

    test('a map the author placed, or confirmed, has a solid border', () => {
        renderBoard(view([upload('1', ['a'], { key_by: { a: 'author' } })]));
        expect(rowOf('1.nii.gz')).toHaveStyle({ borderStyle: 'solid' });
    });

    test('a map in Unassigned has a solid border', () => {
        renderBoard(view([upload('1', [])]));
        expect(rowOf('1.nii.gz')).toHaveStyle({ borderStyle: 'solid' });
    });
});

describe('the move menu for one map', () => {
    const straight: ShareUpload['fits'] = {
        a: { outcome: 'match', score: 0.9, reason: null },
        b: { outcome: 'reversed_sign', score: 0.9, reason: null },
    };
    const open = async (id = '1') =>
        userEvent.click(screen.getByRole('button', { name: `Options for ${id}.nii.gz` }));
    const toCheckboxes = () =>
        userEvent.click(screen.getByRole('button', { name: 'This map belongs to multiple analyses' }));
    const apply = () => screen.getByRole('button', { name: 'Apply' });

    test('starts as a single choice: one click moves the map, with no checkboxes', async () => {
        renderBoard(view([upload('1', ['a'], { fits: straight })]));
        await open();
        expect(screen.queryByRole('menuitemcheckbox')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'This map belongs to multiple analyses' })).toBeInTheDocument();
    });

    test('the link in the header turns the list into checkboxes, ticked where the map is now', async () => {
        renderBoard(view([upload('1', ['a'], { fits: straight })]));
        await open();
        await toCheckboxes();
        expect(screen.getByRole('menuitemcheckbox', { name: /Faces > Houses/ })).toBeChecked();
        expect(screen.getByRole('menuitemcheckbox', { name: /Houses > Faces/ })).not.toBeChecked();
        expect(screen.queryByRole('button', { name: 'This map belongs to multiple analyses' })).not.toBeInTheDocument();
    });

    test('a map already on several analyses opens straight in the checkbox view', async () => {
        renderBoard(view([upload('1', ['a', 'b'], { fits: straight })]));
        await userEvent.click(screen.getAllByRole('button', { name: 'Options for 1.nii.gz' })[0]);
        expect(screen.getAllByRole('menuitemcheckbox')).toHaveLength(2);
    });

    test('the grouping header has no such link', async () => {
        const effect = upload('2', [], { kind: 'effect', map_type: 'effect', partner_id: '1' });
        renderBoard(view([upload('1', []), effect]));
        await userEvent.click(screen.getByRole('button', { name: 'Assign this grouping' }));
        expect(screen.queryByRole('button', { name: 'This map belongs to multiple analyses' })).not.toBeInTheDocument();
    });

    test('nothing is sent until Apply, and Apply waits for a change', async () => {
        const { onAssign } = renderBoard(view([upload('1', ['a'], { fits: straight })]));
        await open();
        await toCheckboxes();
        expect(apply()).toBeDisabled();
        await userEvent.click(screen.getByRole('menuitemcheckbox', { name: /Houses > Faces/ }));
        expect(onAssign).not.toHaveBeenCalled();
        expect(apply()).toBeEnabled();
    });

    test('closing the menu keeps nothing that was ticked', async () => {
        const { onAssign } = renderBoard(view([upload('1', ['a'], { fits: straight })]));
        await open();
        await toCheckboxes();
        await userEvent.click(screen.getByRole('menuitemcheckbox', { name: /Houses > Faces/ }));
        await userEvent.keyboard('{Escape}');
        expect(onAssign).not.toHaveBeenCalled();
    });

    test('ticking more analyses puts the map on all of them, the new ones as the author\'s own', async () => {
        const { onAssign } = renderBoard(view([upload('1', ['a'], { fits: straight })]));
        await open();
        await toCheckboxes();
        await userEvent.click(screen.getByRole('menuitemcheckbox', { name: /Houses > Faces/ }));
        await userEvent.click(apply());
        expect(onAssign).toHaveBeenCalledWith([{ id: '1', keys: ['a', 'b'], confirm: ['a', 'b'] }]);
        expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    });

    test('there is no limit, and no need for the analyses to be opposite sides', async () => {
        const v = view([upload('1', ['a'])]);
        v.analyses.push({ key: 'c', name: 'Both', description: null, points: 5 });
        const { onAssign } = renderBoard(v);
        await open();
        await toCheckboxes();
        await userEvent.click(screen.getByRole('menuitemcheckbox', { name: /Houses > Faces/ }));
        await userEvent.click(screen.getByRole('menuitemcheckbox', { name: /Both/ }));
        expect(apply()).toBeEnabled();
        await userEvent.click(apply());
        expect(onAssign).toHaveBeenCalledWith([{ id: '1', keys: ['a', 'b', 'c'], confirm: ['a', 'b', 'c'] }]);
    });

    test('a file on several analyses opens in checkboxes with no tags and no link', async () => {
        renderBoard(view([upload('1', ['a', 'b'], { fits: straight })]));
        await userEvent.click(screen.getAllByRole('button', { name: 'Options for 1.nii.gz' })[0]);
        expect(screen.queryByText('Original')).not.toBeInTheDocument();
        expect(screen.queryByText('Clone')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'This map belongs to multiple analyses' })).not.toBeInTheDocument();
        expect(screen.getByRole('menuitemcheckbox', { name: /Faces > Houses/ })).toBeChecked();
        expect(screen.getByRole('menuitemcheckbox', { name: /Houses > Faces/ })).toBeChecked();
    });

    test('a file on one or no analysis opens as a single choice, with the link', async () => {
        for (const keys of [['a'], []]) {
            renderBoard(view([upload('1', keys, { fits: straight })]));
            await open();
            expect(screen.queryByRole('menuitemcheckbox')).not.toBeInTheDocument();
            expect(screen.getByRole('button', { name: 'This map belongs to multiple analyses' })).toBeInTheDocument();
            cleanup();
        }
    });

    test('moving a row onto an analysis that is a suggestion for the file confirms it as the author\'s', async () => {
        // The file is on a (the author\'s) and b (a suggestion); moving the row on a to b.
        const { onAssign } = renderBoard(
            view([upload('1', ['a', 'b'], { key_by: { a: 'author', b: 'suggestion' } })]),
        );
        await userEvent.click(within(panel('Faces > Houses').getByText('1.nii.gz').closest('.MuiPaper-root') as HTMLElement).getByRole('button', { name: 'Options for 1.nii.gz' }));
        // It is on several analyses, so the menu is the checkbox view: Apply confirms what is ticked.
        await userEvent.click(screen.getByRole('menuitemcheckbox', { name: /Faces > Houses/ }));
        await userEvent.click(apply());
        expect(onAssign).toHaveBeenCalledWith([{ id: '1', keys: ['b'], confirm: ['b'] }]);
    });

    test('a move is untick the old analysis, tick the new one, Apply', async () => {
        const { onAssign } = renderBoard(view([upload('1', ['a'], { fits: straight })]));
        await open();
        await toCheckboxes();
        await userEvent.click(screen.getByRole('menuitemcheckbox', { name: /Faces > Houses/ }));
        await userEvent.click(screen.getByRole('menuitemcheckbox', { name: /Houses > Faces/ }));
        await userEvent.click(apply());
        expect(onAssign).toHaveBeenCalledWith([{ id: '1', keys: ['b'], confirm: ['b'] }]);
    });

    test('a map in Unassigned has nothing ticked, and Apply waits for one', async () => {
        const { onAssign } = renderBoard(view([upload('1', [], { fits: straight })]));
        await open();
        await toCheckboxes();
        expect(screen.getAllByRole('menuitemcheckbox').every((box) => box.getAttribute('aria-checked') === 'false')).toBe(true);
        expect(apply()).toBeDisabled();
        await userEvent.click(screen.getByRole('menuitemcheckbox', { name: /Houses > Faces/ }));
        await userEvent.click(apply());
        expect(onAssign).toHaveBeenCalledWith([{ id: '1', keys: ['b'], confirm: ['b'] }]);
    });

    test('the grouping header still moves its maps with one click', async () => {
        const effect = upload('2', [], { kind: 'effect', map_type: 'effect', partner_id: '1' });
        const { onAssign } = renderBoard(view([upload('1', []), effect]));
        await userEvent.click(screen.getByRole('button', { name: 'Assign this grouping' }));
        await userEvent.click(screen.getByRole('menuitem', { name: /Houses > Faces/ }));
        expect(onAssign).toHaveBeenCalledWith([
            { id: '1', keys: ['b'] },
            { id: '2', keys: ['b'] },
        ]);
    });
});

describe('a file on several analyses', () => {
    const both = (over: Partial<ShareUpload> = {}) =>
        upload('1', ['a', 'b'], {
            key_by: { a: 'suggestion', b: 'suggestion' },
            fits: {
                a: { outcome: 'match', score: 0.9, reason: null },
                b: { outcome: 'reversed_sign', score: 0.9, reason: null },
            },
            ...over,
        });
    const rowIn = (name: string) =>
        within(panel(name).getByText('1.nii.gz').closest('.MuiPaper-root') as HTMLElement);
    const paperIn = (name: string) => panel(name).getByText('1.nii.gz').closest('.MuiPaper-root') as HTMLElement;

    test('shows identical, fully editable rows on each analysis', () => {
        renderBoard(view([both()]));
        for (const name of ['Faces > Houses', 'Houses > Faces']) {
            const row = rowIn(name);
            expect(row.getByRole('button', { name: 'Options for 1.nii.gz' })).toBeInTheDocument();
            expect(row.getByRole('button', { name: 'Unassign 1.nii.gz' })).toBeInTheDocument();
            expect(row.getByRole('button', { name: 'Approve 1.nii.gz' })).toBeInTheDocument();
            expect(row.getByRole('button', { name: 'Reject 1.nii.gz' })).toBeInTheDocument();
            expect(row.getByRole('combobox', { name: /Kind of map for/ })).toBeInTheDocument();
        }
    });

    test('has no linked alert, no open alert and no Unlink button', () => {
        renderBoard(view([both()]));
        expect(screen.queryByRole('button', { name: 'Linked' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Unlink/ })).not.toBeInTheDocument();
        expect(screen.queryByText(/also on the following/)).not.toBeInTheDocument();
        expect(screen.queryByText(/match the negative values of this map/)).not.toBeInTheDocument();
        expect(screen.queryByText(/Original:/)).not.toBeInTheDocument();
    });

    test('every row has a band of the file\'s colour on its left, and a dot of it on the chip', () => {
        const v = view([both()]);
        renderBoard(v);
        const colour = fileColor(v, '1')!;
        for (const name of ['Faces > Houses', 'Houses > Faces']) {
            expect(paperIn(name)).toHaveStyle({ borderLeftWidth: '4px', borderLeftStyle: 'solid', borderLeftColor: colour });
            const chip = rowIn(name).getByRole('button', { name: 'Map assigned to 2 analyses' });
            expect(chip.querySelector('.MuiChip-icon')).toHaveStyle({ backgroundColor: colour });
        }
    });

    test('the chip is an info chip: filled while open, outlined once closed, the dot the file\'s colour either way', async () => {
        const v = view([both()]);
        renderBoard(v);
        const colour = fileColor(v, '1')!;
        const chip = rowIn('Faces > Houses').getByRole('button', { name: 'Map assigned to 2 analyses' });
        expect(chip).toHaveAttribute('aria-expanded', 'true');
        expect(chip).toHaveClass('MuiChip-filledInfo');
        expect(chip.querySelector('.MuiChip-icon')).toHaveStyle({ backgroundColor: colour });
        await userEvent.click(chip);
        expect(chip).toHaveAttribute('aria-expanded', 'false');
        expect(chip).toHaveClass('MuiChip-outlinedInfo');
        expect(chip.querySelector('.MuiChip-icon')).toHaveStyle({ backgroundColor: colour });
    });

    test('a warning on the file opens before the same-map note', () => {
        renderBoard(
            view([both({ thresholded: true })]),
        );
        const row = rowIn('Faces > Houses');
        expect(row.getByRole('button', { name: 'Thresholded' })).toHaveAttribute('aria-expanded', 'true');
        expect(row.getByRole('button', { name: 'Map assigned to 2 analyses' })).toHaveAttribute(
            'aria-expanded',
            'false',
        );
    });

    test('a file on one analysis, or none, has no band and no chip', () => {
        renderBoard(view([upload('1', ['a']), upload('2', [])]));
        expect(screen.queryByRole('button', { name: /Map assigned to/ })).not.toBeInTheDocument();
        expect(panel('Faces > Houses').getByText('1.nii.gz').closest('.MuiPaper-root')).toHaveStyle({
            borderLeftWidth: '1px',
        });
    });

    test('hovering the chip names the file and the other analyses', async () => {
        renderBoard(view([both()]));
        await userEvent.hover(rowIn('Faces > Houses').getByRole('button', { name: 'Map assigned to 2 analyses' }));
        expect(await screen.findByRole('tooltip')).toHaveTextContent('1.nii.gz is also assigned to: Houses > Faces');
    });

    test('the open chip lists the other analyses as links that scroll to them', async () => {
        const scroll = vi.fn();
        window.HTMLElement.prototype.scrollIntoView = scroll;
        renderBoard(view([both()]));
        const row = rowIn('Faces > Houses');
        // Open by default, so the links are already there.
        await userEvent.click(row.getByRole('button', { name: 'Houses > Faces' }));
        expect(scroll).toHaveBeenCalled();
        expect(scroll.mock.instances[0]).toBe(document.getElementById('analysis-b'));
    });

    test('the fit alert is a chip on every row, opened by a click', async () => {
        renderBoard(view([both()]));
        const row = rowIn('Houses > Faces');
        await userEvent.click(row.getByRole('button', { name: 'Negative peaks match' }));
        expect(row.getByText(/match the negative values of this map/)).toBeInTheDocument();
    });

    test('confirming one row confirms only that analysis', async () => {
        const { onAssign } = renderBoard(view([both()]));
        await userEvent.click(rowIn('Faces > Houses').getByRole('button', { name: 'Approve 1.nii.gz' }));
        expect(onAssign).toHaveBeenCalledWith([{ id: '1', confirm: ['a'] }]);
    });

    test('rejecting a row drops only that analysis, from either row, with no notice and no cascade', async () => {
        const onAssign = renderBoard(view([both()])).onAssign;
        await userEvent.click(rowIn('Faces > Houses').getByRole('button', { name: 'Reject 1.nii.gz' }));
        expect(onAssign).toHaveBeenLastCalledWith([{ id: '1', keys: ['b'] }]);
        await userEvent.click(rowIn('Houses > Faces').getByRole('button', { name: 'Reject 1.nii.gz' }));
        expect(onAssign).toHaveBeenLastCalledWith([{ id: '1', keys: ['a'] }]);
    });

    test('rejecting the last analysis sends the file to Unassigned as the author\'s choice', async () => {
        const { onAssign } = renderBoard(view([upload('1', ['a'])]));
        await userEvent.click(screen.getByRole('button', { name: 'Reject 1.nii.gz' }));
        expect(onAssign).toHaveBeenCalledWith([{ id: '1', keys: [] }]);
    });

    test('unassigning a row drops only that analysis', async () => {
        const { onAssign } = renderBoard(view([both({ key_by: { a: 'author', b: 'author' } })]));
        await userEvent.click(rowIn('Houses > Faces').getByRole('button', { name: 'Unassign 1.nii.gz' }));
        expect(onAssign).toHaveBeenCalledWith([{ id: '1', keys: ['a'] }]);
    });

    test('a row the author owns has a solid border and no tick or cross, while the other stays dashed', () => {
        renderBoard(view([both({ key_by: { a: 'suggestion', b: 'author' } })]));
        expect(rowIn('Houses > Faces').queryByRole('button', { name: 'Approve 1.nii.gz' })).not.toBeInTheDocument();
        expect(paperIn('Houses > Faces')).toHaveStyle({ borderStyle: 'solid' });
        expect(paperIn('Faces > Houses')).toHaveStyle({ borderStyle: 'dashed' });
    });

    test('a container of shared maps has Approve all and the move arrow', () => {
        const lead = upload('1', ['a', 'b']);
        const member = upload('2', ['a', 'b'], { kind: 'effect', map_type: 'effect', partner_id: '1' });
        renderBoard(view([lead, member]));
        const inB = within(panel('Houses > Faces').getByRole('group'));
        expect(inB.getByRole('button', { name: 'Approve all' })).toBeInTheDocument();
        expect(inB.getByRole('button', { name: 'Move this grouping' })).toBeInTheDocument();
    });
});
