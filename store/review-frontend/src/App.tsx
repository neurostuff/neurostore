import { Box, Typography } from '@mui/material';
import { QueryClientProvider } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { useAccount } from './account';
import { SignOutButton } from './SignOutButton';
import { ApiProvider, createQueryClient } from './api/context';
import { ROLE_MESSAGE, watchForbidden, type ReviewApi } from './api/reviewApi';
import { PaperListPage } from './pages/PaperListPage';
import { ReviewPage } from './pages/ReviewPage';

function Forbidden() {
    const account = useAccount();
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, p: 6 }}>
            <Typography variant="h6" component="p">
                {ROLE_MESSAGE}
            </Typography>
            {account && (
                <>
                    <Typography variant="body2">
                        Signed in as {account.name}. Sign out to use another account.
                    </Typography>
                    <SignOutButton />
                </>
            )}
        </Box>
    );
}

export function AppRoutes({ api }: { api: ReviewApi }) {
    const [queryClient] = useState(createQueryClient);
    const [forbidden, setForbidden] = useState(false);
    const watched = useMemo(() => watchForbidden(api, () => setForbidden(true)), [api]);
    if (forbidden) return <Forbidden />;
    return (
        <QueryClientProvider client={queryClient}>
            <ApiProvider api={watched}>
                <Routes>
                    <Route path="/" element={<PaperListPage />} />
                    <Route path="/papers/:id" element={<ReviewPage />} />
                </Routes>
            </ApiProvider>
        </QueryClientProvider>
    );
}

export function App({ api }: { api: ReviewApi }) {
    return (
        <BrowserRouter basename="/review">
            <AppRoutes api={api} />
        </BrowserRouter>
    );
}
