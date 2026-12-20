import { createContext, useContext, useEffect, useState } from 'react';
import { api, getStoredUser, getToken, setStoredUser, setToken } from './api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(getStoredUser);
  const [booting, setBooting] = useState(Boolean(getToken()));

  useEffect(() => {
    let cancelled = false;

    async function hydrate() {
      if (!getToken()) {
        setBooting(false);
        return;
      }
      try {
        const { user: fresh } = await api.get('/me');
        if (!cancelled) {
          setUser(fresh);
          setStoredUser(fresh);
        }
      } catch {
        if (!cancelled) {
          setToken(null);
          setStoredUser(null);
          setUser(null);
        }
      } finally {
        if (!cancelled) setBooting(false);
      }
    }

    hydrate();
    return () => {
      cancelled = true;
    };
  }, []);

  async function signIn(email, password) {
    const result = await api.post('/auth/login', { email, password });
    setToken(result.token);
    setStoredUser(result.user);
    setUser(result.user);
    return result.user;
  }

  function signOut() {
    setToken(null);
    setStoredUser(null);
    setUser(null);
  }

  return (
    <AuthContext.Provider value={{ user, booting, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
