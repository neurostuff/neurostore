import { createContext, useContext } from 'react';

export type TNoteNextEdit = (keys: string[], note: string) => void;

export const NoteNextEditContext = createContext<TNoteNextEdit>(() => {});

export const useNoteNextDecisionEdit = () => useContext(NoteNextEditContext);
