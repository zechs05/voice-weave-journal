import { lazy, Suspense, useEffect, useState } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
const AuthPage = lazy(() => import("@/pages/AuthPage"));
const HomePage = lazy(() => import("@/pages/HomePage"));
const RecordPage = lazy(() => import("@/pages/RecordPage"));
const InsightsPage = lazy(() => import("@/pages/InsightsPage"));
const SettingsPage = lazy(() => import("@/pages/SettingsPage"));
const CalendarPage = lazy(() => import("@/pages/CalendarPage"));
const EntryDetailPage = lazy(() => import("@/pages/EntryDetailPage"));
const SecuritySettingsPage = lazy(() => import("@/pages/SecuritySettingsPage"));
const ProfileSettingsPage = lazy(() => import("@/pages/ProfileSettingsPage"));
const GoalsSettingsPage = lazy(() => import("@/pages/GoalsSettingsPage"));
const CoachingPage = lazy(() => import("@/pages/CoachingPage"));
const LibraryPage = lazy(() => import("@/pages/LibraryPage"));
const ThemesSettingsPage = lazy(() => import("@/pages/ThemesSettingsPage"));
const FontsSettingsPage = lazy(() => import("@/pages/FontsSettingsPage"));
const RemindersSettingsPage = lazy(() => import("@/pages/RemindersSettingsPage"));
const ExportPage = lazy(() => import("@/pages/ExportPage"));
const BookBuilderPage = lazy(() => import("@/pages/BookBuilderPage"));
const OnboardingPage = lazy(() => import("@/pages/OnboardingPage"));
const AdminDashboard = lazy(() => import("@/pages/AdminDashboard"));
const PricingPage = lazy(() => import("@/pages/PricingPage"));
const OAuthConsent = lazy(() => import("@/pages/OAuthConsent"));
import { LanguageProvider } from "@/contexts/LanguageContext";
import { SubscriptionProvider } from "@/contexts/SubscriptionContext";
import { FontProvider, FONT_OPTIONS, useFont } from "@/contexts/FontContext";
const NotFound = lazy(() => import("@/pages/NotFound"));


const queryClient = new QueryClient();

const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  const { user, loading } = useAuth();
  const location = useLocation();
  const [onboardingChecked, setOnboardingChecked] = useState(false);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);

  useEffect(() => {
    const checkOnboarding = async () => {
      if (!user) return;
      const { data } = await supabase
        .from("profiles")
        .select("onboarding_completed")
        .eq("id", user.id)
        .single();
      setNeedsOnboarding(!(data as any)?.onboarding_completed);
      setOnboardingChecked(true);
    };
    if (user) checkOnboarding();
  }, [user, location.pathname]);
  
  if (loading || (user && !onboardingChecked)) {
    return (
      <div className="min-h-screen gradient-warm flex items-center justify-center">
        <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }
  
  if (!user) {
    return <Navigate to="/auth" replace />;
  }

  // Resume a pending OAuth consent flow after a social sign-in round-trip
  const pendingNext = sessionStorage.getItem("post_auth_redirect");
  if (pendingNext && pendingNext.startsWith("/") && !pendingNext.startsWith("//")) {
    sessionStorage.removeItem("post_auth_redirect");
    if (pendingNext !== location.pathname + location.search) {
      return <Navigate to={pendingNext} replace />;
    }
  }



  // Redirect to onboarding if not completed (but allow /onboarding)
  const allowedPaths = ["/onboarding"];
  if (needsOnboarding && !allowedPaths.includes(location.pathname)) {
    return <Navigate to="/onboarding" replace />;
  }

  // If onboarding is completed, block access to /onboarding and redirect to home
  if (!needsOnboarding && location.pathname === "/onboarding") {
    return <Navigate to="/" replace />;
  }
  
  return <>{children}</>;
};

export const safeNextPath = (value: string | null): string | null => {
  if (!value) return null;
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  return value;
};

const PublicRoute = ({ children }: { children: React.ReactNode }) => {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen gradient-warm flex items-center justify-center">
        <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (user) {
    const next =
      safeNextPath(new URLSearchParams(location.search).get("next")) ??
      safeNextPath(sessionStorage.getItem("post_auth_redirect"));
    if (next) {
      sessionStorage.removeItem("post_auth_redirect");
      return <Navigate to={next} replace />;
    }
    return <Navigate to="/" replace />;
  }

  
  return <>{children}</>;
};

const RouteLoading = () => (
  <div className="min-h-screen gradient-warm flex items-center justify-center" role="status" aria-label="Loading page">
    <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin" />
  </div>
);

const AppRoutes = () => {
  return (
    <Suspense fallback={<RouteLoading />}>
    <Routes>
      <Route
        path="/auth"
        element={
          <PublicRoute>
            <AuthPage />
          </PublicRoute>
        }
      />
      <Route
        path="/onboarding"
        element={
          <ProtectedRoute>
            <OnboardingPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <HomePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/record"
        element={
          <ProtectedRoute>
            <RecordPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/insights"
        element={
          <ProtectedRoute>
            <InsightsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings"
        element={
          <ProtectedRoute>
            <SettingsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings/security"
        element={
          <ProtectedRoute>
            <SecuritySettingsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings/profile"
        element={
          <ProtectedRoute>
            <ProfileSettingsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings/goals"
        element={
          <ProtectedRoute>
            <GoalsSettingsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/coaching"
        element={
          <ProtectedRoute>
            <CoachingPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/library"
        element={
          <ProtectedRoute>
            <LibraryPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings/themes"
        element={
          <ProtectedRoute>
            <ThemesSettingsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings/fonts"
        element={
          <ProtectedRoute>
            <FontsSettingsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings/reminders"
        element={
          <ProtectedRoute>
            <RemindersSettingsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings/export"
        element={
          <ProtectedRoute>
            <ExportPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings/export/book-builder"
        element={
          <ProtectedRoute>
            <BookBuilderPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/calendar"
        element={
          <ProtectedRoute>
            <CalendarPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/entry/:id"
        element={
          <ProtectedRoute>
            <EntryDetailPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin"
        element={
          <ProtectedRoute>
            <AdminDashboard />
          </ProtectedRoute>
        }
      />
      <Route
        path="/pricing"
        element={
          <ProtectedRoute>
            <PricingPage />
          </ProtectedRoute>
        }
      />
      <Route path="/.lovable/oauth/consent" element={<OAuthConsent />} />
      <Route path="*" element={<NotFound />} />

    </Routes>
    </Suspense>
  );
};

const FontAwareRoot = ({ children }: { children: React.ReactNode }) => {
  const { font, fontSize } = useFont();
  const selectedFont = FONT_OPTIONS.find((option) => option.id === font) ?? FONT_OPTIONS[0];
  const displayFont = selectedFont.family;

  return (
    <div
      id="app-font-root"
      style={{
        fontFamily: selectedFont.family,
        fontSize: `${fontSize}px`,
        "--app-font": selectedFont.family,
        "--app-display-font": displayFont,
      } as React.CSSProperties}
    >
      {children}
    </div>
  );
};

const App = () => {
  // Initialize dark mode and theme on app load
  useEffect(() => {
    const savedDarkMode = localStorage.getItem('darkMode');
    if (savedDarkMode === 'true') {
      document.documentElement.classList.add('dark');
    }
    
    // Apply saved theme
    const savedTheme = localStorage.getItem('app-theme');
    const savedBg = localStorage.getItem('app-background');
    if (savedTheme) {
      const themeColors: Record<string, Record<string, string>> = {
        warm: { '--primary': '35 90% 55%', '--accent': '35 80% 55%', '--ring': '35 90% 55%', '--gradient-cream': 'linear-gradient(180deg, hsl(36 33% 96%) 0%, hsl(36 25% 91%) 100%)' },
        sage: { '--primary': '145 30% 50%', '--accent': '145 25% 50%', '--ring': '145 30% 50%', '--gradient-cream': 'linear-gradient(180deg, hsl(140 20% 95%) 0%, hsl(145 18% 90%) 100%)' },
        coral: { '--primary': '15 85% 60%', '--accent': '15 75% 60%', '--ring': '15 85% 60%', '--gradient-cream': 'linear-gradient(180deg, hsl(15 40% 96%) 0%, hsl(20 30% 91%) 100%)' },
        lavender: { '--primary': '270 50% 65%', '--accent': '270 45% 65%', '--ring': '270 50% 65%', '--gradient-cream': 'linear-gradient(180deg, hsl(270 30% 96%) 0%, hsl(275 25% 91%) 100%)' },
        sky: { '--primary': '200 70% 55%', '--accent': '200 60% 55%', '--ring': '200 70% 55%', '--gradient-cream': 'linear-gradient(180deg, hsl(200 30% 96%) 0%, hsl(205 25% 91%) 100%)' },
      };
      const colors = themeColors[savedTheme];
      if (colors) {
        const root = document.documentElement;
        Object.entries(colors).forEach(([prop, value]) => {
          root.style.setProperty(prop, value);
        });
      }
      if (savedBg === 'solid') {
        document.documentElement.style.setProperty('--gradient-cream', 'none');
      }
    }
    
    // Font preferences are now managed by FontProvider
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <FontProvider>
          <FontAwareRoot>
            <LanguageProvider>
              <SubscriptionProvider>
                <TooltipProvider>
                  <Toaster />
                  <Sonner />
                  <BrowserRouter>
                    <AppRoutes />
                  </BrowserRouter>
                </TooltipProvider>
              </SubscriptionProvider>
            </LanguageProvider>
          </FontAwareRoot>
        </FontProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
};

export default App;
