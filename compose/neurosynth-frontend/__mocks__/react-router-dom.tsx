import { vi } from 'vitest';
import { LinkProps, NavigateProps } from 'react-router-dom';

const useParams = vi.fn().mockReturnValue({
    projectId: 'test-project-id',
});

const useNavigate = vi.fn().mockReturnValue(vi.fn());

const useLocation = vi.fn().mockReturnValue({
    location: {
        search: '',
    },
});

const Navigate = ({ to, replace, state }: NavigateProps) => {
    return (
        <>
            <div data-testid="to">{to}</div>
            <div data-testid="replace">{replace}</div>
            <div data-testid="state">{JSON.stringify(state)}</div>
        </>
    );
};

const Link = ({ to, children, ...props }: LinkProps) => (
    <a href={typeof to === 'string' ? to : to.pathname} {...props}>
        {children}
    </a>
);

export { useNavigate, useLocation, useParams, Navigate, Link };
