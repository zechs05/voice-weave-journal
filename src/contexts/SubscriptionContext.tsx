import { createContext, useContext, useEffect, useState, useCallback, ReactNode } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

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
  userId: string | null;
  subscribed: boolean;
  planType: string | null;
  subscriptionEnd: string | null;
  isManualGrant: boolean;
  loading: boolean;
}

interface SubscriptionContextType extends Omit<SubscriptionState, "userId"> {
  checkSubscription: () => Promise<void>;
  isPremium: boolean;
  limits: typeof FREE_LIMITS | typeof PREMIUM_ENTITLEMENTS;
  canUseFeature: (feature: keyof typeof FREE_LIMITS) => boolean;
}

const SubscriptionContext = createContext<SubscriptionContextType | undefined>(undefined);

export const SubscriptionProvider = ({ children }: { children: ReactNode }) => {
  const { user, session } = useAuth();
  const [state, setState] = useState<SubscriptionState>({
    userId: null,
    subscribed: false,
    planType: null,
    subscriptionEnd: null,
    isManualGrant: false,
    loading: true,
  });

  const checkSubscription = useCallback(async () => {
    const checkingUserId = user?.id ?? null;
    if (!session?.access_token || !checkingUserId) {
      setState({
        userId: null,
        subscribed: false,
        planType: null,
        subscriptionEnd: null,
        isManualGrant: false,
        loading: false,
      });
      return;
    }

    setState(prev => ({ ...prev, loading: true }));

    try {
      const { data, error } = await supabase.functions.invoke('check-subscription', {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });

      if (error) throw error;

      setState({
        userId: checkingUserId,
        subscribed: data?.subscribed === true,
        planType: data?.plan_type || null,
        subscriptionEnd: data?.subscription_end || null,
        isManualGrant: data?.is_manual_grant || false,
        loading: false,
      });
    } catch (e) {
      console.error('Failed to check subscription:', e);
      setState({
        userId: checkingUserId,
        subscribed: false,
        planType: null,
        subscriptionEnd: null,
        isManualGrant: false,
        loading: false,
      });
    }
  }, [session?.access_token, user?.id]);

  // Check on mount and auth change
  useEffect(() => {
    if (user) {
      checkSubscription();
    } else {
      setState({ userId: null, subscribed: false, planType: null, subscriptionEnd: null, isManualGrant: false, loading: false });
    }
  }, [user, checkSubscription]);

  // Auto-refresh every 60 seconds
  useEffect(() => {
    if (!user) return;
    const interval = setInterval(checkSubscription, 60000);
    return () => clearInterval(interval);
  }, [user, checkSubscription]);

  const isPremium = !!user && state.userId === user.id && state.subscribed;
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
