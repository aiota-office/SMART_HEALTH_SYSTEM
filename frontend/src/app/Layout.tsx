import { ChevronDown, LogOut, Menu, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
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
import { FOOTER, NAV, PINNED, type NavItem } from "./nav";

const RAIL_KEY = "aiota-nav-rail";
const OPEN_KEY = "aiota-nav-open";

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
    <div className="fixed right-3 bottom-3 z-[60] flex w-[min(20rem,calc(100vw-1.5rem))] flex-col gap-2" aria-live="polite">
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
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(RAIL_KEY) === "1");
  const [openGroups, setOpenGroups] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]") as string[];
    } catch {
      return [];
    }
  });
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    if (token) connectLive(token);
    return () => disconnectLive();
  }, [token]);
  const [flyout, setFlyout] = useState<{ group: string; top: number } | null>(null);
  useEffect(() => {
    setOpen(false);
    setFlyout(null);
  }, [location.pathname]);

  async function logout() {
    await post("/auth/logout").catch(() => undefined);
    clear();
    navigate("/login");
  }

  const allowed = (i: NavItem) => (!i.permission || can(user, i.permission)) && (!i.anyOf || i.anyOf.some((p) => can(user, p)));
  const visible = NAV.map((g) => ({ ...g, items: g.items.filter(allowed) })).filter((g) => g.items.length);
  const activeGroup = visible.find((g) => g.items.some((i) => location.pathname.startsWith(i.path)))?.group;
  const rail = kiosk || collapsed;
  // Opening a page opens its group once; the user can still fold it afterwards.
  useEffect(() => {
    if (activeGroup) setOpenGroups((prev) => (prev.includes(activeGroup) ? prev : [...prev, activeGroup]));
  }, [activeGroup]);

  function toggleGroup(group: string) {
    setOpenGroups((prev) => {
      const next = prev.includes(group) ? prev.filter((g) => g !== group) : [...prev, group];
      localStorage.setItem(OPEN_KEY, JSON.stringify(next));
      return next;
    });
  }
  function setRail(value: boolean) {
    setCollapsed(value);
    localStorage.setItem(RAIL_KEY, value ? "1" : "0");
  }

  const link = (i: NavItem, mobile: boolean, nested = false) => (
    <li key={i.key}>
      <NavLink
        to={i.path}
        title={t(`nav.${i.key}`)}
        className={({ isActive }) =>
          cn(
            "relative flex min-h-10 items-center gap-3 rounded-xl px-2.5 text-sm transition-colors",
            rail && !mobile && "justify-center px-0",
            nested && !(rail && !mobile) && "pl-4",
            isActive ? "bg-accent/10 font-medium text-accent" : "text-mute hover:bg-hover hover:text-ink",
          )
        }
      >
        {({ isActive }) => (
          <>
            {isActive && <span className="absolute top-2 bottom-2 left-0 w-[3px] rounded-full bg-accent" aria-hidden />}
            <i.icon className="size-[18px] shrink-0" aria-hidden />
            {!(rail && !mobile) && <span className="truncate">{t(`nav.${i.key}`)}</span>}
          </>
        )}
      </NavLink>
    </li>
  );

  const sidebar = (mobile: boolean) => {
    const asRail = rail && !mobile;
    return (
      <nav aria-label="Main" className="flex h-full flex-col px-3 py-4">
        <div className={cn("mb-4 flex items-center", asRail ? "justify-center" : "justify-between pl-1")}>
          <Logo small={asRail} />
        </div>
        <div className="-mx-1 flex-1 space-y-4 overflow-y-auto px-1">
          <ul className="space-y-0.5">{PINNED.filter(allowed).map((i) => link(i, mobile))}</ul>
          <div className="space-y-1 border-t border-line pt-3">
            {visible.map((g) => {
              const open = openGroups.includes(g.group);
              if (asRail) {
                // Icons only: a group icon opens the full sidebar on that group.
                return (
                  <button
                    key={g.group}
                    title={t(`nav.${g.group}`)}
                    aria-label={t(`nav.${g.group}`)}
                    aria-expanded={flyout?.group === g.group}
                    onClick={(e) => {
                      const top = e.currentTarget.getBoundingClientRect().top;
                      setFlyout((f) => (f?.group === g.group ? null : { group: g.group, top }));
                    }}
                    className={cn(
                      "flex min-h-10 w-full items-center justify-center rounded-xl transition-colors",
                      g.group === activeGroup ? "bg-accent/10 text-accent" : "text-mute hover:bg-hover hover:text-ink",
                    )}
                  >
                    <g.icon className="size-[18px]" aria-hidden />
                  </button>
                );
              }
              return (
                <div key={g.group}>
                  <button
                    onClick={() => toggleGroup(g.group)}
                    aria-expanded={open}
                    className={cn(
                      "flex min-h-10 w-full items-center gap-3 rounded-xl px-2.5 text-left text-sm font-medium transition-colors hover:bg-hover",
                      g.group === activeGroup ? "text-ink" : "text-mute",
                    )}
                  >
                    <g.icon className="size-[18px] shrink-0" aria-hidden />
                    <span className="flex-1 truncate">{t(`nav.${g.group}`)}</span>
                    <span className="rounded-md bg-hover px-1.5 text-[10px] text-mute tabular-nums">{g.items.length}</span>
                    <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden />
                  </button>
                  {open && <ul className="mt-0.5 ml-[19px] space-y-0.5 border-l border-line pl-1.5">{g.items.map((i) => link(i, mobile, true))}</ul>}
                </div>
              );
            })}
          </div>
        </div>
        <div className="mt-3 space-y-0.5 border-t border-line pt-3">
          <ul className="space-y-0.5">{FOOTER.map((i) => link(i, mobile))}</ul>
          {!kiosk && !mobile && (
            <button
              onClick={() => setRail(!collapsed)}
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              className={cn("flex min-h-10 w-full items-center gap-3 rounded-xl px-2.5 text-sm text-mute hover:bg-hover hover:text-ink", asRail && "justify-center px-0")}
            >
              {collapsed ? <PanelLeftOpen className="size-[18px]" /> : <PanelLeftClose className="size-[18px]" />}
              {!asRail && <span>Collapse</span>}
            </button>
          )}
        </div>
      </nav>
    );
  };

  return (
    <div className="flex h-full">
      <aside className={cn("hidden shrink-0 border-r border-line bg-panel transition-[width] md:block", rail ? "w-[72px]" : "w-60")}>{sidebar(false)}</aside>
      {rail && flyout && (() => {
        const g = visible.find((x) => x.group === flyout.group);
        if (!g) return null;
        return (
          <>
            <button className="fixed inset-0 z-40 hidden cursor-default md:block" aria-label="Close menu" onClick={() => setFlyout(null)} />
            <div
              className="fixed left-[76px] z-50 hidden w-60 rounded-2xl border border-line bg-panel-solid p-2 shadow-lg md:block"
              style={{ top: Math.min(flyout.top - 8, window.innerHeight - (g.items.length * 42 + 56)) }}
              role="menu"
            >
              <p className="px-2.5 pt-1 pb-1.5 text-[11px] font-semibold tracking-[0.12em] text-mute uppercase">{t(`nav.${g.group}`)}</p>
              <ul className="space-y-0.5">{g.items.map((i) => link(i, true))}</ul>
            </div>
          </>
        );
      })()}
      <AnimatePresence>
        {open && (
          <motion.aside initial={{ x: -280 }} animate={{ x: 0 }} exit={{ x: -280 }} className="fixed inset-y-0 left-0 z-40 w-72 border-r border-line bg-panel-solid md:hidden">
            {sidebar(true)}
          </motion.aside>
        )}
      </AnimatePresence>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="z-30 flex min-h-16 min-w-0 items-center gap-2 border-b border-line bg-panel px-3 sm:px-4">
          <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setOpen(!open)} aria-label="Menu">
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </Button>
          <ModeBadge />
          <span className="hidden sm:contents"><ConnectionStatus compact={kiosk} /></span>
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
