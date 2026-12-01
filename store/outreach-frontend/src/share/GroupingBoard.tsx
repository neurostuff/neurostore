import { Alert, Button, Link, Stack, Typography } from '@mui/material';
import { useState, type MouseEvent } from 'react';
import { AnalysisPanel } from './AnalysisPanel';
import { AnalysisMenu } from './AnalysisMenu';
import { alerts } from './alerts';
import type { ShareApi } from './api';
import { BoardColumn } from './BoardColumn';
import { board, confirm, moves, originalKey, reject, unlinks, type Change, type Group } from './grouping';
import { shownPath } from './review';
import type { MapType, ShareView } from './types';
import { UnassignedColumn } from './UnassignedColumn';

type MapChange = Parameters<ShareApi['assign']>[1];

/** Step 2: the author's maps sorted onto the paper's analyses. A map the server was
 * sure of is already on its analysis; the rest wait in Unassigned for the author to move.
 * Nothing here decides where a map goes: it shows what the server saved and sends the
 * author's moves back. */
export function GroupingBoard({
    view,
    folder,
    disabled,
    busy,
    onAssign,
    onChange,
    onRemoveFile,
    onIssue,
    onNotice,
}: {
    view: ShareView;
    folder: string;
    disabled: boolean;
    /** A change is going through. */
    busy: boolean;
    onAssign: (changes: Change[]) => void;
    onChange: (id: string, change: MapChange) => void;
    onRemoveFile: (id: string) => void;
    /** Report a problem with one analysis, or (null) a missing one. */
    onIssue: (analysisKey: string | null) => void;
    /** Say something short to the author, once a change has gone through. */
    onNotice?: (text: string) => void;
}) {
    // The move menu: open for one map (a group of one) or a whole grouping, moving off ``from``.
    const [menu, setMenu] = useState<{
        el: HTMLElement;
        group: Group;
        from: string | null;
        /** One map, whose analyses are ticked and applied; else a grouping, moved with one click. */
        single: boolean;
    } | null>(null);
    const [acting, setActing] = useState<string | null>(null);
    const { unassigned, analyses } = board(view);
    const problems = view.uploads.filter((upload) => upload.check_status === 'problem');

    function answer(group: Group, changes: Change[]) {
        if (changes.length === 0) return;
        setActing(group.lead.id);
        onAssign(changes);
    }

    function assign(group: Group, to: string | null, from: string | null) {
        answer(group, moves(group, to, from, view));
    }

    /** Rejecting an original takes its clones with it; say so, since they may be off screen. */
    function rejectOn(group: Group, key: string) {
        const changes = reject(group, key, view);
        const others = changes.reduce((total, change) => {
            const upload = [group.lead, ...group.members].find((map) => map.id === change.id);
            return total + (upload ? upload.analysis_keys.filter((other) => other !== key && !change.keys?.includes(other)).length : 0);
        }, 0);
        const name = view.analyses.find((analysis) => analysis.key === key)?.name ?? key;
        answer(group, changes);
        if (others > 0)
            onNotice?.(`Removed from “${name}” and ${others} linked ${others === 1 ? 'analysis' : 'analyses'}.`);
    }

    const list = {
        view,
        folder,
        disabled: disabled || busy,
        loadingId: busy ? acting : null,
        onMenu: (event: MouseEvent<HTMLElement>, group: Group, from: string | null, single: boolean) =>
            setMenu({ el: event.currentTarget, group, from, single }),
        onKind: (id: string, map_type: MapType) => onChange(id, { map_type }),
        onUnassign: (group: Group, from: string) => answer(group, unlinks(group, from, view)),
        onConfirm: (group: Group, key: string) => answer(group, confirm(group, key)),
        onReject: rejectOn,
    };

    return (
        <Stack spacing={2}>
            {problems.map((upload) => (
                <Alert
                    key={upload.id}
                    severity="error"
                    action={
                        <Button
                            color="inherit"
                            size="small"
                            disabled={list.disabled}
                            onClick={() => onRemoveFile(upload.id)}
                        >
                            Remove
                        </Button>
                    }
                >
                    {shownPath(upload, folder)}: {upload.problem ?? 'This file cannot be used.'}
                </Alert>
            ))}
            <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} alignItems="flex-start">
                <UnassignedColumn
                    groups={unassigned}
                    empty={view.uploads.length === 0 ? 'No files yet.' : 'Every map is on an analysis.'}
                    {...list}
                />
                <BoardColumn
                    id="analyses-heading"
                    title="Analyses"
                    flush
                    action={
                        <Link component="button" variant="body2" disabled={view.preview} onClick={() => onIssue(null)}>
                            An analysis is missing
                        </Link>
                    }
                >
                    <Typography variant="caption" color="text.secondary" sx={{ px: 1.5, py: 1 }}>
                        These are the analyses we found in your paper. Each map should sit on the analysis it belongs
                        to.
                    </Typography>
                    {view.issues.some((issue) => issue.reason === 'missing_analysis') && (
                        <Typography variant="caption" color="warning.main" sx={{ px: 2, py: 1 }}>
                            You told us an analysis is missing. Thank you.
                        </Typography>
                    )}
                    {view.analyses.map((analysis) => (
                        <AnalysisPanel
                            key={analysis.key}
                            analysis={analysis}
                            groups={analyses.get(analysis.key) ?? []}
                            issues={view.issues.filter((issue) => issue.analysis_key === analysis.key)}
                            preview={view.preview}
                            onIssue={() => onIssue(analysis.key)}
                            {...list}
                        />
                    ))}
                </BoardColumn>
            </Stack>
            <AnalysisMenu
                anchorEl={menu?.el ?? null}
                onClose={() => setMenu(null)}
                analyses={view.analyses.map((analysis) => ({
                    ...analysis,
                    count: view.uploads.filter((upload) => upload.analysis_keys.includes(analysis.key)).length,
                }))}
                current={menu?.from ?? null}
                fits={menu ? alerts(view).analysisOption[menu.group.lead.id] : undefined}
                original={
                    menu?.single
                        ? (keys) => originalKey({ ...menu.group.lead, analysis_keys: keys }, view)
                        : undefined
                }
                selected={menu?.single ? menu.group.lead.analysis_keys.filter((key) => analyses.has(key)) : undefined}
                onApply={
                    menu?.single
                        ? (keys) => {
                              // The author chose each of these, the ones it already held too.
                              answer(menu.group, [{ id: menu.group.lead.id, keys, confirm: keys }]);
                              setMenu(null);
                          }
                        : undefined
                }
                onSelect={(to) => {
                    if (!menu) return;
                    assign(menu.group, to, menu.from);
                    setMenu(null);
                }}
            />
        </Stack>
    );
}
