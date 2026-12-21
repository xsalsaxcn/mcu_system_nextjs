"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

// WELLNESS_PORTAL_MENU_UI_V50
// WELLNESS_PARTICIPANT_CHAT_MENU_V54
// WELLNESS_PARTICIPANT_CHAT_NOTIFICATION_BELL_V74
// WELLNESS_PARTICIPANT_ASSIGNED_COACH_MENU_V76
// WELLNESS_PARTICIPANT_CHAT_GROUP_MENU_V76B

// WELLNESS_PARTICIPANT_PORTAL_BOTTOM_NAV_V431
// HARMONY_PARTICIPANT_DEVICE_SYNC_HAMBURGER_V116
// WELLNESS_PARTICIPANT_HEALTH_CONNECT_SEPARATE_MENU_V119
// Mobile app style:
// - Bottom navigation seperti aplikasi.
// - Floating quick action untuk input nutrisi/workout.
// - Drawer tetap tersedia untuk semua menu.
// - Aman untuk Android WebView APK.

type PortalTab =
  | "home"
  | "nutrition"
  | "workout"
  | "healthtalk"
  | "history"
  | "devices"
  | "profile"
  | "chat"
  | "support"
  | "charts"
  | "setup-target";

type MenuItem = {
  key: PortalTab;
  label: string;
  shortLabel: string;
  description: string;
  emoji: string;
};

const menuItems: MenuItem[] = [
  {
    key: "home",
    label: "Ringkasan",
    shortLabel: "Home",
    description: "Dashboard wellness pribadi",
    emoji: "🏠",
  },
  {
    key: "setup-target",
    label: "Setup Target",
    shortLabel: "Target",
    description: "Atur target aktivitas, nutrisi dan berat badan pribadi",
    emoji: "🎯",
  },
  {
    key: "nutrition",
    label: "Input Nutrisi",
    shortLabel: "Food",
    description: "Catat makanan harian",
    emoji: "🥗",
  },
  {
    key: "workout",
    label: "Input Workout",
    shortLabel: "Move",
    description: "Catat aktivitas manual",
    emoji: "🏃",
  },
  {
    key: "healthtalk",
    label: "Health Talk",
    shortLabel: "Talk",
    description: "Catat seminar / health talk",
    emoji: "🎤",
  },
  {
    key: "charts",
    label: "Grafik",
    shortLabel: "Grafik",
    description: "Progress nutrisi, workout, dan pemeriksaan",
    emoji: "\u{1F4C8}",
  },
  {
    key: "history",
    label: "History",
    shortLabel: "History",
    description: "Riwayat nutrisi, workout, dan health talk",
    emoji: "📊",
  },
    {
    key: "devices",
    label: "Device Sync",
    shortLabel: "Device",
    description: "Google Fit / Health Connect",
    emoji: "⌚",
  },
  {
    key: "chat",
    label: "Chat With Coach",
    shortLabel: "Chat",
    description: "Konsultasi langsung dengan coach",
    emoji: "\u{1F4AC}",
  },
  {
    key: "support",
    label: "Chat With Admin",
    shortLabel: "Admin",
    description: "Bantuan teknis aplikasi",
    emoji: "🛠️",
  },
  {
    key: "profile",
    label: "Profil",
    shortLabel: "Profile",
    description: "Data peserta dan ID sync",
    emoji: "👤",
  },
];

const bottomItems: PortalTab[] = [
  "home",
  "nutrition",
  "workout",
  "history",
  "devices",
];

// HARMONIA_PARTICIPANT_PRO_UI_V2: lightweight decorative interface icons.
function HarmoniaIcon({ name }: { name: PortalTab | "bell" | "menu" | "plus" | "close" | "sync" }) {
  const paths: Record<typeof name, string> = {
    home: "M3 11 12 3l9 8v9H15v-6H9v6H3Z",
    "setup-target": "M12 2a10 10 0 1 0 10 10 10 10 0 0 0-10-10Zm0 5a5 5 0 1 0 5 5 5 5 0 0 0-5-5Zm0 5h.01",
    nutrition: "M4 3v6a3 3 0 0 0 6 0V3M7 3v18M20 3c-4 3-5 7-5 11h5M20 3v18",
    workout: "M3 12h18M6 8v8M3 9v6M18 8v8M21 9v6",
    healthtalk: "M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0ZM5 10v1a7 7 0 0 0 14 0v-1M12 18v3M8 21h8",
    charts: "M3 3v18h18M6 15l5-5 4 3 5-7",
    history: "M4 7a9 9 0 1 1-1 9M4 3v5h5M12 7v5l4 2",
    devices: "M9 3h6l1 4H8l1-4ZM9 21h6l1-4H8l1 4ZM8 7h8a3 3 0 0 1 3 3v4a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3v-4a3 3 0 0 1 3-3ZM12 9v3h3",
    chat: "M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9l-5 4V4ZM8 9h8M8 13h5",
    support: "M4 12a8 8 0 0 1 16 0M4 12H3v5h4v-5H4Zm16 0h1v5h-4v-5h3ZM20 17v1a3 3 0 0 1-3 3h-4",
    profile: "M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM4 21v-2a7 7 0 0 1 7-7h2a7 7 0 0 1 7 7v2",
    bell: "M5 16h14l-2-4V8a5 5 0 0 0-10 0v4l-2 4Zm5 4a2 2 0 0 0 4 0",
    menu: "M4 6h16M4 12h16M4 18h16",
    plus: "M12 5v14M5 12h14",
    close: "M6 6l12 12M6 18 18 6",
    sync: "M4 11a8 8 0 0 1 13-6l3 3M20 3v5h-5M20 13a8 8 0 0 1-13 6l-3-3M4 21v-5h5",
  };
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>;
}

function clean(value: any) {
  return String(value ?? "").trim();
}

export default function ParticipantPortalMenu({
  activeTab,
  onChangeTab,
  onLogout,
  participant,
  selfTargetEnabled = false,
}: {
  activeTab: PortalTab;
  onChangeTab: (tab: PortalTab) => void;
  onLogout: () => void;
  participant?: any;
  selfTargetEnabled?: boolean;
}) {
  // HARMONIA_MOBILE_DRAWER_V3: measured visual viewport, not 100vw.
  const [open, setOpen] = useState(false);
  const [frame, setFrame] = useState<{left:number;top:number;width:number;height:number}|null>(null);
  const [mounted, setMounted] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const measure = () => {
      const vv = window.visualViewport;
      const width = Math.max(1, vv?.width || document.documentElement.clientWidth || window.innerWidth);
      const height = Math.max(1, vv?.height || window.innerHeight);
      setFrame({left:vv?.offsetLeft || 0, top:vv?.offsetTop || 0, width, height});
    };
    measure(); setMounted(true);
    window.addEventListener("resize", measure);
    window.addEventListener("orientationchange", measure);
    window.visualViewport?.addEventListener("resize", measure);
    window.visualViewport?.addEventListener("scroll", measure);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("orientationchange", measure);
      window.visualViewport?.removeEventListener("resize", measure);
      window.visualViewport?.removeEventListener("scroll", measure);
    };
  }, []);
  const [quickOpen, setQuickOpen] = useState(false);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [chatGroupOpen, setChatGroupOpen] = useState(
    activeTab === "chat" || activeTab === "support",
  );
  const [coachUnread, setCoachUnread] = useState(0);
  const [adminUnread, setAdminUnread] = useState(0);
  const [assignedCoachName, setAssignedCoachName] = useState("");
  const [nativeHealthConnectSyncAvailable, setNativeHealthConnectSyncAvailable] =
    useState(false);

  const participantName =
    clean(participant?.name) ||
    clean(participant?.participant_name) ||
    clean(participant?.full_name) ||
    "Peserta Wellness";

  const participantId = Number(
    participant?.id ||
      participant?.participant_id ||
      participant?.wellness_participant_id ||
      0,
  );
  const totalUnread = Math.max(0, coachUnread) + Math.max(0, adminUnread);

  const activeItem = useMemo(
    () => menuItems.find((item) => item.key === activeTab) || menuItems[0],
    [activeTab],
  );

  useEffect(() => {
    const bridge =
      typeof window !== "undefined"
        ? (window as any).HarmonyNativeFitness
        : null;

    setNativeHealthConnectSyncAvailable(
      Boolean(bridge && typeof bridge.openDeviceSync === "function"),
    );
  }, []);

  async function loadUnreadNotifications() {
    if (!participantId) {
      setCoachUnread(0);
      setAdminUnread(0);
      return;
    }

    const timestamp = Date.now();
    const [coachResult, adminResult] = await Promise.all([
      fetch(
        `/api/wellness/portal/coach-notes?participant_id=${participantId}&mode=chat_summary&t=${timestamp}`,
        { cache: "no-store" },
      )
        .then((response) => response.json())
        .catch(() => ({ ok: false })),
      fetch(`/api/wellness/support?mode=summary&t=${timestamp}`, {
        cache: "no-store",
      })
        .then((response) => response.json())
        .catch(() => ({ ok: false })),
    ]);

    if (coachResult?.ok) {
      setAssignedCoachName(clean(coachResult?.coach?.name));
      setCoachUnread(
        Math.max(
          0,
          Number(
            coachResult.unread_count ?? coachResult.unread_coach_messages ?? 0,
          ) || 0,
        ),
      );
    }
    if (adminResult?.ok) {
      setAdminUnread(Math.max(0, Number(adminResult.unread_count || 0) || 0));
    }
  }

  useEffect(() => {
    if (!participantId) return;

    void loadUnreadNotifications();
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadUnreadNotifications();
      }
    }, 30000);

    const refreshOnFocus = () => void loadUnreadNotifications();
    const refreshOnVisibility = () => {
      if (document.visibilityState === "visible") {
        void loadUnreadNotifications();
      }
    };

    window.addEventListener("focus", refreshOnFocus);
    document.addEventListener("visibilitychange", refreshOnVisibility);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", refreshOnFocus);
      document.removeEventListener("visibilitychange", refreshOnVisibility);
    };
  }, [participantId]);

  useEffect(() => {
    setNotificationOpen(false);
    if (activeTab === "chat") setCoachUnread(0);
    if (activeTab === "support") setAdminUnread(0);
    if (activeTab === "chat" || activeTab === "support") {
      setChatGroupOpen(true);
    }
  }, [activeTab]);

  useEffect(() => {
    if (!open) return;

    const body = document.body;
    const root = document.documentElement;
    const previousOverflow = body.style.overflow;
    const previousRootOverflow = root.style.overflow;
    const previousOverscroll = body.style.overscrollBehavior;
    body.style.overflow = "hidden";
    root.style.overflow = "hidden";
    body.style.overscrollBehavior = "none";
    const focus = window.requestAnimationFrame(() => closeRef.current?.focus({preventScroll:true}));
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); setOpen(false); }
      if (event.key !== "Tab" || !drawerRef.current) return;
      const controls = Array.from(drawerRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]')).filter(el => el.getClientRects().length);
      const first = controls[0], last = controls[controls.length-1];
      if (event.shiftKey && (document.activeElement === first || !drawerRef.current.contains(document.activeElement))) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !drawerRef.current.contains(document.activeElement))) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", keydown);
    return () => {
      window.cancelAnimationFrame(focus);
      body.style.overflow = previousOverflow;
      root.style.overflow = previousRootOverflow;
      body.style.overscrollBehavior = previousOverscroll;
      document.removeEventListener("keydown", keydown);
      triggerRef.current?.focus({preventScroll:true});
    };
  }, [open]);

  function chooseTab(tab: PortalTab) {
    onChangeTab(tab);
    setOpen(false);
    setQuickOpen(false);
    setNotificationOpen(false);
    if (tab === "chat") setCoachUnread(0);
    if (tab === "support") setAdminUnread(0);
  }

  function openNativeHealthConnectSyncV119() {
    const bridge =
      typeof window !== "undefined"
        ? (window as any).HarmonyNativeFitness
        : null;

    if (!bridge || typeof bridge.openDeviceSync !== "function") {
      return;
    }

    try {
      bridge.openDeviceSync();
      setOpen(false);
      setQuickOpen(false);
      setNotificationOpen(false);
    } catch {
      // Existing Device Sync remains untouched when native Android panel fails.
    }
  }


  function NotificationBell() {
    // WELLNESS_NOTIFICATION_BELL_ALL_SCREENS_V75
    // Lonceng selalu terlihat di seluruh Portal Peserta. Badge dan animasi
    // hanya aktif ketika terdapat chat baru.
    return (
      <div className="relative">
        <button
          type="button"
          onClick={() => setNotificationOpen((previous) => !previous)}
          className={`relative flex h-11 w-11 items-center justify-center rounded-xl border bg-white shadow-sm ${
            totalUnread > 0
              ? "border-amber-200 text-amber-600"
              : "border-slate-100 text-slate-500"
          }`}
          aria-label={
            totalUnread > 0
              ? `Ada ${totalUnread} chat baru`
              : "Buka notifikasi chat"
          }
          aria-expanded={notificationOpen}
        >
          <span
            className={
              totalUnread > 0 ? "animate-[pulse_1.8s_ease-in-out_infinite]" : ""
            }
          >
            <HarmoniaIcon name="bell" />
          </span>
          {totalUnread > 0 ? (
            <span className="absolute -right-1 -top-1 flex min-h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-black text-white ring-2 ring-white">
              {totalUnread > 99 ? "99+" : totalUnread}
            </span>
          ) : null}
        </button>

        {notificationOpen ? (
          <div className="absolute right-0 top-[3.5rem] z-[10020] w-[min(18rem,calc(100vw-2rem))] overflow-hidden rounded-[1.5rem] border border-slate-100 bg-white shadow-2xl shadow-slate-950/20">
            <div className="border-b border-slate-100 px-4 py-3">
              <div className="text-[10px] font-black uppercase tracking-[0.18em] text-amber-600">
                Notifikasi
              </div>
              <div className="mt-1 text-sm font-black text-slate-950">
                Ada chat baru
              </div>
            </div>

            <div className="grid gap-2 p-3">
              {coachUnread > 0 ? (
                <button
                  type="button"
                  onClick={() => chooseTab("chat")}
                  className="flex items-center justify-between gap-3 rounded-2xl bg-teal-50 px-4 py-3 text-left"
                >
                  <div>
                    <div className="text-sm font-black text-teal-950">
                      💬 Chat dari Coach {assignedCoachName || ""}
                    </div>
                    <div className="mt-1 text-[11px] font-bold text-teal-700">
                      Buka percakapan Coach
                    </div>
                  </div>
                  <span className="rounded-full bg-teal-600 px-2.5 py-1 text-xs font-black text-white">
                    {coachUnread}
                  </span>
                </button>
              ) : null}

              {adminUnread > 0 ? (
                <button
                  type="button"
                  onClick={() => chooseTab("support")}
                  className="flex items-center justify-between gap-3 rounded-2xl bg-indigo-50 px-4 py-3 text-left"
                >
                  <div>
                    <div className="text-sm font-black text-indigo-950">
                      🛠️ Chat dari Admin
                    </div>
                    <div className="mt-1 text-[11px] font-bold text-indigo-700">
                      Buka bantuan teknis
                    </div>
                  </div>
                  <span className="rounded-full bg-indigo-600 px-2.5 py-1 text-xs font-black text-white">
                    {adminUnread}
                  </span>
                </button>
              ) : null}

              {totalUnread === 0 ? (
                <>
                  <div className="rounded-2xl bg-slate-50 px-4 py-4 text-center">
                    <div className="text-sm font-black text-slate-800">
                      Belum ada chat baru
                    </div>
                    <div className="mt-1 text-[11px] font-bold text-slate-500">
                      Lonceng tetap aktif pada seluruh halaman portal.
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => chooseTab("chat")}
                      className="rounded-2xl bg-teal-50 px-3 py-3 text-xs font-black text-teal-800"
                    >
                      💬 Chat Coach {assignedCoachName || ""}
                    </button>
                    <button
                      type="button"
                      onClick={() => chooseTab("support")}
                      className="rounded-2xl bg-indigo-50 px-3 py-3 text-xs font-black text-indigo-800"
                    >
                      🛠️ Chat Admin
                    </button>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  const chrome = (
    <>
      {/* HARMONIA_PARTICIPANT_PRO_UI_V2: shared participant header for every tab */}
      <header className="fixed inset-x-0 top-0 z-[9996] border-b border-slate-200 bg-white/95 shadow-sm backdrop-blur" style={{ paddingTop: "env(safe-area-inset-top, 0px)", ...(frame ? {left:frame.left, right:"auto", top:frame.top, width:frame.width, maxWidth:"none"} : {}) }}>
        <div className="mx-auto flex h-[4.5rem] w-full min-w-0 max-w-6xl items-center justify-between gap-2 px-3 md:gap-3 md:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <img src="/wellness-pwa/harmonia-participant.png" alt="HARMONIA" width={48} height={48} className="h-12 w-12 shrink-0 rounded-xl bg-white object-contain" />
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#075987]">HARMONIA</div>
              <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-sm font-bold text-slate-900 md:text-base">
                <span className="shrink-0 text-teal-700"><HarmoniaIcon name={activeItem.key} /></span>
                <span className="truncate">
                  {activeItem.key === "chat" && assignedCoachName
                    ? `Chat With Coach ${assignedCoachName}`
                    : activeItem.label}
                </span>
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <NotificationBell />
            <button ref={triggerRef} type="button" onClick={() => {setNotificationOpen(false);setQuickOpen(false);setOpen(true);}}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#073B66] text-white shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-600"
              aria-label="Buka menu peserta" aria-expanded={open}>
              <HarmoniaIcon name="menu" />
            </button>
          </div>
        </div>
      </header>

      {quickOpen && !["chat", "support", "profile"].includes(activeTab) ? (
        <div className="fixed bottom-[calc(10rem+env(safe-area-inset-bottom,0px))] right-5 z-[9997] grid gap-3 md:hidden">
          <button
            type="button"
            onClick={() => chooseTab("nutrition")}
            className="rounded-3xl bg-teal-600 px-5 py-4 text-sm font-black text-white shadow-xl shadow-teal-200"
          >
            <span className="flex items-center gap-2"><HarmoniaIcon name="nutrition" />Input Nutrisi</span>
          </button>

          <button
            type="button"
            onClick={() => chooseTab("workout")}
            className="rounded-3xl bg-slate-950 px-5 py-4 text-sm font-black text-white shadow-xl shadow-slate-300"
          >
            <span className="flex items-center gap-2"><HarmoniaIcon name="workout" />Input Workout</span>
          </button>

          <button
            type="button"
            onClick={() => chooseTab("healthtalk")}
            className="rounded-3xl bg-emerald-600 px-5 py-4 text-sm font-black text-white shadow-xl shadow-emerald-200"
          >
            <span className="flex items-center gap-2"><HarmoniaIcon name="healthtalk" />Health Talk</span>
          </button>
        </div>
      ) : null}

      {!(["chat", "support", "profile"] as PortalTab[]).includes(activeTab) ? (
        <button
          type="button"
          onClick={() => setQuickOpen((previous) => !previous)}
          className="fixed bottom-[calc(5.2rem+env(safe-area-inset-bottom,0px))] right-5 z-[9997] flex h-16 w-16 items-center justify-center rounded-full bg-teal-600 text-4xl font-black text-white shadow-2xl shadow-teal-200 md:hidden"
          aria-label="Quick input"
        >
          <HarmoniaIcon name="plus" />
        </button>
      ) : null}

      <nav className="fixed bottom-0 left-0 right-0 z-[9996] border-t border-slate-200 bg-white/95 px-2 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] pt-2 shadow-2xl shadow-slate-300 backdrop-blur md:hidden">
        <div className="grid grid-cols-5 gap-1">
          {bottomItems.map((key) => {
            const item = menuItems.find((menu) => menu.key === key)!;
            const active = activeTab === key;

            return (
              <button
                key={key}
                type="button"
                onClick={() => chooseTab(key)}
                className={`rounded-2xl px-2 py-2 text-center transition ${
                  active
                    ? "bg-teal-50 text-teal-700"
                    : "bg-white text-slate-400"
                }`}
              >
                <div className="flex justify-center"><HarmoniaIcon name={item.key} /></div>
                <div className="mt-0.5 text-[10px] font-black leading-4">
                  {item.shortLabel}
                </div>
              </button>
            );
          })}
        </div>
      </nav>

      {open && frame ? (
        <div data-harmonia-mobile-drawer="v3" className="fixed z-[10030] isolate flex items-stretch justify-end overflow-hidden bg-slate-950/50 backdrop-blur-sm"
          style={{left:frame.left,top:frame.top,width:frame.width,height:frame.height,boxSizing:"border-box",
            paddingTop:"max(8px, env(safe-area-inset-top, 0px))",paddingBottom:"max(8px, env(safe-area-inset-bottom, 0px))",
            paddingLeft:"max(12px, env(safe-area-inset-left, 0px))",paddingRight:"max(8px, env(safe-area-inset-right, 0px))"}}>
          <button
            type="button"
            className="absolute inset-0 cursor-default"
            onClick={() => setOpen(false)}
            aria-label="Tutup overlay menu"
          />

          <aside ref={drawerRef} role="dialog" aria-modal="true" aria-label="Menu peserta HARMONIA" className="relative z-10 flex h-full min-h-0 w-full min-w-0 max-w-[400px] flex-col overflow-hidden rounded-2xl border border-white/60 bg-white shadow-2xl shadow-slate-950/30"
            style={{width:"min(100%, 400px)",maxWidth:"100%",boxSizing:"border-box"}}>
            <div className="shrink-0 bg-gradient-to-br from-[#063A6B] via-[#075987] to-[#0F8B83] px-4 py-3 text-white">
              <div className="flex min-w-0 items-start justify-between gap-2">
                <div className="min-w-0 break-words">
                  <div className="text-xs font-black uppercase tracking-[0.2em] text-white/75">
                    <span className="flex items-center gap-2"><img src="/wellness-pwa/harmonia-participant.png" width={32} height={32} alt="" className="h-8 w-8 rounded-lg bg-white object-contain" />HARMONIA</span>
                  </div>

                  <div className="mt-2 break-words text-lg font-bold leading-tight">
                    {participantName}
                  </div>

                  <div className="mt-1 text-xs text-white/85">Portal peserta</div>
                </div>

                <button
                  ref={closeRef}
                  type="button"
                  onClick={() => setOpen(false)}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/95 text-xl font-black text-slate-900 shadow-lg"
                  aria-label="Tutup menu"
                >
                  <HarmoniaIcon name="close" />
                </button>
              </div>
            </div>

            <div className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain bg-slate-50 p-2.5" style={{WebkitOverflowScrolling:"touch"}}>
              <div className="grid min-w-0 grid-cols-1 gap-2">
                {menuItems.map((item) => {
                  if (item.key === "support" || (item.key === "setup-target" && !selfTargetEnabled)) return null;

                  if (item.key === "chat") {
                    const chatActive =
                      activeTab === "chat" || activeTab === "support";
                    return (
                      <div
                        key="chat-group"
                        className={`overflow-hidden rounded-3xl border transition ${
                          chatActive
                            ? "border-teal-200 bg-white shadow-lg shadow-teal-100"
                            : "border-white bg-white/80"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setChatGroupOpen((previous) => !previous)
                          }
                          className="flex w-full min-w-0 items-center justify-between gap-2 p-2.5 text-left"
                          aria-expanded={chatGroupOpen}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <div
                              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-xl ${
                                chatActive
                                  ? "bg-teal-600 text-white"
                                  : "bg-teal-50 text-teal-700"
                              }`}
                            >
                              <HarmoniaIcon name="chat" />
                            </div>
                            <div className="min-w-0 break-words">
                              <div
                                className={`text-sm font-black ${
                                  chatActive
                                    ? "text-teal-800"
                                    : "text-slate-950"
                                }`}
                              >
                                Chat
                              </div>
                              <div className="mt-0.5 break-words text-xs font-medium leading-4 text-slate-500">
                                Percakapan Coach dan bantuan Admin
                              </div>
                            </div>
                          </div>
                          <span className="shrink-0 text-lg font-black text-slate-500">
                            {chatGroupOpen ? "−" : "+"}
                          </span>
                        </button>

                        {chatGroupOpen ? (
                          <div className="grid gap-2 border-t border-slate-200 bg-teal-50/45 p-3">
                            <button
                              type="button"
                              onClick={() => chooseTab("chat")}
                              className={`flex items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left ${
                                activeTab === "chat"
                                  ? "bg-white text-teal-800 shadow-sm"
                                  : "bg-white/70 text-slate-900"
                              }`}
                            >
                              <div className="min-w-0 break-words">
                                <div className="break-words text-sm font-black leading-5">
                                  Chat With Coach{assignedCoachName
                                    ? ` ${assignedCoachName}`
                                    : ""}
                                </div>
                                <div className="mt-1 text-[11px] font-bold text-slate-500">
                                  Konsultasi wellness
                                </div>
                              </div>
                              {coachUnread > 0 ? (
                                <span className="rounded-full bg-rose-500 px-2.5 py-1 text-xs font-black text-white">
                                  {coachUnread}
                                </span>
                              ) : null}
                            </button>

                            <button
                              type="button"
                              onClick={() => chooseTab("support")}
                              className={`flex items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left ${
                                activeTab === "support"
                                  ? "bg-white text-indigo-700 shadow-sm"
                                  : "bg-white/70 text-slate-900"
                              }`}
                            >
                              <div>
                                <div className="text-sm font-black">
                                  Chat With Admin
                                </div>
                                <div className="mt-1 text-[11px] font-bold text-slate-500">
                                  Bantuan teknis aplikasi
                                </div>
                              </div>
                              {adminUnread > 0 ? (
                                <span className="rounded-full bg-rose-500 px-2.5 py-1 text-xs font-black text-white">
                                  {adminUnread}
                                </span>
                              ) : null}
                            </button>
                          </div>
                        ) : null}
                      </div>
                    );
                  }

                  const active = item.key === activeTab;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => chooseTab(item.key)}
                      className={`w-full min-w-0 rounded-2xl border p-2.5 text-left transition ${
                        active
                          ? "border-teal-200 bg-white shadow-lg shadow-teal-100"
                          : "border-white bg-white/80 hover:bg-white"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-xl ${
                            active
                              ? "bg-teal-600 text-white"
                              : "bg-teal-50 text-teal-700"
                          }`}
                        >
                          <HarmoniaIcon name={item.key} />
                        </div>
                        <div className="min-w-0 break-words">
                          <div
                            className={`text-sm font-black ${
                              active ? "text-teal-800" : "text-slate-950"
                            }`}
                          >
                            {item.label}
                          </div>
                          <div className="mt-0.5 break-words text-xs font-medium leading-4 text-slate-500">
                            {item.description}
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })}

                {nativeHealthConnectSyncAvailable ? (
                  <button
                    type="button"
                    onClick={openNativeHealthConnectSyncV119}
                    className="w-full min-w-0 rounded-2xl border border-teal-200 bg-gradient-to-br from-teal-50 to-cyan-50 p-2.5 text-left transition hover:border-teal-300 hover:bg-teal-50"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-teal-600 text-xl text-white">
                        <HarmoniaIcon name="sync" />
                      </div>

                      <div className="min-w-0 break-words">
                        <div className="text-sm font-black text-teal-950">
                          Health Connect Sync
                        </div>
                        <div className="mt-1 text-xs font-bold leading-5 text-teal-700/80">
                          Participant ID, izin, sumber wearable, diagnostic, dan sync Android
                        </div>
                        <div className="mt-2 inline-flex rounded-full bg-white px-2.5 py-1 text-[9px] font-black uppercase tracking-wide text-teal-700 shadow-sm">
                          Menu baru · tidak mengganti Device Sync
                        </div>
                      </div>
                    </div>
                  </button>
                ) : null}
              </div>

            <div className="mt-3 border-t border-slate-200 bg-white p-3 rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onLogout();
                }}
                className="w-full rounded-3xl bg-slate-950 px-5 py-4 text-sm font-black text-white shadow-lg shadow-slate-200"
              >
                Keluar dari Portal Peserta
              </button>

              <div className="mt-3 text-center text-[11px] font-bold leading-5 text-slate-400">
                HARMONIA · Participant Portal
              </div>
              {/* HARMONIA_PUBLIC_PRIVACY_LINKS_V2 */}
              <nav aria-label="Privasi HARMONIA" className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs font-semibold">
                <a href="/harmonia-privacy-policy.html" className="text-teal-700 underline underline-offset-4">Kebijakan Privasi</a>
                <a href="/harmonia-delete-account.html" className="text-teal-700 underline underline-offset-4">Penghapusan Akun dan Data</a>
              </nav>
            </div>
            </div>
          </aside>
        </div>
      ) : null}
    </>
  );
  return mounted ? createPortal(chrome, document.body) : null;
}
