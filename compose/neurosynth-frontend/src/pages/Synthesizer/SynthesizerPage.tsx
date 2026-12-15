import { useAuth0 } from '@auth0/auth0-react';
import {
    Close,
    MenuBook,
    OpenInNew,
    PlayArrow,
    PlayCircleOutline,
} from '@mui/icons-material';
import {
    Alert,
    Box,
    Button,
    Dialog,
    DialogContent,
    DialogTitle,
    IconButton,
    Link,
    Stack,
    Tab,
    Tabs,
    Typography,
} from '@mui/material';
import CodeSnippet from 'components/CodeSnippet/CodeSnippet';
import { SYNTHESIZER_TINT } from 'components/Hub/Hub.consts';
import useAuthenticate from 'hooks/useAuthenticate';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePageMetadata, usePrerenderReady } from '../../../seo/hooks';
import { INTRO_SEEN_KEY } from './SynthesizerPage.consts';

/**
 * Where the Hub's "Build one with Synthesizer" destination leads. Synthesizer is a plugin for
 * the user's coding agent, which runs the systematic review locally and uploads the finished
 * project to Neurosynth.
 */

const DOCS_URL = 'https://neurostuff.github.io/synthesizer/';
const QUICKSTART_URL = `${DOCS_URL}quickstart/`;
const MODES_URL = `${DOCS_URL}modes/`;
const PREPRINT_URL = 'https://www.biorxiv.org/content/10.64898/2026.11.24.769029v1';
const CLAUDE_CLI_URL = 'https://code.claude.com/docs/en/quickstart';
const REPO_URL = 'https://github.com/neurostuff/synthesizer';
// The overview video lives with the documentation, so a new cut shows here too.
const VIDEO_URL = `${DOCS_URL}assets/synthesizer-intro.mp4`;
const VIDEO_POSTER_URL = `${DOCS_URL}assets/synthesizer-intro-poster.png`;

// Aligns with the navbar width across desktop and mobile.
const CONTENT_WIDTH = { width: { xs: '90%', md: '80%' }, marginX: 'auto' } as const;

// Strict 3-size body scale below the hero H1 (never below 13px).
const TYPE = {
    heading: '1.125rem', // 18px step & section headings
    body: '0.9375rem', // 15px primary prose
    meta: '0.8125rem', // 13px notes, controls, helper links
} as const;

const TRANSITION_INTERACTIVE = {
    transition: 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1), border-color 180ms cubic-bezier(0.22, 1, 0.36, 1), background-color 180ms cubic-bezier(0.22, 1, 0.36, 1)',
    '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
};

const introSeen = () => {
    try {
        return !!window.localStorage.getItem(INTRO_SEEN_KEY);
    } catch {
        return true;
    }
};

const markIntroSeen = () => {
    try {
        window.localStorage.setItem(INTRO_SEEN_KEY, new Date().toISOString());
    } catch {
        // Storage is off: the video simply opens again next time.
    }
};

const IntroVideoDialog = ({ open, onClose }: { open: boolean; onClose: () => void }) => (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth aria-labelledby="synthesizer-intro-title">
        <DialogTitle id="synthesizer-intro-title" sx={{ paddingRight: 6, fontSize: TYPE.heading, fontWeight: 600 }}>
            Synthesizer overview
            <IconButton aria-label="Close" onClick={onClose} sx={{ position: 'absolute', right: 8, top: 8 }}>
                <Close />
            </IconButton>
        </DialogTitle>
        <DialogContent sx={{ pb: 3 }}>
            <Box
                component="video"
                controls
                playsInline
                preload="metadata"
                poster={VIDEO_POSTER_URL}
                src={VIDEO_URL}
                aria-label="Synthesizer overview video"
                sx={{ width: '100%', borderRadius: 1.5, backgroundColor: 'common.black', display: 'block' }}
            />
        </DialogContent>
    </Dialog>
);

interface AgentOption {
    id: string;
    label: string;
    snippetTitle: string;
    lines: string[];
    installNote: string;
    openFolderTip: string;
}

const INSTALL: AgentOption[] = [
    {
        id: 'claude',
        label: 'Claude',
        snippetTitle: 'Run in a terminal (works for Claude Code and the Claude desktop app)',
        lines: [
            'claude plugin marketplace add neurostuff/synthesizer',
            'claude plugin install synthesizer@synthesizer',
        ],
        installNote:
            'Installs for your user account, so it works in both Claude Code and the Claude desktop app Code tab.',
        openFolderTip:
            'Open your reviews folder in the Claude desktop app (Code tab, New +) or run claude from inside that folder in a terminal.',
    },
    {
        id: 'codex',
        label: 'Codex',
        snippetTitle: 'Run in a terminal (works for Codex CLI and the Codex desktop app)',
        lines: [
            'codex plugin marketplace add https://github.com/neurostuff/synthesizer',
            'codex plugin add synthesizer@synthesizer',
        ],
        installNote: 'Works in both the Codex desktop app and Codex CLI with your existing ChatGPT plan.',
        openFolderTip:
            'Open your reviews folder as a project in the Codex desktop app, or run codex from inside that folder in a terminal.',
    },
    {
        id: 'other',
        label: 'Other agents',
        snippetTitle: 'One-line workspace setup (Antigravity, Cursor, Gemini CLI, or when plugins are blocked)',
        lines: [
            'curl -fsSL https://raw.githubusercontent.com/neurostuff/synthesizer/main/install.sh | bash -s -- ./reviews',
        ],
        installNote:
            'Creates a reviews folder with Synthesizer, an isolated Python environment, and linked skills for any supported agent. On Windows, run inside WSL.',
        openFolderTip:
            'Open the ./reviews folder in Antigravity or Cursor, or run your agent CLI (such as gemini) from inside it.',
    },
];

const ASK = 'Use the cbma-review skill to plan a meta-analysis of emotion regulation';

const WORKFLOW_STAGES = [
    {
        title: 'Plan in plain language',
        detail: 'Refine your scope and meta-analyses in two short rounds. By default, judges screen NeuroStore records with pre-extracted coordinates, so no PDF downloads are required.',
    },
    {
        title: 'Audit a small pilot',
        detail: 'Inspect a sample of screening decisions and supporting quotes in a local review page, then refine criteria before screening the full literature.',
    },
    {
        title: 'Synthesize brain maps',
        detail: 'Parallel judges finish screening and analysis selection, then compute consensus brain maps and a shareable report locally.',
    },
];

const StepSection = ({
    stepNumber,
    title,
    children,
}: {
    stepNumber: number;
    title: string;
    children: React.ReactNode;
}) => (
    <Box
        sx={{
            backgroundColor: 'background.paper',
            border: '1px solid',
            borderColor: 'divider',
            borderRadius: 2,
            p: { xs: 2.5, md: 3.5 },
        }}
    >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 2 }}>
            <Box
                component="span"
                sx={{
                    width: 28,
                    height: 28,
                    borderRadius: '50%',
                    backgroundColor: 'primary.main',
                    color: 'primary.contrastText',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: TYPE.meta,
                    fontWeight: 700,
                    fontVariantNumeric: 'tabular-nums',
                    flexShrink: 0,
                }}
            >
                {stepNumber}
            </Box>
            <Typography
                component="h2"
                sx={{
                    fontSize: TYPE.heading,
                    fontWeight: 600,
                    letterSpacing: '-0.015em',
                    color: 'text.primary',
                }}
            >
                {title}
            </Typography>
        </Box>
        {children}
    </Box>
);

const SynthesizerPage = () => {
    usePageMetadata({
        title: 'Synthesizer | Neuroimaging meta-analysis with your coding agent',
        description:
            'Run a systematic neuroimaging meta-analysis inside your coding agent and upload the finished review to Neurosynth.',
        canonicalPath: '/synthesizer',
    });
    usePrerenderReady(true);

    const [agent, setAgent] = useState(INSTALL[0].id);
    const install = INSTALL.find((option) => option.id === agent) ?? INSTALL[0];
    const { isAuthenticated } = useAuth0();
    const { handleLogin } = useAuthenticate();
    const navigate = useNavigate();

    // Shown once, on a first visit; the button and preview tile below open it again. Not for prerendering bots.
    const [videoOpen, setVideoOpen] = useState(() => !introSeen() && !navigator.webdriver);
    const closeVideo = () => {
        markIntroSeen();
        setVideoOpen(false);
    };

    return (
        <Box sx={{ pb: 8 }}>
            {/* Top Neurosynth-blue opening band with direct headline, primary action, and clickable overview video preview */}
            <Box
                sx={{
                    background: 'linear-gradient(135deg, #023e8a 0%, #0077b6 62%, #0096c7 100%)',
                    borderBottom: `3px solid ${SYNTHESIZER_TINT}`,
                    py: { xs: 4, md: 5 },
                }}
            >
                <Box
                    sx={{
                        ...CONTENT_WIDTH,
                        display: 'grid',
                        gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1.35fr) minmax(280px, 430px)' },
                        gap: { xs: 3, md: 4.5 },
                        alignItems: 'center',
                    }}
                >
                    <Box>
                        <Typography
                            variant="h1"
                            sx={{
                                color: 'primary.contrastText',
                                fontWeight: 700,
                                fontSize: { xs: '1.875rem', md: '2.35rem' },
                                letterSpacing: '-0.025em',
                                lineHeight: 1.15,
                                maxWidth: '24ch',
                            }}
                        >
                            Build a meta-analysis with your coding agent
                        </Typography>
                        <Typography
                            sx={{
                                color: 'rgba(255, 255, 255, 0.94)',
                                fontSize: '1.0625rem',
                                fontWeight: 400,
                                lineHeight: 1.55,
                                maxWidth: '52ch',
                                mt: 1.5,
                            }}
                        >
                            Synthesizer runs a coordinate-based meta-analysis inside Claude, Codex, or Gemini, then
                            uploads your finished review and brain maps to Neurosynth.
                        </Typography>
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, mt: 2.75 }}>
                            <Button
                                variant="contained"
                                disableElevation
                                size="large"
                                startIcon={<MenuBook />}
                                href={QUICKSTART_URL}
                                target="_blank"
                                rel="noreferrer"
                                sx={{
                                    backgroundColor: 'common.white',
                                    color: 'primary.dark',
                                    fontWeight: 600,
                                    textTransform: 'none',
                                    fontSize: TYPE.body,
                                    px: 2.5,
                                    '&:hover': { backgroundColor: '#f1f5f9' },
                                }}
                            >
                                Read the quick start
                            </Button>
                            <Button
                                variant="outlined"
                                size="large"
                                startIcon={<PlayCircleOutline />}
                                onClick={() => setVideoOpen(true)}
                                sx={{
                                    color: 'primary.contrastText',
                                    borderColor: 'rgba(255, 255, 255, 0.6)',
                                    fontWeight: 500,
                                    textTransform: 'none',
                                    fontSize: TYPE.body,
                                    px: 2.25,
                                    '&:hover': {
                                        borderColor: 'common.white',
                                        backgroundColor: 'rgba(255, 255, 255, 0.1)',
                                    },
                                }}
                            >
                                Watch the overview
                            </Button>
                        </Box>
                    </Box>

                    {/* Clickable overview video poster preview */}
                    <Box
                        component="button"
                        type="button"
                        onClick={() => setVideoOpen(true)}
                        aria-label="Play Synthesizer overview video"
                        sx={{
                            position: 'relative',
                            display: 'block',
                            width: '100%',
                            aspectRatio: '16 / 9',
                            padding: 0,
                            borderRadius: 2,
                            overflow: 'hidden',
                            border: '1px solid rgba(255, 255, 255, 0.28)',
                            backgroundColor: '#0b192c',
                            cursor: 'pointer',
                            boxShadow: '0 16px 36px rgba(2, 24, 54, 0.3)',
                            ...TRANSITION_INTERACTIVE,
                            '&:hover': {
                                transform: 'translateY(-2px)',
                                borderColor: 'rgba(255, 255, 255, 0.72)',
                            },
                            '&:focus-visible': {
                                outline: '3px solid #ffffff',
                                outlineOffset: '3px',
                            },
                        }}
                    >
                        <Box
                            component="img"
                            src={VIDEO_POSTER_URL}
                            alt="Synthesizer overview video preview"
                            sx={{
                                width: '100%',
                                height: '100%',
                                objectFit: 'cover',
                                display: 'block',
                            }}
                        />
                        <Box
                            sx={{
                                position: 'absolute',
                                inset: 0,
                                background: 'radial-gradient(circle at center, rgba(2, 24, 54, 0.28) 0%, rgba(2, 24, 54, 0.04) 55%)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                            }}
                        >
                            <Box
                                sx={{
                                    width: 54,
                                    height: 54,
                                    borderRadius: '50%',
                                    backgroundColor: 'rgba(255, 255, 255, 0.94)',
                                    color: 'primary.dark',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    boxShadow: '0 8px 24px rgba(2, 24, 54, 0.38)',
                                }}
                            >
                                <PlayArrow sx={{ fontSize: '1.9rem', ml: 0.25 }} />
                            </Box>
                        </Box>
                    </Box>
                </Box>
            </Box>

            {/* Main progressive quickstart body */}
            <Box sx={{ ...CONTENT_WIDTH, pt: 3.5 }}>
                <Stack spacing={3}>
                    {/* Concise prerequisite strip */}
                    <Box
                        sx={{
                            borderLeft: '3px solid',
                            borderColor: 'primary.main',
                            backgroundColor: '#f8fafc',
                            borderRadius: '0 8px 8px 0',
                            px: 2.25,
                            py: 1.5,
                        }}
                    >
                        <Typography sx={{ fontSize: TYPE.body, color: 'text.primary', lineHeight: 1.55 }}>
                            <strong>Before you start:</strong> you need a coding agent you are signed into (not a plain
                            chat window). Judges run under your existing subscription with no API key required, and the
                            Python environment sets itself up automatically on first run.
                        </Typography>
                    </Box>

                    {/* Step 1: Install */}
                    <StepSection stepNumber={1} title="Install Synthesizer">
                        <Typography sx={{ fontSize: TYPE.body, color: 'text.secondary', mb: 2, maxWidth: '65ch' }}>
                            Choose your coding agent below. We test Synthesizer most thoroughly on Claude and Codex.
                        </Typography>
                        <Tabs
                            value={agent}
                            onChange={(_, value) => setAgent(value)}
                            sx={{
                                minHeight: 40,
                                borderBottom: '1px solid',
                                borderColor: 'divider',
                                mb: 2,
                                '& .MuiTab-root': {
                                    textTransform: 'none',
                                    fontSize: TYPE.body,
                                    fontWeight: 500,
                                    minHeight: 40,
                                    px: 2,
                                    color: 'text.secondary',
                                },
                                '& .Mui-selected': {
                                    color: 'primary.main',
                                    fontWeight: 600,
                                },
                            }}
                        >
                            {INSTALL.map((option) => (
                                <Tab key={option.id} value={option.id} label={option.label} />
                            ))}
                        </Tabs>

                        <CodeSnippet title={install.snippetTitle} linesOfCode={install.lines} />

                        <Typography sx={{ fontSize: TYPE.meta, color: 'text.secondary', mt: 1.5, lineHeight: 1.5 }}>
                            {install.installNote}
                        </Typography>

                        {agent === 'claude' && (
                            <Alert
                                severity="info"
                                sx={{
                                    mt: 2,
                                    fontSize: TYPE.meta,
                                    alignItems: 'flex-start',
                                    '& .MuiAlert-message': { py: 0.25 },
                                }}
                            >
                                Installing the{' '}
                                <Link href={CLAUDE_CLI_URL} target="_blank" rel="noreferrer" fontWeight={600}>
                                    Claude Code CLI
                                </Link>{' '}
                                is recommended even if you work in the Claude desktop app, since it simplifies plugin
                                setup and enables more parallel judges. If plugin marketplaces are blocked on your plan,
                                switch to the <strong>Other agents</strong> tab for the one-line workspace setup.
                            </Alert>
                        )}
                    </StepSection>

                    {/* Step 2: Run the review */}
                    <StepSection stepNumber={2} title="Open a folder and describe your topic">
                        <Typography sx={{ fontSize: TYPE.body, color: 'text.primary', mb: 1.5, maxWidth: '65ch' }}>
                            {install.openFolderTip} Then describe the meta-analysis you want to run, naming the{' '}
                            <code>cbma-review</code> skill so your agent loads Synthesizer:
                        </Typography>

                        <CodeSnippet title="Prompt to your agent" linesOfCode={[ASK]} />

                        <Typography sx={{ fontSize: TYPE.meta, color: 'text.secondary', mt: 1.25 }}>
                            Your agent automatically creates a project subfolder (such as{' '}
                            <code>emotion_regulation/</code>) and tracks every step locally.
                        </Typography>

                        {/* Clean 3-column workflow summary directly inside Step 2 (no nested cards) */}
                        <Box
                            sx={{
                                display: 'grid',
                                gridTemplateColumns: { xs: '1fr', md: 'repeat(3, minmax(0, 1fr))' },
                                gap: { xs: 2, md: 3 },
                                mt: 3,
                                pt: 2.5,
                                borderTop: '1px solid',
                                borderColor: 'divider',
                            }}
                        >
                            {WORKFLOW_STAGES.map((stage) => (
                                <Box key={stage.title}>
                                    <Typography
                                        sx={{
                                            fontSize: TYPE.body,
                                            fontWeight: 600,
                                            color: 'text.primary',
                                            mb: 0.5,
                                        }}
                                    >
                                        {stage.title}
                                    </Typography>
                                    <Typography sx={{ fontSize: TYPE.meta, color: 'text.secondary', lineHeight: 1.55 }}>
                                        {stage.detail}
                                    </Typography>
                                </Box>
                            ))}
                        </Box>
                    </StepSection>

                    {/* Step 3: Upload to Neurosynth */}
                    <StepSection stepNumber={3} title="Upload to Neurosynth">
                        <Typography
                            sx={{ fontSize: TYPE.body, color: 'text.primary', lineHeight: 1.6, maxWidth: '65ch' }}
                        >
                            When your review finishes, ask your agent to push it to Neurosynth and sign in with your
                            account. It starts private until you publish it, carries a <strong>Synthesizer</strong>{' '}
                            badge, and includes every screening and selection decision on its Review tab. Source
                            articles and local working files stay on your computer.
                        </Typography>
                        <Box sx={{ mt: 2.5 }}>
                            {isAuthenticated ? (
                                <Button
                                    variant="contained"
                                    disableElevation
                                    onClick={() => navigate('/projects')}
                                    sx={{ textTransform: 'none', fontSize: TYPE.body, fontWeight: 600, px: 2.5 }}
                                >
                                    Go to my projects
                                </Button>
                            ) : (
                                <Button
                                    variant="contained"
                                    disableElevation
                                    onClick={() => handleLogin()}
                                    sx={{ textTransform: 'none', fontSize: TYPE.body, fontWeight: 600, px: 2.5 }}
                                >
                                    Sign in or create an account
                                </Button>
                            )}
                        </Box>
                    </StepSection>

                    {/* Quiet reference links & validation note */}
                    <Box
                        sx={{
                            display: 'flex',
                            flexWrap: 'wrap',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 2,
                            pt: 2,
                            borderTop: '1px solid',
                            borderColor: 'divider',
                        }}
                    >
                        <Typography sx={{ fontSize: TYPE.meta, color: 'text.secondary' }}>
                            Validated across 27 published neuroimaging meta-analyses (
                            <Link href={PREPRINT_URL} target="_blank" rel="noreferrer">
                                bioRxiv preprint
                            </Link>
                            ).
                        </Typography>
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2.5, fontSize: TYPE.meta }}>
                            <Link href={DOCS_URL} target="_blank" rel="noreferrer">
                                Documentation <OpenInNew sx={{ fontSize: '0.85rem', verticalAlign: 'middle' }} />
                            </Link>
                            <Link href={MODES_URL} target="_blank" rel="noreferrer">
                                Choosing a mode <OpenInNew sx={{ fontSize: '0.85rem', verticalAlign: 'middle' }} />
                            </Link>
                            <Link href={REPO_URL} target="_blank" rel="noreferrer">
                                Source on GitHub <OpenInNew sx={{ fontSize: '0.85rem', verticalAlign: 'middle' }} />
                            </Link>
                        </Box>
                    </Box>
                </Stack>
            </Box>

            <IntroVideoDialog open={videoOpen} onClose={closeVideo} />
        </Box>
    );
};

export default SynthesizerPage;
