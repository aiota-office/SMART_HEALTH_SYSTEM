import { LogOut, Menu, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { Suspense, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { ConnectionStatus, ModeBadge, RecordingIndicator } from "../components/live";
import { Button, cn, Loading } from "../components/ui";
import { post } from "../services/api";
import { can, useAuth } from "../stores/auth";
import { connectLive, disconnectLive } from "../stores/live";
import { usePrefs } from "../stores/prefs";
import { useToast } from "../stores/toast";
import { NAV } from "./nav";

export function Logo({ small }: { small?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <img src="/assets/icon.svg" alt="" className={small ? "size-8" : "size-10"} />
      {!small && (
        <div className="leading-tight">
          <p className="text-sm font-bold tracking-[0.14em] text-accent">AIOTA</p>
          <p className="text-[11px] tracking-wide text-mute">SMART HEALTH LAB</p>
        </div>
      )}
    </div>
  );
}

function Toasts() {
  const { items, dismiss } = useToast();
  return (
    <div className="fixed right-3 bottom-3 z-[60] flex w-80 flex-col gap-2" aria-live="polite">
      {items.map((t) => (
        <button
          key={t.id}
          onClick={() => dismiss(t.id)}
          className={cn(
            "rounded-xl border px-3 py-2.5 text-left text-sm shadow-lg",
            "bg-panel-solid text-ink",
            t.tone === "error" ? "border-danger/40 border-l-4 border-l-danger" : t.tone === "success" ? "border-emerald/40 border-l-4 border-l-emerald" : "border-line",
          )}
        >
          {t.text}
        </button>
      ))}
    </div>
  );
}

export function Layout() {
  const { t } = useTranslation();
  const { user, token, clear } = useAuth();
  const kiosk = usePrefs((s) => s.kiosk);
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    if (token) connectLive(token);
    return () => disconnectLive();
  }, [token]);
  useEffect(() => setOpen(false), [location.pathname]);

  async function logout() {
    await post("/auth/logout").catch(() => undefined);
    clear();
    navigate("/login");
  }

  const visible = NAV.map((g) => ({
    ...g,
    items: g.items.filter((i) => (!i.permission || can(user, i.permission)) && (!i.anyOf || i.anyOf.some((p) => can(user, p)))),
  })).filter((g) => g.items.length);

  const sidebar = (
    <nav aria-label="Main" className="flex h-full flex-col gap-5 overflow-y-auto px-3 py-5">
      <Logo small={kiosk} />
      {visible.map((g) => (
        <div key={g.group}>
          {!kiosk && <p className="mb-1.5 px-2.5 text-[11px] font-semibold tracking-[0.12em] text-mute uppercase">{t(`nav.${g.group}`)}</p>}
          <ul className="space-y-0.5">
            {g.items.map((i) => (
              <li key={i.key}>
                <NavLink
                  to={i.path}
                  title={t(`nav.${i.key}`)}
                  className={({ isActive }) =>
                    cn(
                      "flex min-h-11 items-center gap-3 rounded-xl px-2.5 text-sm transition-colors",
                      kiosk && "justify-center px-0",
                      isActive ? "bg-accent/10 font-medium text-accent" : "text-mute hover:bg-hover hover:text-ink",
                    )
                  }
                >
                  <i.icon className="size-[18px] shrink-0" aria-hidden />
                  {!kiosk && <span className="truncate">{t(`nav.${i.key}`)}</span>}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );

  return (
    <div className="flex h-full">
      <aside className={cn("hidden shrink-0 border-r border-line bg-panel md:block", kiosk ? "w-[72px]" : "w-64")}>{sidebar}</aside>
      <AnimatePresence>
        {open && (
          <motion.aside initial={{ x: -280 }} animate={{ x: 0 }} exit={{ x: -280 }} className="fixed inset-y-0 left-0 z-40 w-72 border-r border-line bg-panel-solid md:hidden">
            {sidebar}
          </motion.aside>
        )}
      </AnimatePresence>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="z-30 flex min-h-16 items-center gap-2 border-b border-line bg-panel px-4">
          <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setOpen(!open)} aria-label="Menu">
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </Button>
          <ModeBadge />
          <ConnectionStatus compact={kiosk} />
          <RecordingIndicator />
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden text-right text-xs leading-tight sm:block">
              <span className="block font-medium">{user?.full_name}</span>
              <span className="text-mute">{user?.role.replace("_", " ")}</span>
            </span>
            <Button variant="ghost" size="icon" onClick={logout} aria-label="Sign out" title="Sign out">
              <LogOut className="size-5" />
            </Button>
          </div>
        </header>
        <main className={cn("flex-1 overflow-y-auto", kiosk ? "p-3" : "p-4 lg:p-8")}>
          <ErrorBoundary resetKey={location.pathname}>
            <Suspense fallback={<Loading rows={4} />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </main>
        <footer className="border-t border-line bg-panel px-3 py-2 text-center text-[11px] text-mute">{t("disclaimer")}</footer>
      </div>
      <Toasts />
    </div>
  );
}
