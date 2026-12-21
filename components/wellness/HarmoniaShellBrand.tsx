"use client";

import { usePathname } from "next/navigation";

// HARMONIA_WELLNESS_BRANDING_V1
// Shared AppShell keeps its original HHA brand outside the Wellness module.
function useHarmoniaRoute() {
  const path = usePathname();
  return path === "/wellness" || Boolean(path?.startsWith("/wellness/"));
}

export function HarmoniaShellBrandIcon() {
  const wellness = useHarmoniaRoute();
  return wellness ? (
    <img src="/wellness-pwa/harmonia-admin.png" alt="HARMONIA" width={48} height={48}
      className="h-full w-full rounded-2xl bg-white object-contain" />
  ) : <>HHA</>;
}

export function HarmoniaShellBrandName() {
  const wellness = useHarmoniaRoute();
  return <>{wellness ? "HARMONIA" : "Harmony Health App"}</>;
}
