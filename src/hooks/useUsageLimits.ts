import { useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useSubscription, FREE_LIMITS } from "@/contexts/SubscriptionContext";

interface UsageLimits {
  textEntriesToday: number;
  audioEntriesThisWeek: number;
  coachingCallsThisMonth: number;
  canCreateTextEntry: boolean;
  canCreateAudioEntry: boolean;
  canUseCoaching: boolean;
  textLimitReached: boolean;
  audioLimitReached: boolean;
  coachingLimitReached: boolean;
  loading: boolean;
  refetch: () => Promise<void>;
}

export const useUsageLimits = (): UsageLimits => {
  const { user, timezoneReady } = useAuth();
  const { isPremium } = useSubscription();
  const [textEntriesToday, setTextEntriesToday] = useState(0);
  const [audioEntriesThisWeek, setAudioEntriesThisWeek] = useState(0);
  const [coachingCallsThisMonth, setCoachingCallsThisMonth] = useState(0);
  const [loading, setLoading] = useState(true);
  const requestIdRef = useRef(0);

  const fetchUsage = useCallback(async () => {
    const requestId = ++requestIdRef.current;

    if (user && !timezoneReady) {
      setLoading(true);
      return;
    }

    if (!user || isPremium) {
      setTextEntriesToday(0);
      setAudioEntriesThisWeek(0);
      setCoachingCallsThisMonth(0);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.rpc("get_usage_summary");
      if (error) throw error;
      if (requestId !== requestIdRef.current) return;
      setTextEntriesToday(Number(data?.textEntriesToday ?? 0));
      setAudioEntriesThisWeek(Number(data?.audioEntriesThisWeek ?? 0));
      setCoachingCallsThisMonth(Number(data?.coachingCallsThisMonth ?? 0));
    } catch (error) {
      console.error("Error fetching usage limits:", error);
      if (requestId === requestIdRef.current) {
        // Fail closed: stale counts must not grant additional free usage.
        setTextEntriesToday(FREE_LIMITS.textEntriesPerDay);
        setAudioEntriesThisWeek(FREE_LIMITS.audioEntriesPerWeek);
        setCoachingCallsThisMonth(FREE_LIMITS.aiCoachingCallsPerMonth);
      }
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [user, isPremium, timezoneReady]);

  useEffect(() => {
    fetchUsage();
  }, [fetchUsage]);

  const textLimitReached = !isPremium && textEntriesToday >= FREE_LIMITS.textEntriesPerDay;
  const audioLimitReached = !isPremium && audioEntriesThisWeek >= FREE_LIMITS.audioEntriesPerWeek;
  const coachingLimitReached = !isPremium && coachingCallsThisMonth >= FREE_LIMITS.aiCoachingCallsPerMonth;

  return {
    textEntriesToday,
    audioEntriesThisWeek,
    coachingCallsThisMonth,
    canCreateTextEntry: isPremium || !textLimitReached,
    canCreateAudioEntry: isPremium || !audioLimitReached,
    canUseCoaching: isPremium || !coachingLimitReached,
    textLimitReached,
    audioLimitReached,
    coachingLimitReached,
    loading,
    refetch: fetchUsage,
  };
};
