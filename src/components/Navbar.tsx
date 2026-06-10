"use client";

import { useAuth } from "@/lib/auth-context";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { hasPageAccess } from "@/lib/permissions";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Bell,
  ClipboardList,
  CreditCard,
  FileText,
  Gift,
  Headphones,
  LayoutDashboard,
  Menu,
  MessageCircle,
  Mic,
  MoreHorizontal,
  Shield,
  User,
  Users,
  WandSparkles,
  X,
} from "lucide-react";

export default function Navbar() {
  const { user, profile, signOut } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [hasUnreadUpdates, setHasUnreadUpdates] = useState(false);
  const [visibleDesktopCount, setVisibleDesktopCount] = useState<number>(0);
  const desktopNavWrapRef = useRef<HTMLDivElement | null>(null);
  const desktopMeasureRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  const handleSignOut = async () => {
    await signOut();
    router.push("/login");
  };

  const navItems = [
    { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { href: "/usage", label: "Usage", icon: Activity },
    { href: "/sessions", label: "Sessions", icon: Mic },
    { href: "/record", label: "Record", icon: Mic },
    { href: "/recordings", label: "Recordings", icon: Headphones },
    { href: "/transcriptions", label: "Transcriptions", icon: FileText },
    { href: "/formating", label: "Formating", icon: WandSparkles },
    { href: "/refer-and-earn", label: "Refer & Earn", icon: Gift },
    { href: "/support", label: "Support", icon: MessageCircle },
    { href: "/notifications", label: "Notifications", icon: Bell },
    { href: "/updates", label: "Updates", icon: Bell },
  ];

  const isActive = (href: string) => pathname === href;
  const canSeePage = (
    page:
      | "dashboard"
      | "billing"
      | "sessions"
      | "record"
      | "recordings"
      | "transcriptions"
      | "formating"
      | "support"
      | "notifications"
      | "profile"
      | "users"
      | "audit"
  ) =>
    profile ? hasPageAccess(profile.role, profile.permissions, page) : false;

  const filteredBaseNavItems = useMemo(
    () =>
      navItems.filter((item) =>
        item.href === "/dashboard"
          ? canSeePage("dashboard")
          : item.href === "/usage"
            ? profile?.role === "ADMIN" || profile?.role === "SUPERADMIN"
          : item.href === "/updates"
            ? profile?.role === "ADMIN" || profile?.role === "USER"
          : item.href === "/refer-and-earn"
            ? profile?.role === "USER" || profile?.role === "ADMIN"
          : item.href === "/sessions"
            ? canSeePage("sessions")
          : item.href === "/record"
            ? canSeePage("record")
            : item.href === "/recordings"
              ? canSeePage("recordings")
              : item.href === "/formating"
                ? canSeePage("formating")
                : item.href === "/support"
                  ? canSeePage("support")
                  : item.href === "/notifications"
                    ? canSeePage("notifications")
                    : canSeePage("transcriptions")
      ),
    [profile]
  );

  useEffect(() => {
    let alive = true;
    let intervalId: ReturnType<typeof setInterval> | null = null;

    const fetchUpdatesStatus = async () => {
      if (!user || !profile || profile.role === "SUPERADMIN") {
        if (alive) setHasUnreadUpdates(false);
        return;
      }

      try {
        const token = await user.getIdToken();
        const response = await fetch("/api/updates/status", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
          throw new Error(data.error || "Failed to fetch updates status");
        }

        if (alive) {
          setHasUnreadUpdates(data.hasUnread === true);
        }
      } catch {
        if (alive) {
          setHasUnreadUpdates(false);
        }
      }
    };

    void fetchUpdatesStatus();
    intervalId = setInterval(() => {
      void fetchUpdatesStatus();
    }, 30_000);

    return () => {
      alive = false;
      if (intervalId) {
        clearInterval(intervalId);
      }
    };
  }, [profile, user]);

  const desktopNavItems = useMemo(() => {
    const extras: { href: string; label: string; icon: any; tone: string }[] = [];

    if (profile && (profile.role === "SUPERADMIN" || canSeePage("users"))) {
      extras.push({ href: "/admin/users", label: "Users", icon: Users, tone: "blue" });
    }

    if (canSeePage("audit")) {
      extras.push({ href: "/audit", label: "Audit", icon: ClipboardList, tone: "amber" });
    }

    if (canSeePage("profile")) {
      extras.push({ href: "/profile", label: "Profile", icon: User, tone: "violet" });
    }

    if (profile?.role === "SUPERADMIN") {
      extras.push({ href: "/superadmin", label: "Admin Panel", icon: Shield, tone: "amber" });
    }

    return [
      ...filteredBaseNavItems.map((item) => ({ ...item, tone: "emerald" })),
      ...extras,
    ];
  }, [filteredBaseNavItems, profile]);

  const updatesDesktopItem = useMemo(
    () => desktopNavItems.find((item) => item.href === "/updates") || null,
    [desktopNavItems]
  );

  const desktopVisibleCandidates = useMemo(
    () => desktopNavItems.filter((item) => item.href !== "/updates"),
    [desktopNavItems]
  );

  const recalcVisibleDesktopItems = useCallback(() => {
    const wrap = desktopNavWrapRef.current;
    const measure = desktopMeasureRef.current;
    if (!wrap || !measure) return;

    const widths = Array.from(measure.children).map(
      (child) => (child as HTMLElement).offsetWidth
    );

    if (widths.length === 0) {
      setVisibleDesktopCount(0);
      return;
    }

    const itemCount = desktopVisibleCandidates.length;
    const moreButtonWidth = widths[itemCount] || 96;
    const gapPx = 8;
    const available = wrap.clientWidth;

    let used = 0;
    let fitCount = itemCount;

    for (let i = 0; i < itemCount; i++) {
      const next = widths[i] + (i > 0 ? gapPx : 0);
      const hasRemaining = i < itemCount - 1;
      const reserveMore = hasRemaining ? gapPx + moreButtonWidth : 0;

      if (used + next + reserveMore <= available) {
        used += next;
        continue;
      }

      fitCount = i;
      break;
    }

    setVisibleDesktopCount(Math.max(0, fitCount));
  }, [desktopVisibleCandidates]);

  useEffect(() => {
    recalcVisibleDesktopItems();
    setMoreOpen(false);
  }, [recalcVisibleDesktopItems, pathname]);

  useEffect(() => {
    const wrap = desktopNavWrapRef.current;
    if (!wrap) return;

    const resizeObserver = new ResizeObserver(() => {
      recalcVisibleDesktopItems();
    });
    resizeObserver.observe(wrap);

    const onWindowResize = () => recalcVisibleDesktopItems();
    window.addEventListener("resize", onWindowResize);

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener("resize", onWindowResize);
    };
  }, [recalcVisibleDesktopItems]);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (!moreMenuRef.current) return;
      const target = event.target as Node;
      if (!moreMenuRef.current.contains(target)) {
        setMoreOpen(false);
      }
    };

    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, []);

  if (!profile) return null;

  const visibleDesktopItems = desktopVisibleCandidates.slice(0, visibleDesktopCount);
  const billingMoreItem =
    profile?.role === "ADMIN" && canSeePage("billing")
      ? { href: "/billing", label: "Billing", icon: CreditCard, tone: "emerald" as const }
      : null;
  const overflowDesktopItems = [
    ...desktopVisibleCandidates.slice(visibleDesktopCount),
    ...(billingMoreItem ? [billingMoreItem] : []),
    ...(updatesDesktopItem ? [updatesDesktopItem] : []),
  ];

  const getNavItemClass = (href: string, tone: string) => {
    const active = isActive(href);

    if (tone === "blue") {
      return active
        ? "bg-white/80 text-blue-700 border border-white/90 shadow-[0_10px_24px_rgba(59,130,246,0.16)]"
        : "hover:bg-neutral-100 text-blue-700 border border-transparent";
    }

    if (tone === "amber") {
      return active
        ? "bg-white/80 text-amber-700 border border-white/90 shadow-[0_10px_24px_rgba(245,158,11,0.16)]"
        : "hover:bg-neutral-100 text-amber-700 border border-transparent";
    }

    if (tone === "violet") {
      return active
        ? "bg-white/80 text-violet-700 border border-white/90 shadow-[0_10px_24px_rgba(139,92,246,0.16)]"
        : "hover:bg-neutral-100 text-violet-700 border border-transparent";
    }

    return active
      ? "bg-white/80 text-slate-900 border border-white/90 shadow-[0_10px_24px_rgba(15,23,42,0.14)]"
      : "hover:bg-neutral-100 text-slate-700 border border-transparent";
  };

  return (
    <nav className="app-navbar fixed top-4 left-0 right-0 z-50 px-3 sm:px-4 text-slate-900">
        <div className="max-w-[1240px] mx-auto px-3 sm:px-5 lg:px-6 rounded-2xl border border-white/60 bg-[linear-gradient(135deg,rgba(255,255,255,0.78),rgba(255,255,255,0.52))] backdrop-blur-2xl supports-[backdrop-filter]:bg-white/45 shadow-[0_14px_34px_rgba(15,23,42,0.14)] ring-1 ring-white/35">
        <div className="flex items-center justify-between h-[68px] gap-3">
          <div className="flex items-center gap-4 lg:gap-5 min-w-0 flex-1">
            <Link href="/dashboard" className="flex items-center gap-2.5 text-lg sm:text-xl font-bold text-slate-900 min-w-0">
              {profile.tenantLogo ? (
                <img
                  src={profile.tenantLogo}
                  alt={profile.tenantName || "Tenant logo"}
                  className="h-8 w-8 rounded-full object-contain bg-white border border-slate-300 p-0.5 shrink-0"
                />
              ) : (
                <img
                  src="/penguin-logo.png"
                  alt="PenguinScribe logo"
                  className="h-8 w-8 rounded-full object-contain bg-white border border-slate-300 p-0.5 shrink-0"
                />
              )}
              <span
                className="truncate max-w-[160px] sm:max-w-[280px] lg:max-w-[360px]"
                title={profile.tenantName || "PenguinScribe"}
              >
                {profile.tenantName || "PenguinScribe"}
              </span>
            </Link>
            <div ref={desktopNavWrapRef} className="hidden lg:flex items-center gap-1.5 min-w-0 flex-1 overflow-visible py-1">
              {visibleDesktopItems.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`px-3.5 py-2 rounded-xl text-sm font-semibold transition-colors flex items-center gap-2 whitespace-nowrap ${getNavItemClass(
                    item.href,
                    item.tone
                  )}`}
                >
                  <item.icon className="h-4 w-4" />
                  <span>{item.label}</span>
                  {item.href === "/updates" && hasUnreadUpdates && (
                    <span className="text-[10px] leading-none px-1.5 py-0.5 rounded-full bg-red-600 text-white font-bold">
                      New
                    </span>
                  )}
                </Link>
              ))}

              {overflowDesktopItems.length > 0 && (
                <div ref={moreMenuRef} className="relative z-30">
                  <button
                    type="button"
                    onClick={() => setMoreOpen((prev) => !prev)}
                    className="px-3.5 py-2 rounded-xl text-sm font-semibold transition-colors flex items-center gap-2 whitespace-nowrap hover:bg-slate-100 text-slate-700 border border-transparent"
                    aria-haspopup="menu"
                    aria-expanded={moreOpen}
                  >
                    <MoreHorizontal className="h-4 w-4" />
                    <span>More</span>
                    {hasUnreadUpdates && (
                      <span className="text-[10px] leading-none px-1.5 py-0.5 rounded-full bg-red-600 text-white font-bold">
                        New
                      </span>
                    )}
                  </button>

                  {moreOpen && (
                    <div className="absolute top-full mt-2 right-0 min-w-[220px] bg-white border border-slate-200 rounded-xl shadow-xl p-2 z-50">
                      {overflowDesktopItems.map((item) => (
                        <Link
                          key={`more-${item.href}`}
                          href={item.href}
                          onClick={() => setMoreOpen(false)}
                          className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${getNavItemClass(
                            item.href,
                            item.tone
                          )}`}
                        >
                          <item.icon className="h-4 w-4" />
                          <span>{item.label}</span>
                          {item.href === "/updates" && hasUnreadUpdates && (
                            <span className="text-[10px] leading-none px-1.5 py-0.5 rounded-full bg-red-600 text-white font-bold">
                              New
                            </span>
                          )}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div ref={desktopMeasureRef} className="absolute opacity-0 pointer-events-none -z-10 whitespace-nowrap">
                {desktopVisibleCandidates.map((item) => (
                  <span
                    key={`measure-${item.href}`}
                    className="inline-flex px-3 py-2 rounded-md text-sm font-medium items-center gap-2"
                  >
                    <item.icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </span>
                ))}
                <span className="inline-flex px-3 py-2 rounded-md text-sm font-medium items-center gap-2">
                  <MoreHorizontal className="h-4 w-4" />
                  <span>More</span>
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-4 shrink-0">
            <div className="text-right hidden xl:block">
              <p className="text-sm font-semibold text-slate-800">{profile.name || profile.email}</p>
              <p className="text-xs text-slate-500">
                {profile.tenantName || profile.role} &middot; {profile.role}
              </p>
            </div>
            <button
              onClick={() => setMobileOpen((prev) => !prev)}
              className="lg:hidden inline-flex items-center justify-center h-10 w-10 bg-white hover:bg-neutral-100 rounded-xl text-sm font-medium transition-colors border border-slate-200"
              aria-label="Toggle navigation"
            >
              {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
            <button
              onClick={handleSignOut}
              className="hidden lg:inline-flex bg-neutral-900 hover:bg-neutral-800 !text-white border border-neutral-800 px-4 py-2 rounded-xl text-sm font-semibold transition-colors shadow-[0_10px_20px_rgba(15,23,42,0.28)]"
            >
              Sign Out
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div className="lg:hidden border-t border-slate-200 py-3 space-y-1.5">
            {navItems
              .filter((item) =>
                item.href === "/dashboard"
                  ? canSeePage("dashboard")
                  : item.href === "/usage"
                    ? profile?.role === "ADMIN" || profile?.role === "SUPERADMIN"
                  : item.href === "/updates"
                    ? profile?.role === "ADMIN" || profile?.role === "USER"
                  : item.href === "/refer-and-earn"
                    ? profile?.role === "USER" || profile?.role === "ADMIN"
                  : item.href === "/sessions"
                    ? canSeePage("sessions")
                  : item.href === "/record"
                  ? canSeePage("record")
                  : item.href === "/recordings"
                  ? canSeePage("recordings")
                  : item.href === "/formating"
                    ? canSeePage("formating")
                    : item.href === "/support"
                    ? canSeePage("support")
                    : item.href === "/notifications"
                    ? canSeePage("notifications")
                  : canSeePage("transcriptions")
              )
              .map((item) => (
                <Link
                  key={`mobile-${item.href}`}
                  href={item.href}
                  className={`flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                    isActive(item.href)
                      ? "bg-white/85 text-slate-900 border border-white/90 shadow-[0_10px_22px_rgba(15,23,42,0.12)]"
                      : "text-slate-700 hover:bg-neutral-100 border border-transparent"
                  }`}
                >
                  <item.icon className="h-4 w-4" />
                  <span>{item.label}</span>
                  {item.href === "/updates" && hasUnreadUpdates && (
                    <span className="ml-auto text-[10px] leading-none px-1.5 py-0.5 rounded-full bg-red-600 text-white font-bold">
                      New
                    </span>
                  )}
                </Link>
              ))}

            {(profile.role === "SUPERADMIN" || canSeePage("users")) && (
              <Link
                href="/admin/users"
                className={`flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                  isActive("/admin/users")
                    ? "bg-white/85 text-blue-700 border border-white/90 shadow-[0_10px_22px_rgba(59,130,246,0.16)]"
                    : "text-blue-700 hover:bg-neutral-100 border border-transparent"
                }`}
              >
                <Users className="h-4 w-4" />
                <span>Users</span>
              </Link>
            )}

            {canSeePage("audit") && (
              <Link
                href="/audit"
                className={`flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                  isActive("/audit")
                    ? "bg-white/85 text-amber-700 border border-white/90 shadow-[0_10px_22px_rgba(245,158,11,0.16)]"
                    : "text-amber-700 hover:bg-neutral-100 border border-transparent"
                }`}
              >
                <ClipboardList className="h-4 w-4" />
                <span>Audit</span>
              </Link>
            )}

            {canSeePage("profile") && (
              <Link
                href="/profile"
                className={`flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                  isActive("/profile")
                    ? "bg-white/85 text-violet-700 border border-white/90 shadow-[0_10px_22px_rgba(139,92,246,0.16)]"
                    : "text-violet-700 hover:bg-neutral-100 border border-transparent"
                }`}
              >
                <User className="h-4 w-4" />
                <span>Profile</span>
              </Link>
            )}

            {profile.role === "SUPERADMIN" && (
              <Link
                href="/superadmin"
                className={`flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                  isActive("/superadmin")
                    ? "bg-white/85 text-amber-700 border border-white/90 shadow-[0_10px_22px_rgba(245,158,11,0.16)]"
                    : "text-amber-700 hover:bg-neutral-100 border border-transparent"
                }`}
              >
                <Shield className="h-4 w-4" />
                <span>Admin Panel</span>
              </Link>
            )}

            <button
              onClick={handleSignOut}
              className="w-full text-left bg-neutral-900 hover:bg-neutral-800 !text-white border border-neutral-800 px-3 py-2.5 rounded-xl text-sm font-semibold transition-colors mt-2 shadow-[0_10px_20px_rgba(15,23,42,0.28)]"
            >
              Sign Out
            </button>
          </div>
        )}
      </div>
    </nav>
  );
}
