import { createContext, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { validateCanonicalPath } from '@/lib/canonicalPath';
import { isCurrentSessionRequest } from '@/lib/sessionRequestGuard';

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  timezoneReady: boolean;
  isAdmin: boolean;
  signUp: (email: string, password: string, displayName?: string, redirectUrl?: string) => Promise<{ error: Error | null }>;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [timezoneReady, setTimezoneReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const authRevision = useRef(0);
  const authEventReceived = useRef(false);
  const activeUserId = useRef<string | null>(null);

  const clearStaleAuthState = () => {
    if (typeof window === 'undefined') return;

    for (let i = window.localStorage.length - 1; i >= 0; i -= 1) {
      const key = window.localStorage.key(i);
      if (key?.startsWith('sb-') && key.endsWith('-auth-token')) {
        window.localStorage.removeItem(key);
      }
    }
  };

  const isMissingRefreshTokenError = (
    error: { message?: string; code?: string } | null | undefined
  ) => error?.code === 'refresh_token_not_found' || error?.message?.includes('Refresh Token Not Found');

  const checkAdminRole = async (userId: string): Promise<boolean> => {
    try {
      const { data, error } = await supabase
        .from('user_roles')
        .select('role')
        .eq('user_id', userId)
        .eq('role', 'admin')
        .maybeSingle();
      if (error) return false;
      return !!data;
    } catch {
      return false;
    }
  };

  const backfillDisplayName = async (currentUser: User) => {
    try {
      const { data: profile } = await supabase
        .from('profiles')
        .select('display_name')
        .eq('id', currentUser.id)
        .maybeSingle();

      if (profile && !profile.display_name) {
        const name = currentUser.user_metadata?.display_name
          || currentUser.user_metadata?.full_name
          || currentUser.user_metadata?.name;
        if (name) {
          await supabase
            .from('profiles')
            .update({ display_name: name })
            .eq('id', currentUser.id);
        }
      }
    } catch {
      // Profile backfill is best-effort and must not block authentication.
    }
  };

  const syncAccountTimezone = async () => {
    try {
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (!timezone) return;
      const { error } = await supabase.rpc('set_account_timezone', {
        p_timezone: timezone,
      });
      if (error) {
        console.warn('Unable to sync account time zone:', error.message);
      }
    } catch (error) {
      console.warn('Unable to detect or sync account time zone:', error);
    }
  };

  useEffect(() => {
    let disposed = false;

    const applySession = async (nextSession: Session | null, revision: number) => {
      if (disposed || revision !== authRevision.current) return;
      activeUserId.current = nextSession?.user?.id ?? null;
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      setLoading(false);

      if (!nextSession?.user) {
        setIsAdmin(false);
        setTimezoneReady(true);
        return;
      }

      setIsAdmin(false);
      setTimezoneReady(false);
      const currentUser = nextSession.user;
      const [admin] = await Promise.all([
        checkAdminRole(currentUser.id),
        backfillDisplayName(currentUser),
        syncAccountTimezone(),
      ]);

      if (!isCurrentSessionRequest(revision, authRevision.current, currentUser.id, activeUserId.current)) return;
      setIsAdmin(admin);
      setTimezoneReady(true);
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => {
        authEventReceived.current = true;
        const revision = ++authRevision.current;
        activeUserId.current = nextSession?.user?.id ?? null;

        // Update identity immediately. Defer Supabase calls until the auth
        // callback has released the client's internal auth lock.
        setSession(nextSession);
        setUser(nextSession?.user ?? null);
        setLoading(false);
        if (!nextSession?.user) {
          setIsAdmin(false);
          setTimezoneReady(true);
          return;
        }

        setIsAdmin(false);
        setTimezoneReady(false);
        setTimeout(() => {
          if (!disposed && revision === authRevision.current) {
            void applySession(nextSession, revision);
          }
        }, 0);
      }
    );

    const initialRevision = authRevision.current;
    supabase.auth.getSession()
      .then(async ({ data: { session: initialSession }, error }) => {
        // An auth event is authoritative if it arrived while getSession was
        // pending. Never let the slower initial read restore an older account.
        if (authEventReceived.current || authRevision.current !== initialRevision) return;

        if (isMissingRefreshTokenError(error)) {
          clearStaleAuthState();
          await applySession(null, ++authRevision.current);
          return;
        }

        await applySession(initialSession, ++authRevision.current);
      })
      .catch(async (error) => {
        if (authEventReceived.current || authRevision.current !== initialRevision) return;
        if (isMissingRefreshTokenError(error)) clearStaleAuthState();
        await applySession(null, ++authRevision.current);
      });

    return () => {
      disposed = true;
      authRevision.current += 1;
      activeUserId.current = null;
      subscription.unsubscribe();
    };
  }, []);

  const signUp = async (
    email: string,
    password: string,
    displayName?: string,
    redirectUrl?: string
  ) => {
    const rawNext = new URLSearchParams(window.location.search).get("next");
    const nextPath = validateCanonicalPath(rawNext, window.location.origin) ?? "/";
    const confirmationUrl = redirectUrl ?? `${window.location.origin}${nextPath}`;

    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: confirmationUrl,
        data: {
          display_name: displayName,
        },
      },
    });

    return { error: error as Error | null };
  };

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    return { error: error as Error | null };
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    clearStaleAuthState();
  };

  return (
    <AuthContext.Provider value={{ user, session, loading, timezoneReady, isAdmin, signUp, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
