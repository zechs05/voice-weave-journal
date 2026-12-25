import { createContext, useContext, useEffect, useLayoutEffect, useState, useCallback, useRef, ReactNode } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { isCurrentSessionRequest } from '@/lib/sessionRequestGuard';

// Stripe product/price mapping
export const SUBSCRIPTION_TIERS = {
  monthly: {
    lookup_key: "soul_journal_premium_monthly",
    price: 9.99,
    interval: "month" as const,
    label: "Monthly",
  },
  yearly: {
    lookup_key: "soul_journal_premium_yearly",
    price: 69.99,
    interval: "year" as const,
    label: "Yearly",
    effectiveMonthly: 5.83,
  },
} as const;

// Free tier limits
export const FREE_LIMITS = {
  textEntriesPerDay: 2,
  audioEntriesPerWeek: 1,
  aiCoachingCallsPerMonth: 10,
  detailedInsights: false,
  bookExport: false,
  premiumThemes: false,
} as const;

// Premium entitlements
export const PREMIUM_ENTITLEMENTS = {
  textEntriesPerDay: Infinity,
  audioEntriesPerWeek: Infinity,
  aiCoachingCallsPerMonth: Infinity,
  detailedInsights: true,
  bookExport: true,
  premiumThemes: true,
} as const;

interface SubscriptionState {
  subscribed: boolean;
  planType: string | null;
  subscriptionEnd: string | null;
  isManualGrant: boolean;
  loading: boolean;
}

interface SubscriptionContextType extends SubscriptionState {
  checkSubscription: () => Promise<void>;
  isPremium: boolean;
  limits: typeof FREE_LIMITS | typeof PREMIUM_ENTITLEMENTS;
  canUseFeature: (feature: keyof typeof FREE_LIMITS) => boolean;
}

const EMPTY_SUBSCRIPTION: SubscriptionState = {
  subscribed: false,
  planType: null,
  subscriptionEnd: null,
  isManualGrant: false,
  loading: false,
};

const SubscriptionContext = createContext<SubscriptionContextType | undefined>(undefined);

export const SubscriptionProvider = ({ children }: { children: ReactNode }) => {
  const { user, session } = useAuth();
  const [state, setState] = useState<SubscriptionState>({
    ...EMPTY_SUBSCRIPTION,
    loading: true,
  });
  const requestGeneration = useRef(0);
  const activeUserId = useRef<string | null>(user?.id ?? null);

  useLayoutEffect(() => {
    activeUserId.current = user?.id ?? null;
    requestGeneration.current += 1;
  }, [user?.id]);

  const checkSubscription = useCallback(async () => {
    const requestId = ++requestGeneration.current;
    const requestedUserId = user?.id ?? null;
    const accessToken = session?.access_token;

    if (!requestedUserId || !accessToken) {
      if (requestId === requestGeneration.current) {
        setState({ ...EMPTY_SUBSCRIPTION });
      }
      return;
    }

    setState((current) => ({
      ...current,
      subscribed: false,
      planType: null,
      subscriptionEnd: null,
      isManualGrant: false,
      loading: true,
    }));

    try {
      const { data, error } = await supabase.functions.invoke('check-subscription', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      // A slower response from a previous account must never grant access to
      // the account currently signed in.
      if (!isCurrentSessionRequest(requestId, requestGeneration.current, requestedUserId, activeUserId.current)) return;
      if (error) throw error;

      setState({
        subscribed: data?.subscribed === true,
        planType: data?.plan_type || null,
        subscriptionEnd: data?.subscription_end || null,
        isManualGrant: data?.is_manual_grant === true,
        loading: false,
      });
    } catch (error) {
      if (requestId !== requestGeneration.current || activeUserId.current !== requestedUserId) return;
      console.error('Failed to check subscription:', error);
      // Fail closed. Do not retain a previous Premium result after a failed
      // check for the current account.
      setState({ ...EMPTY_SUBSCRIPTION });
    }
  }, [session?.access_token, user?.id]);

  useEffect(() => {
    if (!user) {
      setState({ ...EMPTY_SUBSCRIPTION });
      return;
    }

    setState({ ...EMPTY_SUBSCRIPTION, loading: true });
    void checkSubscription();
  }, [user?.id, checkSubscription]);

  // Auto-refresh every 60 seconds for the active account only.
  useEffect(() => {
    if (!user) return;
    const interval = setInterval(() => {
      void checkSubscription();
    }, 60000);
    return () => clearInterval(interval);
  }, [user?.id, checkSubscription]);

  const isPremium = state.subscribed;
  const limits = isPremium ? PREMIUM_ENTITLEMENTS : FREE_LIMITS;

  const canUseFeature = (feature: keyof typeof FREE_LIMITS): boolean => {
    if (isPremium) return true;
    const limit = FREE_LIMITS[feature];
    return typeof limit === 'boolean' ? limit : true; // numeric limits checked elsewhere
  };

  return (
    <SubscriptionContext.Provider value={{ ...state, checkSubscription, isPremium, limits, canUseFeature }}>
      {children}
    </SubscriptionContext.Provider>
  );
};

export const useSubscription = () => {
  const context = useContext(SubscriptionContext);
  if (context === undefined) {
    throw new Error('useSubscription must be used within a SubscriptionProvider');
  }
  return context;
};
