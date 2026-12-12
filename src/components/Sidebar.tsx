import React from 'react';
import { ActiveTab } from '../types';
import {
  BarChart3,
  Users,
  GraduationCap,
  School,
  Sun,
  Puzzle,
  Layers,
  Calculator,
  FileCheck,
  GitCompare,
  ShieldAlert,
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from 'lucide-react';

interface SidebarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  studentsCount: number;
  teachersLabel: string;
  classesCount: number;
  auditAlertsCount?: number;
  municipalityLabel?: string;
}

interface NavItem {
  id: ActiveTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string | number;
  accent?: 'default' | 'emerald' | 'red';
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  studentsCount,
  teachersLabel,
  classesCount,
  auditAlertsCount,
  municipalityLabel,
}) => {
  const groups: NavGroup[] = [
    {
      title: 'Visão & Rede',
      items: [
        { id: 'overview', label: 'Visão Geral', icon: BarChart3 },
        { id: 'students', label: 'Alunos', icon: Users, badge: studentsCount },
        { id: 'teachers', label: 'Corpo Docente', icon: GraduationCap, badge: teachersLabel },
        { id: 'classes', label: 'Turmas', icon: School, badge: classesCount },
      ],
    },
    {
      title: 'Programas & Finanças',
      items: [
        { id: 'integral', label: 'Tempo Integral (35h+)', icon: Sun, accent: 'emerald' },
        { id: 'complementar', label: 'Ativ. Complementar', icon: Puzzle },
        { id: 'weighted', label: 'FUNDEB & Ponderadas', icon: Calculator },
      ],
    },
    {
      title: 'Análise & Relatórios',
      items: [
        { id: 'crosstab', label: 'Cruzador de Dados', icon: Layers },
        { id: 'quickanswers', label: 'Relatórios Burocracia', icon: FileCheck },
        { id: 'comparison', label: 'Comparar Anos', icon: GitCompare },
      ],
    },
    {
      title: 'Conformidade',
      items: [
        {
          id: 'audit',
          label: 'Auditoria & Alertas',
          icon: ShieldAlert,
          accent: 'red',
          badge: auditAlertsCount !== undefined && auditAlertsCount > 0 ? auditAlertsCount : undefined,
        },
      ],
    },
  ];

  const handleSelect = (id: ActiveTab) => {
    onSelectTab(id);
    onCloseMobile();
  };

  const renderSidebarBody = (isMobile = false) => {
    const isCompact = !isMobile && collapsed;

    return (
      <div className="flex flex-col h-full bg-[#0B192C] text-slate-200 select-none border-r border-slate-800/80">
        {/* Brand Masthead */}
        <div className={`flex items-center ${isCompact ? 'justify-center px-2' : 'justify-between px-4'} h-16 border-b border-white/10 shrink-0`}>
          {!isCompact && (
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white font-extrabold text-sm tracking-tight shrink-0 shadow-xs">
                C
              </div>
              <div className="min-w-0">
                <div className="text-sm font-extrabold tracking-tight text-white leading-none">
                  CENSO
                </div>
                <div className="text-[11px] text-slate-400 truncate mt-1">
                  {municipalityLabel || 'Gestão Educacional'}
                </div>
              </div>
            </div>
          )}

          {isMobile ? (
            <button
              onClick={onCloseMobile}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
              aria-label="Fechar menu"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button
              onClick={onToggleCollapse}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
              title={collapsed ? 'Expandir barra lateral' : 'Recolher barra lateral'}
              aria-label={collapsed ? 'Expandir barra lateral' : 'Recolher barra lateral'}
            >
              {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            </button>
          )}
        </div>

        {/* Navigation Groups */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-4 space-y-5">
          {groups.map((group) => (
            <div key={group.title}>
              {!isCompact && (
                <div className="px-2.5 mb-1.5 text-[11px] font-semibold text-slate-400/80 tracking-wide">
                  {group.title}
                </div>
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;

                  const activeClasses =
                    item.accent === 'red'
                      ? 'bg-red-600/90 text-white shadow-xs'
                      : item.accent === 'emerald'
                      ? 'bg-emerald-600/90 text-white shadow-xs'
                      : 'bg-blue-600 text-white shadow-xs';

                  return (
                    <button
                      key={item.id}
                      onClick={() => handleSelect(item.id)}
                      title={isCompact ? item.label : undefined}
                      className={`w-full flex items-center ${
                        isCompact ? 'justify-center px-2' : 'justify-between px-2.5'
                      } py-2 rounded-lg text-[13px] font-medium transition-colors cursor-pointer ${
                        isActive
                          ? activeClasses
                          : 'text-slate-300 hover:text-white hover:bg-white/8'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            isActive
                              ? 'text-white'
                              : item.accent === 'red'
                              ? 'text-red-400'
                              : item.accent === 'emerald'
                              ? 'text-emerald-400'
                              : 'text-slate-400'
                          }`}
                        />
                        {!isCompact && <span className="truncate">{item.label}</span>}
                      </span>

                      {!isCompact && item.badge !== undefined && (
                        <span
                          className={`ml-2 px-1.5 py-0.5 rounded-md text-[11px] font-semibold tabular-nums shrink-0 ${
                            isActive
                              ? 'bg-white/20 text-white'
                              : 'bg-white/8 text-slate-300'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Footer Version */}
        {!isCompact && (
          <div className="px-4 py-3 border-t border-white/10 text-[11px] text-slate-400 flex items-center justify-between">
            <span>Sistema Offline</span>
            <span className="font-semibold text-slate-300 tabular-nums">INEP</span>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {/* Desktop Fixed/Collapsible Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 transition-all duration-200 ${
          collapsed ? 'w-[68px]' : 'w-64'
        } sticky top-0 h-screen z-30`}
      >
        {renderSidebarBody(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={onCloseMobile}
          />
          <aside className="relative w-72 max-w-[85vw] h-full z-10 shadow-2xl">
            {renderSidebarBody(true)}
          </aside>
        </div>
      )}
    </>
  );
};
