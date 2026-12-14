import { createContext, useContext } from 'react';

/** Who is signed in, and how to sign them out; absent when the app runs without sign-in (fixtures). */
export interface Account {
    name: string;
    signOut: () => void;
}

const AccountContext = createContext<Account | null>(null);

export const AccountProvider = AccountContext.Provider;

export const useAccount = () => useContext(AccountContext);
