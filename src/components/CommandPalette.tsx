import React, { useState, useEffect, useMemo, useRef } from 'react';
import { ActiveTab, SchoolInfo } from '../types';
import {
  Search,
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
  Building2,
  FolderOpen,
  Printer,
  Settings,
  ShieldCheck,
  X,
  ArrowRight,
} from 'lucide-react';

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  schools: SchoolInfo[];
  onSelectTab: (tab: ActiveTab) => void;
  onSelectSchool: (schoolId: string) => void;
  onSelectAllSchools: () => void;
  onOpenFolderModal: () => void;
  onOpenPrintModal: () => void;
  onOpenAuditReportsModal: () => void;
  onOpenCensoModal: () => void;
  onOpenConfigModal: () => void;
}

interface CommandItem {
  id: string;
  group: 'Abas' | 'Ações Rápidas' | 'Escolas';
  label: string;
  subtitle?: string;
  icon: React.ComponentType<{ className?: string }>;
  action: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  isOpen,
  onClose,
  schools,
  onSelectTab,
  onSelectSchool,
  onSelectAllSchools,
  onOpenFolderModal,
  onOpenPrintModal,
  onOpenAuditReportsModal,
  onOpenCensoModal,
  onOpenConfigModal,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [isOpen]);

  const allItems = useMemo<CommandItem[]>(() => {
    const run = (fn: () => void) => () => {
      fn();
      onClose();
    };

    const tabs: CommandItem[] = [
      { id: 'tab-overview', group: 'Abas', label: 'Visão Geral', subtitle: 'Indicadores principais e quadro resumo', icon: BarChart3, action: run(() => onSelectTab('overview')) },
      { id: 'tab-students', group: 'Abas', label: 'Alunos', subtitle: 'Lista e filtros de matrículas únicas', icon: Users, action: run(() => onSelectTab('students')) },
      { id: 'tab-teachers', group: 'Abas', label: 'Corpo Docente', subtitle: 'Docentes por escola e CPF único', icon: GraduationCap, action: run(() => onSelectTab('teachers')) },
      { id: 'tab-classes', group: 'Abas', label: 'Turmas', subtitle: 'Quadro unificado de turmas e capacidade', icon: School, action: run(() => onSelectTab('classes')) },
      { id: 'tab-integral', group: 'Abas', label: 'Tempo Integral (35h+)', subtitle: 'Jornada ampliada direta e composta', icon: Sun, action: run(() => onSelectTab('integral')) },
      { id: 'tab-complementar', group: 'Abas', label: 'Ativ. Complementar', subtitle: 'Oficinas e contraturno escolar', icon: Puzzle, action: run(() => onSelectTab('complementar')) },
      { id: 'tab-weighted', group: 'Abas', label: 'FUNDEB & Ponderadas', subtitle: 'Simulador Lei 14.113/2020 (VAAF/VAAT/VAAR)', icon: Calculator, action: run(() => onSelectTab('weighted')) },
      { id: 'tab-crosstab', group: 'Abas', label: 'Cruzador de Dados', subtitle: 'Filtros combinados multi-escola', icon: Layers, action: run(() => onSelectTab('crosstab')) },
      { id: 'tab-quickanswers', group: 'Abas', label: 'Relatórios Burocracia', subtitle: 'Exportação PDF/Excel e respostas rápidas', icon: FileCheck, action: run(() => onSelectTab('quickanswers')) },
      { id: 'tab-comparison', group: 'Abas', label: 'Comparar Anos', subtitle: 'Evolução multianual da rede', icon: GitCompare, action: run(() => onSelectTab('comparison')) },
      { id: 'tab-audit', group: 'Abas', label: 'Auditoria & Alertas', subtitle: 'Verificação automática de inconsistências', icon: ShieldAlert, action: run(() => onSelectTab('audit')) },
    ];

    const actions: CommandItem[] = [
      { id: 'act-folder', group: 'Ações Rápidas', label: 'Importar Pastas', subtitle: 'Carregar arquivos CSV/Excel em lote', icon: FolderOpen, action: run(onOpenFolderModal) },
      { id: 'act-print', group: 'Ações Rápidas', label: 'Gerar Relatório Impresso', subtitle: 'Exportar PDF completo da seleção atual', icon: Printer, action: run(onOpenPrintModal) },
      { id: 'act-audit-rep', group: 'Ações Rápidas', label: 'Relatório de Análise & Auditoria', subtitle: 'Auditoria cruzada entre escolas', icon: ShieldCheck, action: run(onOpenAuditReportsModal) },
      { id: 'act-schools', group: 'Ações Rápidas', label: 'Gerenciar Escolas da Rede', subtitle: `${schools.length} escola(s) cadastrada(s)`, icon: Building2, action: run(onOpenCensoModal) },
      { id: 'act-config', group: 'Ações Rápidas', label: 'Configurações & Timbrado', subtitle: 'Cabeçalho oficial, backups e limpeza', icon: Settings, action: run(onOpenConfigModal) },
    ];

    const schoolItems: CommandItem[] = [];
    if (schools.length > 1) {
      schoolItems.push({
        id: 'school-all',
        group: 'Escolas',
        label: 'Todas as Escolas (Rede Consolidada)',
        subtitle: `${schools.length} unidades`,
        icon: Building2,
        action: run(onSelectAllSchools),
      });
    }
    schools.forEach((s) => {
      schoolItems.push({
        id: `school-${s.id}`,
        group: 'Escolas',
        label: s.apelido || s.nome,
        subtitle: `${s.codigoInep ? `INEP ${s.codigoInep} · ` : ''}${s.situacaoFuncionamento || 'Em atividade'}`,
        icon: School,
        action: run(() => onSelectSchool(s.id)),
      });
    });

    return [...tabs, ...actions, ...schoolItems];
  }, [
    schools,
    onClose,
    onSelectTab,
    onSelectSchool,
    onSelectAllSchools,
    onOpenFolderModal,
    onOpenPrintModal,
    onOpenAuditReportsModal,
    onOpenCensoModal,
    onOpenConfigModal,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems.slice(0, 18);
    return allItems.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        (item.subtitle || '').toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q)
    );
  }, [allItems, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  if (!isOpen) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0));
    } else if (e.key === 'Enter' && filtered[selectedIndex]) {
      e.preventDefault();
      filtered[selectedIndex].action();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-950/50 backdrop-blur-xs flex items-start justify-center pt-[12vh] px-4"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ir para aba, escola ou ação... (ex: FUNDEB, Auditoria, Importar)"
            className="flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
            aria-label="Fechar busca rápida"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-2 space-y-1">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              Nenhum resultado encontrado para "{query}".
            </div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const isSelected = idx === selectedIndex;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.action}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                    isSelected ? 'bg-blue-50 text-blue-900' : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`p-1.5 rounded-lg shrink-0 ${
                        isSelected ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold truncate">{item.label}</div>
                      {item.subtitle && (
                        <div className="text-[11px] text-slate-500 truncate">{item.subtitle}</div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[10px] font-semibold text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded">
                      {item.group}
                    </span>
                    {isSelected && <ArrowRight className="w-3.5 h-3.5 text-blue-600" />}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
          <span>↑↓ navegar · Enter abrir · Esc fechar</span>
          <span className="font-semibold text-slate-600">CENSO Quick Jump</span>
        </div>
      </div>
    </div>
  );
};
