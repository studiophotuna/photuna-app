// src/components/dashboard/DashboardSkeleton.js
//
// The one loading state between sign-in and a fully loaded dashboard. It has
// the dashboard's own shape (sidebar, header, cards), so the real dashboard
// replaces it in place instead of the screen changing twice.
//
// The operator's sidebar width and theme are not loaded yet, so they come from
// localStorage, which the dashboard keeps up to date.

import React from "react";

export const SIDEBAR_COLLAPSED_KEY = "photuna.sidebarCollapsed";
export const DASHBOARD_THEME_KEY = "photuna.dashboardTheme";

function readStorage(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function readSidebarCollapsed() {
  return readStorage(SIDEBAR_COLLAPSED_KEY) === "1";
}

function prefersDark() {
  const theme = readStorage(DASHBOARD_THEME_KEY);
  if (theme === "dark") return true;
  if (theme === "system") {
    try {
      return window.matchMedia("(prefers-color-scheme: dark)").matches;
    } catch {
      return false;
    }
  }
  return false;
}

export default function DashboardSkeleton() {
  const collapsed = readSidebarCollapsed() || (typeof window !== "undefined" && window.innerWidth < 1200);
  const dark = prefersDark();
  const block = dark ? "bg-slate-800" : "bg-slate-200/80";
  const card = dark
    ? "bg-slate-900 border border-slate-800"
    : "bg-white border border-slate-200/80";

  const Bar = ({ className = "", style }) => (
    <div className={`animate-pulse rounded-md ${block} ${className}`} style={style} />
  );

  return (
    <div
      className={`photuna-ui flex h-screen w-full overflow-hidden ${dark ? "bg-slate-950" : "bg-slate-50"}`}
      role="status"
      aria-busy="true"
      aria-label="Loading dashboard"
    >
      {/* Sidebar — same widths and rows as the real one */}
      <aside
        className={`flex h-screen flex-shrink-0 flex-col border-r ${dark ? "border-slate-800 bg-slate-900" : "border-slate-200 bg-white"} ${collapsed ? "w-14" : "w-[232px]"}`}
      >
        <div className={`flex h-16 flex-shrink-0 items-center gap-2 border-b ${dark ? "border-slate-800" : "border-slate-200"} ${collapsed ? "justify-center" : "px-4"}`}>
          <Bar className="h-9 w-9 rounded-lg" />
          {!collapsed && <Bar className="h-7 w-32" />}
        </div>
        <div className={`flex-1 space-y-1 py-4 ${collapsed ? "px-2" : "px-3"}`}>
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className={`flex items-center gap-3 px-3 py-2 ${collapsed ? "justify-center px-0" : ""} ${i === 2 || i === 5 ? "mt-5" : ""}`}>
              <Bar className="h-4 w-4 rounded" />
              {!collapsed && <Bar className="h-3" style={{ width: `${45 + ((i * 17) % 35)}%` }} />}
            </div>
          ))}
        </div>
        <div className={`flex items-center gap-2.5 border-t py-4 ${dark ? "border-slate-800" : "border-slate-200"} ${collapsed ? "justify-center" : "px-5"}`}>
          <Bar className="h-8 w-8 rounded-full" />
          {!collapsed && (
            <div className="flex-1 space-y-1.5">
              <Bar className="h-3 w-2/3" />
              <Bar className="h-2.5 w-1/2" />
            </div>
          )}
        </div>
      </aside>

      {/* Main — mirrors Home: header, readiness strip, events and glance */}
      <main className="flex-1 min-w-0 overflow-hidden">
        <div className="mx-auto w-full max-w-[1600px] space-y-6 px-6 pt-6 pb-4 xl:px-8 2xl:px-10">
          <div className={`flex items-end justify-between border-b pb-5 ${dark ? "border-slate-800" : "border-slate-200"}`}>
            <div className="space-y-2">
              <Bar className="h-7 w-56" />
              <Bar className="h-3.5 w-80 max-w-full" />
            </div>
            <div className="flex gap-2">
              <Bar className="h-10 w-32 rounded-lg" />
              <Bar className="h-10 w-28 rounded-lg" />
            </div>
          </div>

          <div className={`grid grid-cols-2 overflow-hidden rounded-xl xl:grid-cols-4 ${card}`}>
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="space-y-3 p-5">
                <Bar className="h-3 w-16" />
                <Bar className="h-5 w-24" />
                <Bar className="h-2.5 w-36" />
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
            <div className={`rounded-xl p-5 ${card}`}>
              <div className="space-y-4">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Bar key={i} className="h-5 w-full" />
                ))}
              </div>
            </div>
            <div className={`rounded-xl p-5 ${card}`}>
              <div className="grid grid-cols-3 gap-4">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="space-y-2">
                    <Bar className="h-2.5 w-12" />
                    <Bar className="h-6 w-10" />
                  </div>
                ))}
              </div>
              <Bar className="mt-6 h-32 w-full rounded-lg" />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
