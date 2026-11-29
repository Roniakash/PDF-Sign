import { createContext, useContext } from 'react'
import type { User } from './types'

export type AuthMode = 'login' | 'register'

export interface AuthState {
  /** The logged-in user, or null for a guest. */
  user: User | null
  /** Open the log in / register dialog. */
  openAuth: (mode?: AuthMode) => void
}

export const AuthContext = createContext<AuthState>({ user: null, openAuth: () => {} })

export const useAuth = () => useContext(AuthContext)
