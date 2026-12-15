import React from 'react';
import type { LucideIcon } from 'lucide-react';

interface PageHeaderProps {
  icon: LucideIcon;
  title: string;
  subtitle: string;
}

/** Bandeau de titre commun à toutes les rubriques. */
const PageHeader: React.FC<PageHeaderProps> = ({ icon: Icon, title, subtitle }) => (
  <header className="app-header mb-5 flex items-center gap-4 rounded-2xl bg-gradient-to-br from-emerald-950 to-emerald-800 px-5 py-5 text-white shadow-lg lg:px-7">
    <Icon className="h-8 w-8 shrink-0 text-emerald-300" strokeWidth={1.75} />
    <div className="min-w-0">
      <h1 className="text-xl font-bold tracking-tight sm:text-2xl">{title}</h1>
      <p className="mt-0.5 text-sm text-emerald-100/80">{subtitle}</p>
    </div>
  </header>
);

export default PageHeader;
