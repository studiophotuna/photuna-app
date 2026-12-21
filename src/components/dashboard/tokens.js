// Shared styling tokens for the operator app (dashboard, Events, editor).
// DESIGN.md explains when to use each one.

export const ACCENT_COLOR = "#2563eb"; // blue-600
export const SURFACE_BG = "bg-white dark:bg-slate-900";
export const SURFACE_BORDER = "border border-slate-200 dark:border-slate-700";
export const FOCUS_VISIBLE = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-950";
export const SECTION_TITLE = "text-sm font-semibold text-slate-900 dark:text-slate-100";

// Page-level buttons: 40px, one primary per view.
export const BTN_PRIMARY = `inline-flex items-center justify-center rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_VISIBLE}`;
export const BTN_SECONDARY = `inline-flex items-center justify-center rounded-lg border border-blue-200 bg-blue-50 px-5 py-2.5 text-sm font-semibold text-blue-700 transition-colors hover:bg-blue-100 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300 dark:hover:bg-blue-500/20 disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_VISIBLE}`;
export const BTN_GHOST = `inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white dark:bg-slate-800 dark:border-slate-600 px-5 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 transition-colors hover:bg-slate-50 dark:hover:bg-slate-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_VISIBLE}`;

// Toolbar and panel controls: 32px.
export const BTN_SM = `inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 ${FOCUS_VISIBLE}`;
export const BTN_SM_PRIMARY = `inline-flex h-8 items-center justify-center gap-1.5 rounded-md bg-blue-600 px-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_VISIBLE}`;
export const BTN_SM_QUIET = `inline-flex h-8 items-center justify-center gap-1.5 rounded-md px-2.5 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100 ${FOCUS_VISIBLE}`;
export const BTN_ICON = `inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 ${FOCUS_VISIBLE}`;
export const INPUT_SM = "h-8 rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100";

// Floating menus: one level above the page.
export const MENU_PANEL = "z-30 min-w-[240px] rounded-lg border border-slate-200 bg-white p-1 text-sm shadow-lg outline-none dark:border-slate-700 dark:bg-slate-900";
export const MENU_ITEM = "flex w-full items-center justify-between gap-6 rounded-md px-2.5 py-1.5 text-left text-slate-700 data-[focus]:bg-slate-100 data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 dark:text-slate-200 dark:data-[focus]:bg-slate-800";
