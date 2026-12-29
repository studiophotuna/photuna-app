import React from "react";

// Every top-level page opens with this: title, one-line description, actions
// on the right, a hairline underneath.
const PageHero = ({ title, description, children }) => (
  <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 dark:border-slate-800 sm:flex-row sm:items-end sm:justify-between">
    <div className="min-w-0">
      <h1 className="text-2xl font-semibold tracking-[-0.015em] text-slate-900 dark:text-slate-100">
        {title}
      </h1>
      {description && <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">{description}</p>}
    </div>
    {children && <div className="flex flex-shrink-0 flex-wrap items-center gap-2">{children}</div>}
  </div>
);

export default PageHero;
