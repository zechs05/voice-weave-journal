import { createContext, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { validateCanonicalPath } from '@/lib/canonicalPath';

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
      const { data } = await supabase
        .from('user_roles')
        .select('role')
        .eq('user_id', userId)
        .eq('role', 'admin')
        .maybeSingle();
      return !!data;
    } catch {
      return false;
    }
  };

  const backfillDisplayName = async (user: User) => {
    try {
      const { data: profile } = await supabase
        .from('profiles')
        .select('display_name')
        .eq('id', user.id)
        .maybeSingle();

      if (profile && !profile.display_name) {
        const name = user.user_metadata?.display_name
          || user.user_metadata?.full_name
          || user.user_metadata?.name;
        if (name) {
          await supabase
            .from('profiles')
            .update({ display_name: name })
            .eq('id', user.id);
        }
      }
    } catch {
      // silent fail
    }
  };

  const syncAccountTimezone = async (expectedUserId: string) => {
    try {
      const { data: { session: currentSession } } = await supabase.auth.getSession();
      if (currentSession?.user.id !== expectedUserId) return;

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

  const authGenerationRef = useRef(0);

  useEffect(() => {
    let disposed = false;
    let receivedAuthEvent = false;
    let pendingTimer: ReturnType<typeof setTimeout> | null = null;

    const applySession = (nextSession: Session | null) => {
      if (disposed) return;
      const generation = ++authGenerationRef.current;

      if (pendingTimer) {
        clearTimeout(pendingTimer);
        pendingTimer = null;
      }

      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      setLoading(false);

      if (!nextSession?.user) {
        setTimezoneReady(true);
        setIsAdmin(false);
        return;
      }

      setTimezoneReady(false);
      const userId = nextSession.user.id;
      pendingTimer = setTimeout(async () => {
        const [admin] = await Promise.all([
          checkAdminRole(userId),
          backfillDisplayName(nextSession.user),
          syncAccountTimezone(userId),
        ]);

        if (disposed || generation !== authGenerationRef.current) return;
        setIsAdmin(admin);
        setTimezoneReady(true);
      }, 0);
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => {
        receivedAuthEvent = true;
        applySession(nextSession);
      }
    );

    const initialGeneration = authGenerationRef.current;
    void supabase.auth.getSession()
      .then(({ data: { session: initialSession }, error }) => {
        if (disposed || receivedAuthEvent || authGenerationRef.current !== initialGeneration) return;

        if (isMissingRefreshTokenError(error)) {
          clearStaleAuthState();
          applySession(null);
          return;
        }

        applySession(initialSession);
      })
      .catch((error) => {
        if (disposed || receivedAuthEvent || authGenerationRef.current !== initialGeneration) return;
        if (isMissingRefreshTokenError(error)) clearStaleAuthState();
        applySession(null);
      });

    return () => {
      disposed = true;
      authGenerationRef.current += 1;
      if (pendingTimer) clearTimeout(pendingTimer);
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
