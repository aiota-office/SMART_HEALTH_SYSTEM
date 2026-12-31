import "@fontsource-variable/inter";
import "./index.css";
import "./app/i18n";
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";
import { lazy, StrictMode, useEffect, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { useTranslation } from "react-i18next";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Layout } from "./app/Layout";
import { ApiError } from "./services/api";
import { can, useAuth } from "./stores/auth";
import { usePrefs } from "./stores/prefs";
import { toast } from "./stores/toast";

const page = (load: () => Promise<{ default: React.ComponentType }>) => lazy(load);
const Landing = page(() => import("./pages/Landing"));
const Login = page(() => import("./pages/Login"));
const Home = page(() => import("./pages/Home"));
const Dashboard = page(() => import("./pages/Dashboard"));
const LiveMonitor = page(() => import("./pages/LiveMonitor"));
const Experiments = page(() => import("./pages/Experiments"));
const ExperimentDetail = page(() => import("./pages/ExperimentDetail"));
const Anatomy = page(() => import("./anatomy/AnatomyPage"));
const Oscilloscope = page(() => import("./pages/Oscilloscope"));
const Analytics = page(() => import("./pages/Analytics"));
const Assistant = page(() => import("./pages/Assistant"));
const Simulation = page(() => import("./pages/Simulation"));
const Faults = page(() => import("./pages/Faults"));
const Devices = page(() => import("./pages/Devices"));
const Twin = page(() => import("./pages/Twin"));
const Calibration = page(() => import("./pages/Calibration"));
const TemperatureLab = page(() => import("./pages/TemperatureLab"));
const BiosignalLab = page(() => import("./pages/BiosignalLab"));
const Firmware = page(() => import("./pages/Firmware"));
const Recordings = page(() => import("./pages/Recordings"));
const Reports = page(() => import("./pages/Reports"));
const Learning = page(() => import("./pages/Learning"));
const Quizzes = page(() => import("./pages/Quizzes"));
const Achievements = page(() => import("./pages/Achievements"));
const Faculty = page(() => import("./pages/Faculty"));
const Admin = page(() => import("./pages/Admin"));
const Compliance = page(() => import("./pages/Compliance"));
const Docs = page(() => import("./pages/Docs"));
const SettingsPage = page(() => import("./pages/Settings"));
const NotFound = page(() => import("./pages/NotFound"));

const onError = (error: Error) => {
  if (!(error instanceof ApiError && error.status === 401)) toast(error.message, "error");
};
const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError }),
  mutationCache: new MutationCache({ onError }),
  defaultOptions: { queries: { retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status < 500 && e.status > 0), staleTime: 10_000, refetchOnWindowFocus: false } },
});

function RequireAuth({ children, permission }: { children: ReactNode; permission?: string }) {
  const { token, user } = useAuth();
  const location = useLocation();
  if (!token) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (permission && !permission.split("|").some((p) => can(user, p))) {
    return <p className="rounded-xl border border-warn/40 bg-warn/10 p-4 text-sm">Your role does not have access to this page.</p>;
  }
  return <>{children}</>;
}

function Shell() {
  const { theme, reducedMotion, performance, language } = usePrefs();
  const { i18n } = useTranslation();
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", theme === "dark");
    root.classList.toggle("light", theme === "light");
    root.classList.toggle("reduce-motion", reducedMotion);
    root.classList.toggle("perf", performance);
    root.lang = language;
    void i18n.changeLanguage(language);
  }, [theme, reducedMotion, performance, language, i18n]);

  return (
    <MotionConfig reducedMotion={reducedMotion ? "always" : "user"}>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<Login />} />
        <Route element={<RequireAuth><Layout /></RequireAuth>}>
          <Route path="/home" element={<Home />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/live" element={<LiveMonitor />} />
          <Route path="/experiments" element={<Experiments />} />
          <Route path="/experiments/:code" element={<ExperimentDetail />} />
          <Route path="/anatomy" element={<Anatomy />} />
          <Route path="/oscilloscope" element={<Oscilloscope />} />
          <Route path="/analytics" element={<Analytics />} />
          <Route path="/assistant" element={<Assistant />} />
          <Route path="/simulation" element={<Simulation />} />
          <Route path="/faults" element={<Faults />} />
          <Route path="/devices" element={<Devices />} />
          <Route path="/twin" element={<Twin />} />
          <Route path="/calibration" element={<Calibration />} />
          <Route path="/lab/temperature" element={<TemperatureLab />} />
          <Route path="/lab/biosignals" element={<BiosignalLab />} />
          <Route path="/firmware" element={<RequireAuth permission="firmware.flash"><Firmware /></RequireAuth>} />
          <Route path="/recordings" element={<Recordings />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/learning" element={<Learning />} />
          <Route path="/quizzes" element={<Quizzes />} />
          <Route path="/achievements" element={<Achievements />} />
          <Route path="/faculty" element={<RequireAuth permission="students.review"><Faculty /></RequireAuth>} />
          <Route path="/admin" element={<RequireAuth permission="users.manage|audit.read"><Admin /></RequireAuth>} />
          <Route path="/compliance" element={<Compliance />} />
          <Route path="/docs" element={<Docs />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </MotionConfig>
  );
}

// The service worker needs a secure context (HTTPS or localhost); on plain HTTP over the LAN
// the app still works, it just cannot be installed.
if ("serviceWorker" in navigator && import.meta.env.PROD && window.isSecureContext) {
  void navigator.serviceWorker.register("/sw.js");
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Shell />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
