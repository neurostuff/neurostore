import { useAuth0 } from '@auth0/auth0-react';
import { AutoAwesome, Close, MenuBook, OpenInNew, PlayCircleOutline } from '@mui/icons-material';
import {
    Box,
    Button,
    Card,
    CardContent,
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
import useAuthenticate from 'hooks/useAuthenticate';
import { SYNTHESIZER_TINT } from 'components/Hub/Hub.consts';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { INTRO_SEEN_KEY } from './SynthesizerPage.consts';
import { usePageMetadata, usePrerenderReady } from '../../../seo/hooks';

/**
 * Where the Hub's "Build one with Synthesizer" destination leads. Synthesizer is not run here:
 * it is a plugin for the user's own coding agent, which runs the review on their computer and
 * pushes the finished project back to this site. This page says how to start, and what comes
 * back.
 */

const DOCS_URL = 'https://neurostuff.github.io/synthesizer/';
const QUICKSTART_URL = `${DOCS_URL}quickstart/`;
const REPO_URL = 'https://github.com/neurostuff/synthesizer';
// The overview video lives with the documentation, so a new cut shows here too.
const VIDEO_URL = `${DOCS_URL}assets/synthesizer-intro.mp4`;
const VIDEO_POSTER_URL = `${DOCS_URL}assets/synthesizer-intro-poster.png`;

// The navbar's width, so the page lines up with the logo and menu.
const CONTENT_WIDTH = { width: { xs: '90%', md: '80%' }, marginX: 'auto' } as const;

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
        <DialogTitle id="synthesizer-intro-title" sx={{ paddingRight: 6 }}>
            Synthesizer in two and a half minutes
            <IconButton aria-label="Close" onClick={onClose} sx={{ position: 'absolute', right: 8, top: 8 }}>
                <Close />
            </IconButton>
        </DialogTitle>
        <DialogContent>
            <Box
                component="video"
                controls
                playsInline
                preload="metadata"
                poster={VIDEO_POSTER_URL}
                src={VIDEO_URL}
                aria-label="Synthesizer overview video"
                sx={{ width: '100%', borderRadius: 1, backgroundColor: 'common.black' }}
            />
        </DialogContent>
    </Dialog>
);

const INSTALL: { id: string; label: string; title: string; lines: string[] }[] = [
    {
        id: 'claude',
        label: 'Claude',
        title: 'Claude Code or the Claude desktop app (Code tab), in a terminal',
        lines: [
            'claude plugin marketplace add neurostuff/synthesizer',
            'claude plugin install synthesizer@synthesizer',
        ],
    },
    {
        id: 'codex',
        label: 'Codex',
        title: 'Codex CLI or the Codex desktop app, in a terminal',
        lines: [
            'codex plugin marketplace add https://github.com/neurostuff/synthesizer',
            'codex plugin add synthesizer@synthesizer',
        ],
    },
    {
        id: 'other',
        label: 'Any agent',
        title: 'A ready workspace for any supported agent, when plugins are not available',
        lines: [
            'curl -fsSL https://raw.githubusercontent.com/neurostuff/synthesizer/main/install.sh | bash -s -- ~/reviews',
        ],
    },
];

const ASK = 'Use the cbma-review skill to plan a meta-analysis of emotion regulation in ./emotion_regulation';

const Step = ({ n, title, children }: { n: number; title: string; children: React.ReactNode }) => (
    <Card variant="outlined">
        <CardContent>
            <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'baseline', marginBottom: 1 }}>
                <Typography sx={{ fontWeight: 800, color: 'primary.main', fontSize: '1.5rem', lineHeight: 1 }}>
                    {n}
                </Typography>
                <Typography variant="h6">{title}</Typography>
            </Box>
            {children}
        </CardContent>
    </Card>
);

const SynthesizerPage = () => {
    usePageMetadata({
        title: 'Synthesizer | Neuroimaging meta-analysis with your own agent',
        description:
            'Synthesizer runs a systematic neuroimaging review inside your coding agent and brings the finished meta-analysis back here.',
        canonicalPath: '/synthesizer',
    });
    usePrerenderReady(true);
    const [agent, setAgent] = useState(INSTALL[0].id);
    const install = INSTALL.find((option) => option.id === agent) ?? INSTALL[0];
    const { isAuthenticated } = useAuth0();
    const { handleLogin } = useAuthenticate();
    const navigate = useNavigate();
    // Shown once, on a first visit; the button below opens it again. Not for prerendering bots.
    const [videoOpen, setVideoOpen] = useState(() => !introSeen() && !navigator.webdriver);
    const closeVideo = () => {
        markIntroSeen();
        setVideoOpen(false);
    };

    return (
        <Box>
            <Box sx={{ backgroundColor: 'primary.main', paddingY: { xs: 4, md: 6 } }}>
                <Box sx={CONTENT_WIDTH}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, marginBottom: 1 }}>
                        <AutoAwesome sx={{ color: SYNTHESIZER_TINT }} />
                        <Typography sx={{ color: SYNTHESIZER_TINT, fontWeight: 700, letterSpacing: '0.04em' }}>
                            SYNTHESIZER
                        </Typography>
                    </Box>
                    <Typography
                        variant="h1"
                        sx={{
                            color: 'primary.contrastText',
                            fontWeight: 800,
                            fontSize: '2rem',
                            letterSpacing: '-0.02em',
                        }}
                    >
                        Build a meta-analysis with your own agent
                    </Typography>
                    <Typography
                        variant="h6"
                        sx={{ color: 'primary.contrastText', opacity: 0.9, maxWidth: '52rem', mt: 1 }}
                    >
                        Synthesizer is a plugin for the coding agent you already use: Claude, Codex or Gemini. You
                        describe your question; the agent plans the review with you, screens the studies in NeuroStore
                        against criteria you register, chooses the analyses and makes the brain maps on your computer.
                        Then it brings the finished meta-analysis here.
                    </Typography>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, marginTop: 3 }}>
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
                                color: 'primary.main',
                                '&:hover': { backgroundColor: 'grey.100' },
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
                                borderColor: 'primary.contrastText',
                                '&:hover': {
                                    borderColor: 'primary.contrastText',
                                    backgroundColor: 'rgba(255,255,255,0.08)',
                                },
                            }}
                        >
                            Watch the overview (2 min)
                        </Button>
                    </Box>
                </Box>
            </Box>

            <Box sx={CONTENT_WIDTH}>
                <Stack spacing={2} sx={{ paddingY: 4, maxWidth: '64rem' }}>
                    <Step n={1} title="Install it in your agent">
                        <Tabs value={agent} onChange={(_, value) => setAgent(value)} sx={{ marginBottom: 1 }}>
                            {INSTALL.map((option) => (
                                <Tab key={option.id} value={option.id} label={option.label} />
                            ))}
                        </Tabs>
                        <CodeSnippet title={install.title} linesOfCode={install.lines} />
                    </Step>

                    <Step n={2} title="Ask for a review">
                        <Typography variant="body1" gutterBottom>
                            Open an empty folder in your agent and ask, in your own words:
                        </Typography>
                        <CodeSnippet title="To your agent" linesOfCode={[ASK]} />
                        <Typography variant="body2" sx={{ color: 'muted.main', marginTop: 1 }}>
                            It asks a few planning questions, runs a small pilot and opens a page where you check its
                            decisions before it reads the whole literature. It runs on your agent subscription: no API
                            key.
                        </Typography>
                    </Step>

                    <Step n={3} title="Bring it here">
                        <Typography variant="body1">
                            When the review is done, the agent asks you to sign in with the account you use here, and
                            adds the review to your projects: private until you publish it, marked{' '}
                            <strong>Synthesizer</strong>, with every screening and selection decision on its Review tab.
                            The articles, the agent's working files and your own checks stay on your computer.
                        </Typography>
                        <Box sx={{ marginTop: 2 }}>
                            {isAuthenticated ? (
                                <Button variant="contained" disableElevation onClick={() => navigate('/projects')}>
                                    Go to my projects
                                </Button>
                            ) : (
                                <Button variant="contained" disableElevation onClick={() => handleLogin()}>
                                    Sign in or create an account
                                </Button>
                            )}
                        </Box>
                    </Step>

                    <Box sx={{ display: 'flex', gap: 3, paddingTop: 1 }}>
                        <Link href={DOCS_URL} target="_blank" rel="noreferrer">
                            Documentation <OpenInNew sx={{ fontSize: '0.9rem', verticalAlign: 'middle' }} />
                        </Link>
                        <Link href={REPO_URL} target="_blank" rel="noreferrer">
                            Source on GitHub <OpenInNew sx={{ fontSize: '0.9rem', verticalAlign: 'middle' }} />
                        </Link>
                    </Box>
                </Stack>
            </Box>
            <IntroVideoDialog open={videoOpen} onClose={closeVideo} />
        </Box>
    );
};

export default SynthesizerPage;
