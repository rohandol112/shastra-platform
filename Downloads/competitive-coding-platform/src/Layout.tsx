import { CookieConsent } from "@/components/CookieConsent";
import { Toaster } from "@/components/ui/sonner";
import { Analytics } from "@vercel/analytics/react";
import { type Location, Outlet, ScrollRestoration, useNavigation } from "react-router-dom";

const INITIAL_LOCATION_KEY = "default";

function getScrollKey({ key, pathname, hash }: Location) {
  return key === INITIAL_LOCATION_KEY ? `${pathname}${hash}` : key;
}

export function RootLayout() {
  const isNavigating = useNavigation().state !== "idle";

  return (
    <>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-secondary focus:px-4 focus:py-2 focus:text-secondary-foreground focus:outline-none"
      >
        Skip to main content
      </a>
      {isNavigating && (
        <div
          className="fixed inset-x-0 top-0 z-[100] h-0.5 animate-pulse bg-secondary"
          aria-hidden
        />
      )}
      <Outlet />
      <ScrollRestoration getKey={getScrollKey} />
      <Toaster position="top-center" richColors closeButton />
      <CookieConsent />
      <Analytics />
    </>
  );
}
