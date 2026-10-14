import { createContext, useContext } from 'react'

/** Closes the sheet the view is in: what iOS calls `\.dismissModal`. `Sheet` provides it, `ModalHeader` reads it. */
export const DismissModal = createContext<(() => void) | null>(null)

export const useDismissModal = () => useContext(DismissModal)
