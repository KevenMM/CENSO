import React, { useState } from 'react';
import { SchoolInfo, ReportHeaderConfig } from '../types';
import { School, Calendar, Printer, Settings, Building2, ChevronDown, ChevronLeft, ChevronRight, Search, X, CheckSquare, Square, ShieldCheck, FolderOpen, Menu } from 'lucide-react';
import { groupAndSortSchools, getActiveSchoolIds, getSchoolDisplayName } from '../utils/schoolUtils';
import { fixMojibake } from '../utils/csvParser';

const normalizeSearch = (val?: string) =>
  fixMojibake(val || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

interface NavbarProps {
  schools: SchoolInfo[];
  selectedSchoolIds: string[];
  selectedYear: string;
  onSelectSchoolIds: (ids: string[]) => void;
  onSelectYear: (year: string) => void;
  onOpenPrintModal: () => void;
  onOpenConfigModal?: () => void;
  onOpenCensoModal?: () => void;
  onOpenMasterImportModal?: () => void;
  onOpenAuditReportsModal?: () => void;
  onOpenFolderModal?: () => void;
  onOpenMobileMenu?: () => void;
  onOpenCommandPalette?: () => void;
  headerConfig?: ReportHeaderConfig;
}

export const Navbar: React.FC<NavbarProps> = ({
  schools,
  selectedSchoolIds,
  selectedYear,
  onSelectSchoolIds,
  onSelectYear,
  onOpenPrintModal,
  onOpenConfigModal,
  onOpenCensoModal,
  onOpenMasterImportModal,
  onOpenAuditReportsModal,
  onOpenFolderModal,
  onOpenMobileMenu,
  onOpenCommandPalette,
  headerConfig,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  // Calculate available years for dropdown based on currently selected schools
  const selectedSchools = schools.filter(s => selectedSchoolIds.includes(s.id));
  const availableYears = Array.from(
    new Set<string>(
      (selectedSchools.length > 0 ? selectedSchools : schools).flatMap(s => Object.keys(s.datasets))
    )
  ).sort().reverse();

  // Helper toggle school ID
  const toggleSchool = (id: string) => {
    if (selectedSchoolIds.includes(id)) {
      onSelectSchoolIds(selectedSchoolIds.filter(sId => sId !== id));
    } else {
      onSelectSchoolIds([...selectedSchoolIds, id]);
    }
  };

  const handleSelectActiveOnly = () => {
    onSelectSchoolIds(getActiveSchoolIds(schools));
  };

  const handleSelectAll = () => {
    onSelectSchoolIds(schools.map(s => s.id));
  };

  const handleClearAll = () => {
    onSelectSchoolIds([]);
  };

  const isAllSelected = schools.length > 0 && selectedSchoolIds.length === schools.length;

  // Filter schools by search term (accent-insensitive & mojibake-safe)
  const normQuery = normalizeSearch(searchTerm);
  const filteredSchools = schools.filter(s => {
    if (!normQuery) return true;
    return (
      normalizeSearch(s.nome).includes(normQuery) ||
      normalizeSearch(s.apelido).includes(normQuery) ||
      (s.codigoInep && s.codigoInep.toLowerCase().includes(normQuery))
    );
  });

  const categorized = groupAndSortSchools(filteredSchools);

  // Label text for button
  const getButtonLabel = () => {
    if (schools.length === 0) return 'Nenhuma escola cadastrada';
    const activeIds = getActiveSchoolIds(schools);
    const isAllActiveSelected = activeIds.length > 0 &&
      activeIds.every(id => selectedSchoolIds.includes(id)) &&
      selectedSchoolIds.length === activeIds.length;

    if (isAllSelected) return `🏢 TODAS AS ESCOLAS (${schools.length})`;
    if (isAllActiveSelected) return `🏫 ESCOLAS EM ATIVIDADE (${activeIds.length})`;
    if (selectedSchoolIds.length === 1) {
      const single = schools.find(s => s.id === selectedSchoolIds[0]);
      return single ? fixMojibake(getSchoolDisplayName(single)) : '1 Escola Selecionada';
    }
    if (selectedSchoolIds.length > 1) {
      return `${selectedSchoolIds.length} de ${schools.length} Escolas`;
    }
    return 'Nenhuma escola selecionada';
  };

  return (
    <header className="bg-white text-slate-800 border-b border-slate-200 sticky top-0 z-30 shadow-xs">
      <div className="w-full px-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between min-h-16 py-2 gap-2.5">
          
          {/* Left: Mobile Menu + School & Year Controls */}
          <div className="flex items-center gap-2.5 min-w-0">
            {onOpenMobileMenu && (
              <button
                type="button"
                onClick={onOpenMobileMenu}
                className="lg:hidden p-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition cursor-pointer shrink-0"
                aria-label="Abrir menu de navegação"
              >
                <Menu className="w-5 h-5" />
              </button>
            )}

            <div className="flex lg:hidden items-center gap-2 shrink-0">
              <div className="w-7 h-7 rounded-lg bg-[#0B192C] flex items-center justify-center text-white font-extrabold text-xs">
                C
              </div>
              <span className="text-sm font-extrabold text-slate-900 tracking-tight">CENSO</span>
            </div>

            <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
            
            {/* Multi-School Selector Button */}
            <div className="relative">
              <button
                onClick={() => setIsOpen(!isOpen)}
                className={`flex items-center space-x-2 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer shadow-2xs ${
                  isAllSelected
                    ? 'bg-blue-50/80 border-blue-200 text-blue-900 hover:bg-blue-100/80'
                    : selectedSchoolIds.length > 0
                    ? 'bg-purple-50/80 border-purple-200 text-purple-900 hover:bg-purple-100/80'
                    : 'bg-slate-100 border-slate-300 text-slate-600 hover:bg-slate-200'
                }`}
                title="Clique para escolher quais escolas deseja analisar"
              >
                <Building2 className={`w-4 h-4 ${isAllSelected ? 'text-blue-600' : 'text-purple-600'}`} />
                <span className="max-w-[125px] xl:max-w-[175px] truncate font-bold">
                  {getButtonLabel()}
                </span>
                <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-extrabold ${
                  isAllSelected ? 'bg-blue-200 text-blue-900' : 'bg-purple-200 text-purple-900'
                }`}>
                  {selectedSchoolIds.length}/{schools.length}
                </span>
                <ChevronDown className="w-3.5 h-3.5 opacity-60" />
              </button>

              {/* Multi-School Selection Popover Modal */}
              {isOpen && (
                <>
                  {/* Backdrop overlay */}
                  <div
                    className="fixed inset-0 z-40 bg-slate-900/20 backdrop-blur-2xs"
                    onClick={() => setIsOpen(false)}
                  />

                  {/* Popover Card */}
                  <div className="absolute top-full mt-2 left-0 md:left-auto md:right-0 w-80 sm:w-96 bg-white border border-slate-200 rounded-2xl shadow-2xl z-50 p-4 text-slate-800 animate-in fade-in zoom-in-95 duration-150">
                    
                    {/* Popover Header */}
                    <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                      <div className="flex items-center space-x-2">
                        <Building2 className="w-4 h-4 text-blue-600" />
                        <h3 className="text-sm font-bold text-slate-900">Selecionar Escolas para Análise</h3>
                      </div>
                      <button
                        onClick={() => setIsOpen(false)}
                        className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Quick Selection Actions */}
                    <div className="flex flex-wrap items-center justify-between gap-1 py-2 px-1 border-b border-slate-100">
                      <span className="text-[11px] font-semibold text-slate-500">
                        {selectedSchoolIds.length} de {schools.length} marcadas
                      </span>
                      <div className="flex items-center space-x-1.5 text-[11px]">
                        <button
                          onClick={handleSelectActiveOnly}
                          className="font-bold text-emerald-600 hover:text-emerald-800 hover:underline cursor-pointer"
                          title="Selecionar apenas escolas em atividade"
                        >
                          Apenas Ativas
                        </button>
                        <span className="text-slate-300">•</span>
                        <button
                          onClick={handleSelectAll}
                          className="font-bold text-blue-600 hover:text-blue-800 hover:underline cursor-pointer"
                        >
                          Todas
                        </button>
                        <span className="text-slate-300">•</span>
                        <button
                          onClick={handleClearAll}
                          className="font-bold text-slate-500 hover:text-slate-800 hover:underline cursor-pointer"
                        >
                          Desmarcar
                        </button>
                      </div>
                    </div>

                    {/* Search Input (if > 3 schools) */}
                    {schools.length > 3 && (
                      <div className="relative my-2">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                        <input
                          type="text"
                          placeholder="Buscar escola por nome ou INEP..."
                          value={searchTerm}
                          onChange={(e) => setSearchTerm(e.target.value)}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-8 pr-3 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>
                    )}

                    {/* School List Categorized */}
                    <div className="max-h-72 overflow-y-auto space-y-3 pr-1 my-2">
                      {schools.length === 0 ? (
                        <p className="text-xs text-slate-400 text-center py-4">Nenhuma escola cadastrada.</p>
                      ) : filteredSchools.length === 0 ? (
                        <p className="text-xs text-slate-400 text-center py-4">Nenhuma escola encontrada.</p>
                      ) : (
                        <>
                          {/* 1. EM ATIVIDADE */}
                          {categorized.emAtividade.length > 0 && (
                            <div className="space-y-1">
                              <div className="flex items-center justify-between px-2 py-1 bg-emerald-50 text-emerald-800 rounded-lg border border-emerald-200/80 sticky top-0 z-10 backdrop-blur-xs">
                                <span className="text-[11px] font-extrabold flex items-center space-x-1.5">
                                  <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                                  <span>EM ATIVIDADE ({categorized.emAtividade.length})</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const activeGroupIds = categorized.emAtividade.map(s => s.id);
                                    const allSelected = activeGroupIds.every(id => selectedSchoolIds.includes(id));
                                    if (allSelected) {
                                      onSelectSchoolIds(selectedSchoolIds.filter(id => !activeGroupIds.includes(id)));
                                    } else {
                                      onSelectSchoolIds(Array.from(new Set([...selectedSchoolIds, ...activeGroupIds])));
                                    }
                                  }}
                                  className="text-[10px] font-bold text-emerald-700 hover:underline cursor-pointer"
                                >
                                  {categorized.emAtividade.every(s => selectedSchoolIds.includes(s.id)) ? 'Desmarcar' : 'Marcar grupo'}
                                </button>
                              </div>

                              <div className="space-y-1 pt-0.5">
                                {categorized.emAtividade.map((school) => {
                                  const isChecked = selectedSchoolIds.includes(school.id);
                                  const yearsCount = Object.keys(school.datasets).length;

                                  return (
                                    <div
                                      key={school.id}
                                      onClick={() => toggleSchool(school.id)}
                                      className={`flex items-start justify-between p-2 rounded-xl border transition-all cursor-pointer select-none ${
                                        isChecked
                                          ? 'bg-blue-50/70 border-blue-200/90 text-blue-950 shadow-2xs'
                                          : 'bg-white border-slate-200/70 text-slate-600 hover:bg-slate-50 hover:border-slate-300'
                                      }`}
                                    >
                                      <div className="flex items-start space-x-2 min-w-0">
                                        <div className="mt-0.5 shrink-0">
                                          {isChecked ? (
                                            <CheckSquare className="w-4 h-4 text-blue-600" />
                                          ) : (
                                            <Square className="w-4 h-4 text-slate-300" />
                                          )}
                                        </div>
                                        <div className="min-w-0">
                                          <p className="text-xs font-bold leading-snug text-slate-900 truncate">
                                            {fixMojibake(school.apelido ? school.apelido : school.nome)}
                                          </p>
                                          <p className="text-[10px] text-slate-500 font-medium truncate">
                                            {school.apelido ? `${fixMojibake(school.nome)} • INEP: ${school.codigoInep || 'Não informado'}` : `INEP: ${school.codigoInep || 'Não informado'}`}
                                          </p>
                                        </div>
                                      </div>

                                      <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md whitespace-nowrap ml-1.5 shrink-0 ${
                                        yearsCount > 0 ? 'bg-slate-100 text-slate-600 border border-slate-200' : 'bg-amber-50 text-amber-700 border border-amber-200'
                                      }`}>
                                        {yearsCount > 0 ? `${yearsCount} ano(s)` : 'Sem dados'}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {/* 2. PARALISADAS */}
                          {categorized.paralisadas.length > 0 && (
                            <div className="space-y-1 pt-1">
                              <div className="flex items-center justify-between px-2 py-1 bg-amber-50 text-amber-800 rounded-lg border border-amber-200/80 sticky top-0 z-10 backdrop-blur-xs">
                                <span className="text-[11px] font-extrabold flex items-center space-x-1.5">
                                  <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                                  <span>PARALISADAS ({categorized.paralisadas.length})</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const groupIds = categorized.paralisadas.map(s => s.id);
                                    const allSelected = groupIds.every(id => selectedSchoolIds.includes(id));
                                    if (allSelected) {
                                      onSelectSchoolIds(selectedSchoolIds.filter(id => !groupIds.includes(id)));
                                    } else {
                                      onSelectSchoolIds(Array.from(new Set([...selectedSchoolIds, ...groupIds])));
                                    }
                                  }}
                                  className="text-[10px] font-bold text-amber-700 hover:underline cursor-pointer"
                                >
                                  {categorized.paralisadas.every(s => selectedSchoolIds.includes(s.id)) ? 'Desmarcar' : 'Marcar grupo'}
                                </button>
                              </div>

                              <div className="space-y-1 pt-0.5">
                                {categorized.paralisadas.map((school) => {
                                  const isChecked = selectedSchoolIds.includes(school.id);
                                  const yearsCount = Object.keys(school.datasets).length;

                                  return (
                                    <div
                                      key={school.id}
                                      onClick={() => toggleSchool(school.id)}
                                      className={`flex items-start justify-between p-2 rounded-xl border transition-all cursor-pointer select-none ${
                                        isChecked
                                          ? 'bg-amber-50/60 border-amber-200 text-amber-950 shadow-2xs'
                                          : 'bg-white border-slate-200/70 text-slate-500 hover:bg-slate-50 hover:border-slate-300'
                                      }`}
                                    >
                                      <div className="flex items-start space-x-2 min-w-0">
                                        <div className="mt-0.5 shrink-0">
                                          {isChecked ? (
                                            <CheckSquare className="w-4 h-4 text-amber-600" />
                                          ) : (
                                            <Square className="w-4 h-4 text-slate-300" />
                                          )}
                                        </div>
                                        <div className="min-w-0">
                                          <p className="text-xs font-bold leading-snug text-slate-800 truncate">
                                            {school.apelido ? school.apelido : school.nome}
                                          </p>
                                          <p className="text-[10px] text-amber-600 font-semibold truncate">
                                            Paralisada • {school.apelido ? `${school.nome} • ` : ''}INEP: {school.codigoInep || '-'}
                                          </p>
                                        </div>
                                      </div>

                                      <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md whitespace-nowrap ml-1.5 shrink-0 ${
                                        yearsCount > 0 ? 'bg-slate-100 text-slate-600 border border-slate-200' : 'bg-amber-50 text-amber-700 border border-amber-200'
                                      }`}>
                                        {yearsCount > 0 ? `${yearsCount} ano(s)` : 'Sem dados'}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {/* 3. EXTINTAS */}
                          {categorized.extintas.length > 0 && (
                            <div className="space-y-1 pt-1">
                              <div className="flex items-center justify-between px-2 py-1 bg-rose-50 text-rose-800 rounded-lg border border-rose-200/80 sticky top-0 z-10 backdrop-blur-xs">
                                <span className="text-[11px] font-extrabold flex items-center space-x-1.5">
                                  <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                                  <span>EXTINTAS / DESATIVADAS ({categorized.extintas.length})</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const groupIds = categorized.extintas.map(s => s.id);
                                    const allSelected = groupIds.every(id => selectedSchoolIds.includes(id));
                                    if (allSelected) {
                                      onSelectSchoolIds(selectedSchoolIds.filter(id => !groupIds.includes(id)));
                                    } else {
                                      onSelectSchoolIds(Array.from(new Set([...selectedSchoolIds, ...groupIds])));
                                    }
                                  }}
                                  className="text-[10px] font-bold text-rose-700 hover:underline cursor-pointer"
                                >
                                  {categorized.extintas.every(s => selectedSchoolIds.includes(s.id)) ? 'Desmarcar' : 'Marcar grupo'}
                                </button>
                              </div>

                              <div className="space-y-1 pt-0.5">
                                {categorized.extintas.map((school) => {
                                  const isChecked = selectedSchoolIds.includes(school.id);
                                  const yearsCount = Object.keys(school.datasets).length;

                                  return (
                                    <div
                                      key={school.id}
                                      onClick={() => toggleSchool(school.id)}
                                      className={`flex items-start justify-between p-2 rounded-xl border transition-all cursor-pointer select-none ${
                                        isChecked
                                          ? 'bg-rose-50/60 border-rose-200 text-rose-950 shadow-2xs'
                                          : 'bg-white border-slate-200/70 text-slate-400 hover:bg-slate-50 hover:border-slate-300'
                                      }`}
                                    >
                                      <div className="flex items-start space-x-2 min-w-0">
                                        <div className="mt-0.5 shrink-0">
                                          {isChecked ? (
                                            <CheckSquare className="w-4 h-4 text-rose-600" />
                                          ) : (
                                            <Square className="w-4 h-4 text-slate-300" />
                                          )}
                                        </div>
                                        <div className="min-w-0">
                                          <p className="text-xs font-semibold leading-snug text-slate-700 truncate">
                                            {school.apelido ? school.apelido : school.nome}
                                          </p>
                                          <p className="text-[10px] text-rose-500 font-medium truncate">
                                            Extinta • {school.apelido ? `${school.nome} • ` : ''}INEP: {school.codigoInep || '-'}
                                          </p>
                                        </div>
                                      </div>

                                      <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md whitespace-nowrap ml-1.5 shrink-0 ${
                                        yearsCount > 0 ? 'bg-slate-100 text-slate-600 border border-slate-200' : 'bg-slate-100 text-slate-400 border border-slate-200'
                                      }`}>
                                        {yearsCount > 0 ? `${yearsCount} ano(s)` : 'Sem dados'}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </>
                      )}
                    </div>

                    {/* Popover Footer */}
                    <div className="pt-3 mt-2 border-t border-slate-100 space-y-2">
                      <button
                        onClick={() => setIsOpen(false)}
                        className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-2 px-4 rounded-xl text-xs transition-colors shadow-xs cursor-pointer"
                      >
                        Aplicar Seleção ({selectedSchoolIds.length} {selectedSchoolIds.length === 1 ? 'escola' : 'escolas'})
                      </button>

                      {onOpenFolderModal && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsOpen(false);
                            onOpenFolderModal();
                          }}
                          className="w-full flex items-center justify-center space-x-1.5 bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 font-bold py-1.5 px-3 rounded-xl text-xs transition-colors cursor-pointer"
                        >
                          <FolderOpen className="w-3.5 h-3.5 text-teal-600" />
                          <span>Importar Pastas de Escolas (Educacenso)</span>
                        </button>
                      )}
                    </div>

                  </div>
                </>
              )}
            </div>

            {/* Year Navigation Stepper */}
            {(() => {
              const baseYears = Array.from(new Set([...availableYears, '2024', '2025', '2026', '2027', selectedYear])).sort();
              const currentNum = parseInt(selectedYear, 10) || new Date().getFullYear();

              return (
                <div className="flex items-center bg-slate-100/90 rounded-xl p-0.5 border border-slate-300/80 shadow-2xs space-x-0.5">
                  <button
                    type="button"
                    onClick={() => onSelectYear(String(currentNum - 1))}
                    className="p-1 rounded-lg text-slate-600 hover:text-blue-700 hover:bg-white transition cursor-pointer"
                    title={`Navegar para o ano anterior (${currentNum - 1})`}
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>

                  <div className="flex items-center px-1">
                    <Calendar className="w-3.5 h-3.5 text-blue-600 mr-1 shrink-0" />
                    <select
                      value={selectedYear}
                      onChange={(e) => onSelectYear(e.target.value)}
                      className="bg-transparent text-xs text-slate-900 font-extrabold focus:outline-none cursor-pointer pr-1 whitespace-nowrap"
                    >
                      {baseYears.map(yr => {
                        const hasData = availableYears.includes(yr);
                        return (
                          <option key={yr} value={yr} className="bg-white text-slate-800 font-semibold">
                            {yr} {hasData ? '✓' : '(sem dados)'}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectYear(String(currentNum + 1))}
                    className="p-1 rounded-lg text-slate-600 hover:text-blue-700 hover:bg-white transition cursor-pointer"
                    title={`Navegar para o próximo ano (${currentNum + 1})`}
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })()}
            </div>
          </div>

          {/* Right: Action Controls */}
          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenCommandPalette && (
              <button
                type="button"
                onClick={onOpenCommandPalette}
                title="Busca rápida (Ctrl+K)"
                className="flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200/80 text-slate-600 px-2 py-1.5 rounded-lg text-xs font-medium border border-slate-200 transition-colors cursor-pointer"
              >
                <Search className="w-3.5 h-3.5 text-slate-500" />
                <kbd className="hidden 2xl:inline text-[10px] font-semibold bg-white px-1.5 py-0.2 rounded border border-slate-200 text-slate-500">
                  Ctrl+K
                </kbd>
              </button>
            )}

            {/* Relatório Impresso Button */}
            <button
              onClick={onOpenPrintModal}
              title="Gerar Relatório Imprimível"
              className="flex items-center gap-1.5 bg-white hover:bg-slate-50 text-slate-700 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-slate-500" />
              <span className="hidden 2xl:inline">Impresso</span>
            </button>

            {/* Relatórios de Análise & Auditoria Cruzada Button */}
            {onOpenAuditReportsModal && (
              <button
                onClick={onOpenAuditReportsModal}
                title="Relatório de Análise de Erros e Auditoria Cruzada (Educacenso)"
                className="flex items-center gap-1.5 bg-white hover:bg-slate-50 text-slate-700 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 transition-colors cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-slate-500" />
                <span className="hidden 2xl:inline">Auditoria</span>
              </button>
            )}

            {/* Monitoramento do Censo Button */}
            {onOpenCensoModal && (
              <button
                onClick={onOpenCensoModal}
                title="Acompanhamento e Gerenciamento das Escolas da Rede"
                className="flex items-center gap-1.5 bg-white hover:bg-slate-50 text-slate-700 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 transition-colors cursor-pointer"
              >
                <Building2 className="w-3.5 h-3.5 text-blue-600" />
                <span className="hidden 2xl:inline">Escolas</span>
                <span className="text-[11px] font-bold bg-slate-100 text-slate-700 px-1.5 py-0.2 rounded-md tabular-nums">
                  {schools.length}
                </span>
              </button>
            )}

            {/* Importar por Pastas Button (Primary Action) */}
            {onOpenFolderModal && (
              <button
                onClick={onOpenFolderModal}
                title="Importar Arquivos de Escolas Organizados em Pastas"
                className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 rounded-lg text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5 text-blue-100" />
                <span className="hidden sm:inline">Importar<span className="hidden 2xl:inline"> Pastas</span></span>
              </button>
            )}

            {/* Configurações Button */}
            {onOpenConfigModal && (
              <button
                onClick={onOpenConfigModal}
                title="Configurações Gerais, Timbrado e Gerenciamento de Escolas e Dados"
                className="flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5 text-slate-300" />
                <span className="hidden xl:inline">Configurações</span>
              </button>
            )}
          </div>

        </div>
      </div>
    </header>
  );
};
