import React, { useState, useMemo } from 'react';
import { SchoolInfo, ReportHeaderConfig } from '../types';
import { processRawData, FileReportType, fixMojibakeDeep } from '../utils/csvParser';
import { getSchoolStatusCategory } from '../utils/schoolUtils';
import { CensoStatusConfirmModal } from './CensoStatusConfirmModal';
import { GestoresReportModal, isRealPersonName } from './GestoresReportModal';
import { 
  Building2, 
  Search, 
  CheckCircle2, 
  XCircle, 
  AlertCircle, 
  Power, 
  EyeOff, 
  Eye, 
  Edit3, 
  Phone, 
  Mail, 
  Utensils, 
  UserCheck, 
  RefreshCw, 
  Plus, 
  Filter, 
  X,
  FileCheck,
  FileText,
  Trash2,
  ChevronDown,
  ChevronUp,
  ShieldAlert,
  AlertTriangle,
  Building,
  GraduationCap,
  FileSpreadsheet,
  FolderOpen,
  Users
} from 'lucide-react';

const normalizeSearch = (val?: string) =>
  (val || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

interface CensoSchoolsManagerModalProps {
  isOpen: boolean;
  schools: SchoolInfo[];
  selectedYear?: string;
  headerConfig?: ReportHeaderConfig;
  onClose: () => void;
  onUpdateSchool: (updatedSchool: SchoolInfo) => void;
  onResetCensoSchools: () => void;
  onAddSchool: (newSchool: SchoolInfo) => void;
  onOpenMasterImportModal?: () => void;
  onOpenFolderModal?: () => void;
}

export const CensoSchoolsManagerModal: React.FC<CensoSchoolsManagerModalProps> = ({
  isOpen,
  schools: rawSchools,
  selectedYear = '2026',
  headerConfig,
  onClose,
  onUpdateSchool,
  onResetCensoSchools,
  onAddSchool,
  onOpenMasterImportModal,
  onOpenFolderModal
}) => {
  const defaultYear = selectedYear || '2026';
  const cleanSchools = useMemo(() => fixMojibakeDeep(rawSchools), [rawSchools]);

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'atividade' | 'paralisada' | 'extinta' | 'desativada' | 'fechamento_aberto' | 'alertas'>('all');
  const [dependencyFilter, setDependencyFilter] = useState<'all' | 'Municipal' | 'Privada'>('all');
  const [isGestoresModalOpen, setIsGestoresModalOpen] = useState(false);
  
  // Status confirm modal state
  const [statusConfirmState, setStatusConfirmState] = useState<{
    isOpen: boolean;
    school?: SchoolInfo;
    targetStatus: string;
  }>({
    isOpen: false,
    targetStatus: ''
  });

  // Inline confirmation states (no window.confirm)
  const [fileToDelete, setFileToDelete] = useState<{ school: SchoolInfo; fileName: string; year: string } | null>(null);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);
  const [fileYearBySchool, setFileYearBySchool] = useState<Record<string, string>>({});

  // Edit school modal state
  const [editingSchool, setEditingSchool] = useState<SchoolInfo | null>(null);
  const [expandedFilesSchoolId, setExpandedFilesSchoolId] = useState<string | null>(null);

  // Add school modal state
  const [isAddingSchool, setIsAddingSchool] = useState(false);
  const [newSchoolName, setNewSchoolName] = useState('');
  const [newSchoolApelido, setNewSchoolApelido] = useState('');
  const [newSchoolInep, setNewSchoolInep] = useState('');
  const [newSchoolStatus, setNewSchoolStatus] = useState<string>('Em atividade');
  const [newSchoolLocalizacao, setNewSchoolLocalizacao] = useState<string>('Urbana');
  const [newSchoolDependencia, setNewSchoolDependencia] = useState<string>('Municipal');

  const getSchoolFilesYear = (school: SchoolInfo): string => {
    const chosen = fileYearBySchool[school.id];
    if (chosen && school.datasets?.[chosen]) return chosen;
    if ((school.datasets?.[defaultYear]?.rawFiles || []).length > 0) return defaultYear;
    const yearsWithFiles = Object.keys(school.datasets || {})
      .filter(y => (school.datasets[y]?.rawFiles || []).length > 0)
      .sort()
      .reverse();
    return yearsWithFiles[0] || defaultYear;
  };

  
  const renderSchool = (school: SchoolInfo) => {
    const isAtiva = school.situacaoFuncionamento === 'Em atividade';
    const isParalisada = school.situacaoFuncionamento === 'Paralisada';
    const isExtinta = (school.situacaoFuncionamento || '').includes('Extinta');
    const isDesativadaLocal = !!school.desativadaMonitoramentoLocal;
    const isPrivada = school.dependenciaAdministrativa === 'Privada';
    const isFechada = school.situacaoFechamento === 'Fechada';
    const activeFilesYear = getSchoolFilesYear(school);
    const activeFilesList = school.datasets?.[activeFilesYear]?.rawFiles || [];
    const totalFilesCount = Object.values(school.datasets || {}).reduce(
      (sum, ds) => sum + (ds?.rawFiles?.length || 0),
      0
    );
    const yearsWithFiles = Object.keys(school.datasets || {})
      .filter(y => (school.datasets[y]?.rawFiles || []).length > 0)
      .sort()
      .reverse();

    return (
      <div
        key={school.id}
        className={`bg-white rounded-2xl p-4 border transition-all ${
          isDesativadaLocal
            ? 'border-slate-300 bg-slate-50 opacity-75'
            : isAtiva
            ? 'border-slate-200 hover:border-blue-300 shadow-2xs'
            : isParalisada
            ? 'border-amber-200 bg-amber-50/20 hover:border-amber-300'
            : 'border-slate-300 bg-slate-50/50'
        }`}
      >
        
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    
                    {/* Left Info */}
                    <div className="flex items-start space-x-3.5 flex-1">
                      <div className={`p-3 rounded-2xl shrink-0 ${
                        isAtiva ? 'bg-emerald-100 text-emerald-800' : isParalisada ? 'bg-amber-100 text-amber-800' : 'bg-slate-200 text-slate-700'
                      }`}>
                        <Building2 className="w-5 h-5" />
                      </div>

                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-extrabold text-slate-900 leading-snug">
                            {school.apelido ? school.apelido : school.nome}
                          </h3>

                          {school.apelido && (
                            <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-blue-100 text-blue-800 border border-blue-200">
                              Apelido
                            </span>
                          )}

                          {/* INEP Badge */}
                          <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200">
                            INEP: {school.codigoInep || 'Não informado'}
                          </span>

                          {/* Network Badge */}
                          <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md ${
                            isPrivada ? 'bg-purple-100 text-purple-800 border border-purple-200' : 'bg-blue-100 text-blue-800 border border-blue-200'
                          }`}>
                            {school.dependenciaAdministrativa || 'Municipal'}
                          </span>

                          {/* Location Badge */}
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200">
                            {school.localizacao || 'Urbana'}
                          </span>
                        </div>

                        {school.apelido && (
                          <p className="text-xs text-slate-500 font-medium truncate">
                            Nome Oficial: <span className="font-semibold text-slate-700">{school.nome}</span>
                          </p>
                        )}

                        {/* Status Badges Row */}
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {/* Situação Funcionamento */}
                          <span className={`text-[11px] font-extrabold px-2.5 py-0.5 rounded-full flex items-center gap-1 ${
                            isAtiva
                              ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                              : isParalisada
                              ? 'bg-amber-100 text-amber-900 border border-amber-300'
                              : 'bg-slate-200 text-slate-800 border border-slate-300'
                          }`}>
                            {isAtiva ? <CheckCircle2 className="w-3 h-3 text-emerald-600" /> : <Power className="w-3 h-3 text-amber-600" />}
                            {school.situacaoFuncionamento || 'Em atividade'}
                          </span>

                          {/* Fechamento do Censo */}
                          <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full flex items-center gap-1 ${
                            isFechada
                              ? 'bg-blue-100 text-blue-900 border border-blue-300'
                              : 'bg-rose-100 text-rose-900 border border-rose-300'
                          }`}>
                            <FileCheck className="w-3 h-3" />
                            Fechamento: {isFechada ? 'Concluído' : 'Pendente (Aberta)'}
                          </span>

                          {/* Alimentação Escolar */}
                          {isAtiva && (
                            <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full flex items-center gap-1 ${
                              school.ofereceAlimentacaoEscolar === 'Sim'
                                ? 'bg-slate-100 text-slate-700 border border-slate-200'
                                : 'bg-rose-100 text-rose-800 border border-rose-300'
                            }`}>
                              <Utensils className="w-3 h-3" />
                              Alimentação: {school.ofereceAlimentacaoEscolar || 'Não'}
                            </span>
                          )}

                          {/* Local Monitoring Status */}
                          {isDesativadaLocal && (
                            <span className="text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-slate-800 text-white flex items-center gap-1">
                              <EyeOff className="w-3 h-3" />
                              Não Acompanhar (Desativada)
                            </span>
                          )}
                        </div>

                        {/* Extra Details Row */}
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 pt-1.5">
                          {school.gestorEscolar && (
                            <span className="flex items-center gap-1 font-semibold text-slate-800">
                              <UserCheck className="w-3.5 h-3.5 text-blue-600" />
                              Gestor: {isRealPersonName(school.gestorEscolar) ? school.gestorEscolar : school.gestorEscolar === 'Sim' ? 'Cadastrado no Censo' : school.gestorEscolar}
                            </span>
                          )}

                          {school.telefone && school.telefone !== 'Não foi informado' && (
                            <span className="flex items-center gap-1">
                              <Phone className="w-3.5 h-3.5 text-slate-400" />
                              {school.telefone}
                            </span>
                          )}

                          {school.email && school.email !== 'Não foi informado' && (
                            <span className="flex items-center gap-1">
                              <Mail className="w-3.5 h-3.5 text-slate-400" />
                              {school.email}
                            </span>
                          )}
                        </div>

                      </div>
                    </div>

                    {/* Right Actions */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0 border-t lg:border-t-0 pt-3 lg:pt-0 border-slate-200">
                      
                      {/* Arquivos do Censo */}
                      <button
                        onClick={() => setExpandedFilesSchoolId(expandedFilesSchoolId === school.id ? null : school.id)}
                        className={`flex items-center space-x-1 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer border ${
                          expandedFilesSchoolId === school.id
                            ? 'bg-blue-100 text-blue-900 border-blue-300'
                            : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-300'
                        }`}
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Arquivos ({totalFilesCount})</span>
                        {expandedFilesSchoolId === school.id ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                      </button>

                      {/* Mudar Situação (Ativar / Paralisar) */}
                      {!isExtinta && (
                        <button
                          onClick={() => handleOpenStatusConfirm(school, isAtiva ? 'Paralisada' : 'Em atividade')}
                          className={`flex items-center space-x-1 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer border ${
                            isAtiva
                              ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-300'
                              : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-300'
                          }`}
                        >
                          <Power className="w-3.5 h-3.5" />
                          <span>{isAtiva ? 'Paralisar Escola' : 'Ativar Escola'}</span>
                        </button>
                      )}

                      {/* Toggle Não Acompanhar / Desativar do Monitoramento Municipal */}
                      <button
                        onClick={() => handleToggleMonitoramento(school)}
                        title={isDesativadaLocal ? 'Reativar no monitoramento municipal' : 'Marcar como Não Acompanhar / Desativada do Monitoramento Municipal'}
                        className={`flex items-center space-x-1 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer border ${
                          isDesativadaLocal
                            ? 'bg-blue-50 hover:bg-blue-100 text-blue-800 border-blue-300'
                            : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-300'
                        }`}
                      >
                        {isDesativadaLocal ? <Eye className="w-3.5 h-3.5 text-blue-600" /> : <EyeOff className="w-3.5 h-3.5 text-slate-500" />}
                        <span>{isDesativadaLocal ? 'Acompanhar' : 'Não Acompanhar'}</span>
                      </button>

                      {/* Editar Dados do Censo */}
                      <button
                        onClick={() => setEditingSchool(school)}
                        className="flex items-center space-x-1 bg-slate-800 hover:bg-slate-900 text-white px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer shadow-2xs"
                      >
                        <Edit3 className="w-3.5 h-3.5 text-blue-400" />
                        <span>Editar Fechamento</span>
                      </button>

                    </div>

                  </div>
                  
                  {/* Expandable Files Section */}
                  {expandedFilesSchoolId === school.id && (
                    <div className="mt-4 pt-4 border-t border-slate-200 animate-in fade-in slide-in-from-top-2 duration-200">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                        <h4 className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                          <FileText className="w-4 h-4 text-slate-400" />
                          Arquivos Importados (Censo {activeFilesYear})
                        </h4>
                        {yearsWithFiles.length > 1 && (
                          <div className="flex items-center gap-1">
                            {yearsWithFiles.map(yr => (
                              <button
                                key={yr}
                                type="button"
                                onClick={() => setFileYearBySchool(prev => ({ ...prev, [school.id]: yr }))}
                                className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition cursor-pointer ${
                                  yr === activeFilesYear
                                    ? 'bg-blue-600 text-white border-blue-600'
                                    : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                                }`}
                              >
                                {yr} ({school.datasets[yr]?.rawFiles?.length || 0})
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      
                      {activeFilesList.length === 0 ? (
                        <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 text-center">
                          <p className="text-xs text-slate-500">Nenhum arquivo importado para esta escola.</p>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {activeFilesList.map((file, idx) => (
                            <div key={idx} className="flex items-center justify-between bg-white border border-slate-200 rounded-xl p-3">
                              <div className="flex flex-col">
                                <span className="text-xs font-extrabold text-slate-800 truncate max-w-sm" title={file.fileName}>{file.fileName}</span>
                                <div className="flex items-center gap-2 mt-1">
                                  <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md uppercase">
                                    {file.type.replace(/_/g, ' ')}
                                  </span>
                                  <span className="text-[10px] text-slate-400 font-medium">
                                    {file.rowCount} registros
                                  </span>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => setFileToDelete({ school, fileName: file.fileName, year: activeFilesYear })}
                                className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                                title="Apagar e Reprocessar"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

      </div>
    );
  };


  // Filtered schools logic
  const filteredSchools = useMemo(() => {
    const search = normalizeSearch(searchTerm);
    return cleanSchools.filter(s => {
      // Search
      const matchesSearch = !search || (
        normalizeSearch(s.nome).includes(search) ||
        normalizeSearch(s.apelido).includes(search) ||
        (s.codigoInep || '').toLowerCase().includes(search) ||
        normalizeSearch(s.gestorEscolar).includes(search) ||
        normalizeSearch(s.email).includes(search)
      );

      if (!matchesSearch) return false;

      // Dependency filter
      if (dependencyFilter !== 'all') {
        const dep = s.dependenciaAdministrativa || 'Municipal';
        if (dep.toLowerCase() !== dependencyFilter.toLowerCase()) return false;
      }

      // Status filter
      if (statusFilter === 'atividade') {
        return s.situacaoFuncionamento === 'Em atividade';
      }
      if (statusFilter === 'paralisada') {
        return s.situacaoFuncionamento === 'Paralisada';
      }
      if (statusFilter === 'extinta') {
        return (s.situacaoFuncionamento || '').includes('Extinta');
      }
      if (statusFilter === 'desativada') {
        return !!s.desativadaMonitoramentoLocal;
      }
      if (statusFilter === 'fechamento_aberto') {
        return (s.situacaoFechamento || 'Aberta') === 'Aberta';
      }
      if (statusFilter === 'alertas') {
        // Alertas: Ativa sem alimentação OU ativa/paralisada sem gestor ou sem telefone
        const isAtiva = s.situacaoFuncionamento === 'Em atividade';
        const semAlimentacao = isAtiva && s.ofereceAlimentacaoEscolar === 'Não';
        const semGestor = (isAtiva || s.situacaoFuncionamento === 'Paralisada') && (!s.gestorEscolar || s.gestorEscolar === 'Não');
        const fechamentoAberto = (s.situacaoFechamento || 'Aberta') === 'Aberta';
        return semAlimentacao || semGestor || fechamentoAberto;
      }

      return true;
    }).sort((a, b) => {
      const catA = getSchoolStatusCategory(a);
      const catB = getSchoolStatusCategory(b);
      const order: Record<string, number> = { em_atividade: 1, paralisada: 2, extinta: 3 };
      if (order[catA] !== order[catB]) {
        return order[catA] - order[catB];
      }
      return a.nome.localeCompare(b.nome, 'pt-BR');
    });
  }, [cleanSchools, searchTerm, statusFilter, dependencyFilter]);

  if (!isOpen) return null;

  // Overall counts for summary cards
  const totalCount = cleanSchools.length;
  const emAtividadeCount = cleanSchools.filter(s => s.situacaoFuncionamento === 'Em atividade').length;
  const paralisadasCount = cleanSchools.filter(s => s.situacaoFuncionamento === 'Paralisada').length;
  const extintasCount = cleanSchools.filter(s => (s.situacaoFuncionamento || '').includes('Extinta')).length;
  const desativadasLocalCount = cleanSchools.filter(s => s.desativadaMonitoramentoLocal).length;
  
  const fechamentoAbertoCount = cleanSchools.filter(s => (s.situacaoFechamento || 'Aberta') === 'Aberta').length;
  const fechamentoConcluidoCount = cleanSchools.filter(s => s.situacaoFechamento === 'Fechada').length;

  const alertasAlimentacaoCount = cleanSchools.filter(s => s.situacaoFuncionamento === 'Em atividade' && s.ofereceAlimentacaoEscolar === 'Não').length;
  const semGestorCount = cleanSchools.filter(s => s.situacaoFuncionamento === 'Em atividade' && (!s.gestorEscolar || s.gestorEscolar === 'Não')).length;

  const confirmDeleteFile = () => {
    if (!fileToDelete) return;
    const { school, fileName, year } = fileToDelete;
    const currentDataset = school.datasets?.[year];
    if (!currentDataset || !currentDataset.rawFiles) {
      setFileToDelete(null);
      return;
    }

    const newRawFiles = currentDataset.rawFiles.filter(f => f.fileName !== fileName);

    // Reprocess
    const rawFilesToProcess = newRawFiles.map(f => ({
      type: f.type as FileReportType,
      matrix: f.matrix
    }));

    const processedDataset = processRawData(rawFilesToProcess);
    processedDataset.rawFiles = newRawFiles;
    processedDataset.rawFilesCount = newRawFiles.length;
    processedDataset.year = year;
    processedDataset.lastUpdated = new Date().toISOString();

    const updatedSchool: SchoolInfo = {
      ...school,
      datasets: {
        ...(school.datasets || {}),
        [year]: processedDataset
      }
    };

    onUpdateSchool(updatedSchool);
    setFileToDelete(null);
  };


  // Toggle "Não Acompanhar / Desativada do Monitoramento Municipal"
  const handleToggleMonitoramento = (school: SchoolInfo) => {
    const updated: SchoolInfo = {
      ...school,
      desativadaMonitoramentoLocal: !school.desativadaMonitoramentoLocal
    };
    onUpdateSchool(updated);
  };

  // Open status change confirm
  const handleOpenStatusConfirm = (school: SchoolInfo, newStatus: string) => {
    setStatusConfirmState({
      isOpen: true,
      school,
      targetStatus: newStatus
    });
  };

  // Confirm status change
  const handleConfirmStatusChange = () => {
    if (!statusConfirmState.school) return;
    const updated: SchoolInfo = {
      ...statusConfirmState.school,
      situacaoFuncionamento: statusConfirmState.targetStatus
    };
    onUpdateSchool(updated);
    setStatusConfirmState({ isOpen: false, targetStatus: '' });
  };

  // Save edited school
  const handleSaveEditedSchool = (e: React.FormEvent) => {
    e.preventDefault();
    if (editingSchool) {
      onUpdateSchool(editingSchool);
      setEditingSchool(null);
    }
  };

  // Create new school submit
  const handleCreateNewSchool = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSchoolName.trim()) return;

    const newSchool: SchoolInfo = {
      id: `escola_${Date.now()}`,
      codigoInep: newSchoolInep.trim() || 'Não informado',
      nome: newSchoolName.trim().toUpperCase(),
      apelido: newSchoolApelido.trim() || undefined,
      municipio: 'Porto de Pedras',
      uf: 'AL',
      situacaoFuncionamento: newSchoolStatus,
      situacaoFechamento: 'Aberta',
      localizacao: newSchoolLocalizacao,
      dependenciaAdministrativa: newSchoolDependencia,
      ofereceAlimentacaoEscolar: newSchoolStatus === 'Em atividade' ? 'Sim' : '-',
      formaColeta: newSchoolStatus === 'Em atividade' ? 'On line' : 'Não iniciou',
      datasets: {
        [defaultYear]: {
          year: defaultYear,
          students: [],
          studentEnrollmentsCount: 0,
          teachers: [],
          classes: [],
          aeeLinks: [],
          rawFilesCount: 0,
          lastUpdated: new Date().toISOString()
        }
      }
    };

    onAddSchool(newSchool);
    setIsAddingSchool(false);
    setNewSchoolName('');
    setNewSchoolApelido('');
    setNewSchoolInep('');
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-6xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150 my-auto">
        
        {/* Header */}
        <div className="p-4 sm:p-5 bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 text-white flex items-center justify-between shrink-0 border-b border-slate-800">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-blue-600/30 rounded-xl border border-blue-500/40 text-blue-400">
              <Building2 className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-white leading-tight flex items-center gap-2">
                Monitoramento e Gerenciamento do Censo Escolar
                <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 border border-blue-400/30">
                  {totalCount} Unidades
                </span>
              </h2>
              <p className="text-xs text-slate-300 mt-0.5">
                Controle de situação funcional (Ativa/Paralisada/Extinta), fechamento do Censo e acompanhamento municipal.
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            {onOpenFolderModal && (
              <button
                onClick={() => {
                  onClose();
                  onOpenFolderModal();
                }}
                className="flex items-center space-x-1.5 bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold px-3 py-2 rounded-xl transition cursor-pointer shadow-xs border border-teal-500/50"
                title="Importar Arquivos Organizados em Pastas por Escola"
              >
                <FolderOpen className="w-4 h-4 text-teal-100" />
                <span className="hidden sm:inline">Importar por Pastas</span>
              </button>
            )}

            {onOpenMasterImportModal && (
              <button
                onClick={() => {
                  onClose();
                  onOpenMasterImportModal();
                }}
                className="flex items-center space-x-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-3 py-2 rounded-xl transition cursor-pointer shadow-xs border border-emerald-500/50"
                title="Importar Relatório Mestre de Coleta do Educacenso (.CSV/.XLSX)"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-100" />
                <span className="hidden sm:inline">Importar Relatório Mestre</span>
              </button>
            )}

            <button
              onClick={() => setIsGestoresModalOpen(true)}
              className="flex items-center space-x-1.5 bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold px-3 py-2 rounded-xl transition cursor-pointer shadow-xs border border-purple-500/50"
              title="Exportar Lista Formatada dos Gestores/Diretores Escolares"
            >
              <Users className="w-4 h-4 text-purple-100" />
              <span className="hidden sm:inline">Exportar Gestores</span>
            </button>

            <button
              onClick={() => setIsAddingSchool(true)}
              className="flex items-center space-x-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold px-3 py-2 rounded-xl transition cursor-pointer shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span className="hidden sm:inline">Nova Escola</span>
            </button>

            <button
              onClick={onClose}
              className="text-slate-400 hover:text-white p-2 rounded-xl hover:bg-white/10 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Dashboard Diagnostic Cards */}
        <div className="p-4 bg-slate-50 border-b border-slate-200 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 shrink-0">
          {/* Card Total */}
          <div 
            onClick={() => { setStatusFilter('all'); setDependencyFilter('all'); }}
            className={`p-3 rounded-xl border cursor-pointer transition-all ${
              statusFilter === 'all' ? 'bg-white border-blue-500 shadow-md ring-2 ring-blue-500/20' : 'bg-white border-slate-200 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between text-slate-500 mb-1">
              <span className="text-[10px] font-bold uppercase tracking-wider">Total Escolas</span>
              <Building className="w-3.5 h-3.5 text-slate-400" />
            </div>
            <p className="text-xl font-extrabold text-slate-900">{totalCount}</p>
            <p className="text-[10px] text-slate-500 font-medium mt-0.5">Base Porto de Pedras</p>
          </div>

          {/* Card Ativas */}
          <div 
            onClick={() => setStatusFilter('atividade')}
            className={`p-3 rounded-xl border cursor-pointer transition-all ${
              statusFilter === 'atividade' ? 'bg-emerald-50 border-emerald-500 shadow-md ring-2 ring-emerald-500/20' : 'bg-white border-slate-200 hover:border-emerald-300'
            }`}
          >
            <div className="flex items-center justify-between text-emerald-600 mb-1">
              <span className="text-[10px] font-bold uppercase tracking-wider">Em Atividade</span>
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
            </div>
            <p className="text-xl font-extrabold text-emerald-900">{emAtividadeCount}</p>
            <p className="text-[10px] text-emerald-700 font-medium mt-0.5">Em funcionamento</p>
          </div>

          {/* Card Paralisadas */}
          <div 
            onClick={() => setStatusFilter('paralisada')}
            className={`p-3 rounded-xl border cursor-pointer transition-all ${
              statusFilter === 'paralisada' ? 'bg-amber-50 border-amber-500 shadow-md ring-2 ring-amber-500/20' : 'bg-white border-slate-200 hover:border-amber-300'
            }`}
          >
            <div className="flex items-center justify-between text-amber-600 mb-1">
              <span className="text-[10px] font-bold uppercase tracking-wider">Paralisadas</span>
              <Power className="w-3.5 h-3.5 text-amber-500" />
            </div>
            <p className="text-xl font-extrabold text-amber-900">{paralisadasCount}</p>
            <p className="text-[10px] text-amber-700 font-medium mt-0.5">Requer fechamento</p>
          </div>

          {/* Card Extintas */}
          <div 
            onClick={() => setStatusFilter('extinta')}
            className={`p-3 rounded-xl border cursor-pointer transition-all ${
              statusFilter === 'extinta' ? 'bg-slate-100 border-slate-400 shadow-md ring-2 ring-slate-400/20' : 'bg-white border-slate-200 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between text-slate-500 mb-1">
              <span className="text-[10px] font-bold uppercase tracking-wider">Extintas</span>
              <XCircle className="w-3.5 h-3.5 text-slate-400" />
            </div>
            <p className="text-xl font-extrabold text-slate-700">{extintasCount}</p>
            <p className="text-[10px] text-slate-500 font-medium mt-0.5">Projetos anteriores</p>
          </div>

          {/* Card Fechamento Aberto */}
          <div 
            onClick={() => setStatusFilter('fechamento_aberto')}
            className={`p-3 rounded-xl border cursor-pointer transition-all ${
              statusFilter === 'fechamento_aberto' ? 'bg-rose-50 border-rose-500 shadow-md ring-2 ring-rose-500/20' : 'bg-white border-slate-200 hover:border-rose-300'
            }`}
          >
            <div className="flex items-center justify-between text-rose-600 mb-1">
              <span className="text-[10px] font-bold uppercase tracking-wider">Fechamento Aberto</span>
              <FileCheck className="w-3.5 h-3.5 text-rose-500" />
            </div>
            <p className="text-xl font-extrabold text-rose-900">{fechamentoAbertoCount}</p>
            <p className="text-[10px] text-rose-700 font-medium mt-0.5">{fechamentoConcluidoCount} Concluído(s)</p>
          </div>

          {/* Card Alertas */}
          <div 
            onClick={() => setStatusFilter('alertas')}
            className={`p-3 rounded-xl border cursor-pointer transition-all ${
              statusFilter === 'alertas' ? 'bg-purple-50 border-purple-500 shadow-md ring-2 ring-purple-500/20' : 'bg-white border-slate-200 hover:border-purple-300'
            }`}
          >
            <div className="flex items-center justify-between text-purple-600 mb-1">
              <span className="text-[10px] font-bold uppercase tracking-wider">Pendências Censo</span>
              <ShieldAlert className="w-3.5 h-3.5 text-purple-500" />
            </div>
            <p className="text-xl font-extrabold text-purple-900">{alertasAlimentacaoCount + semGestorCount}</p>
            <p className="text-[10px] text-purple-700 font-medium mt-0.5">Alimentação ou Gestor</p>
          </div>
        </div>

        {/* Filters & Search Toolbar */}
        <div className="p-3 sm:p-4 bg-white border-b border-slate-200 flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between shrink-0">
          
          {/* Search Input */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <input
              type="text"
              placeholder="Buscar por nome da escola, código INEP, gestor ou e-mail..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {/* Filter Dropdowns */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center space-x-1 bg-slate-100 rounded-xl p-1 border border-slate-200 text-xs">
              <span className="text-[11px] font-bold text-slate-500 px-2">Filtro:</span>
              
              <button
                onClick={() => setStatusFilter('all')}
                className={`px-2.5 py-1 rounded-lg font-bold transition ${
                  statusFilter === 'all' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Todas ({totalCount})
              </button>

              <button
                onClick={() => setStatusFilter('atividade')}
                className={`px-2.5 py-1 rounded-lg font-bold transition ${
                  statusFilter === 'atividade' ? 'bg-emerald-600 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Ativas ({emAtividadeCount})
              </button>

              <button
                onClick={() => setStatusFilter('paralisada')}
                className={`px-2.5 py-1 rounded-lg font-bold transition ${
                  statusFilter === 'paralisada' ? 'bg-amber-600 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Paralisadas ({paralisadasCount})
              </button>

              <button
                onClick={() => setStatusFilter('desativada')}
                className={`px-2.5 py-1 rounded-lg font-bold transition ${
                  statusFilter === 'desativada' ? 'bg-slate-800 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Não Acompanhar ({desativadasLocalCount})
              </button>
            </div>

            <select
              value={dependencyFilter}
              onChange={(e) => setDependencyFilter(e.target.value as any)}
              className="bg-slate-100 border border-slate-300 text-xs font-bold rounded-xl px-3 py-2 text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="all">Rede: Todas</option>
              <option value="Municipal">Municipal</option>
              <option value="Privada">Privada</option>
            </select>

            <button
              type="button"
              onClick={() => setIsResetConfirmOpen(true)}
              title="Restaurar lista oficial de 32 escolas do Censo Inep"
              className="flex items-center space-x-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 font-bold px-3 py-2 rounded-xl text-xs transition cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 text-slate-600" />
              <span className="hidden lg:inline">Restaurar 32 Escolas Oficial</span>
            </button>
          </div>

        </div>

        {/* Main Schools List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-100/60">
          {filteredSchools.length === 0 ? (
            <div className="bg-white rounded-2xl p-8 text-center border border-slate-200">
              <AlertCircle className="w-10 h-10 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-extrabold text-slate-700">Nenhuma escola encontrada com os filtros selecionados.</p>
              <p className="text-xs text-slate-500 mt-1">Tente ajustar a busca ou limpar os filtros de exibição.</p>
            </div>
          ) : (
            statusFilter === 'all' && searchTerm === '' ? (
              <div className="space-y-6">
                <div>
                  <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-3 px-2">Escolas Ativas ({emAtividadeCount})</h3>
                  <div className="space-y-3">
                    {filteredSchools.filter(s => s.situacaoFuncionamento === 'Em atividade').map(renderSchool)}
                  </div>
                </div>
                
                {(paralisadasCount > 0 || extintasCount > 0) && (
                  <div>
                    <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-3 px-2 pt-2 border-t border-slate-200">
                      Escolas Paralisadas e Extintas ({paralisadasCount + extintasCount})
                    </h3>
                    <div className="space-y-3">
                      {filteredSchools.filter(s => s.situacaoFuncionamento === 'Paralisada' || (s.situacaoFuncionamento || '').includes('Extinta')).map(renderSchool)}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {filteredSchools.map(renderSchool)}
              </div>
            )
          )} 
        </div>

        {/* Footer */}
        <div className="p-4 bg-white border-t border-slate-200 flex items-center justify-between shrink-0">
          <p className="text-xs text-slate-500 font-semibold">
            Porto de Pedras / AL • Censo Escolar Inep {defaultYear}
          </p>

          <button
            onClick={onClose}
            className="px-5 py-2 bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs rounded-xl transition cursor-pointer shadow-xs"
          >
            Concluir / Fechar
          </button>
        </div>

      </div>

      {/* Confirmation Modal for Activating/Paralyzing */}
      <CensoStatusConfirmModal
        isOpen={statusConfirmState.isOpen}
        schoolName={statusConfirmState.school?.nome || ''}
        currentStatus={statusConfirmState.school?.situacaoFuncionamento || ''}
        targetStatus={statusConfirmState.targetStatus}
        onConfirm={handleConfirmStatusChange}
        onClose={() => setStatusConfirmState({ isOpen: false, targetStatus: '' })}
      />

      {/* Modal for Editing Censo School Details */}
      {editingSchool && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <form onSubmit={handleSaveEditedSchool}>
              
              <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
                <div>
                  <h3 className="font-extrabold text-sm text-white">Editar Dados & Fechamento do Censo</h3>
                  <p className="text-xs text-slate-300 font-medium truncate max-w-xs">{editingSchool.nome}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingSchool(null)}
                  className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/10"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 space-y-3.5 text-xs text-slate-800 max-h-[75vh] overflow-y-auto">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Nome Completo Oficial *</label>
                  <input
                    type="text"
                    value={editingSchool.nome}
                    onChange={(e) => setEditingSchool({ ...editingSchool, nome: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                    required
                  />
                  <p className="text-[10px] text-slate-500 mt-1">Utilizado em relatórios oficiais, atas e documentos de exportação.</p>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Apelido / Nome Abreviado <span className="font-normal text-slate-500 text-[11px]">(Para acompanhamento no sistema)</span>
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: Sebastião Falcão"
                    value={editingSchool.apelido || ''}
                    onChange={(e) => setEditingSchool({ ...editingSchool, apelido: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <p className="text-[10px] text-slate-500 mt-1">
                    Exibido para facilidade de acompanhamento visual na barra superior e menus do sistema.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Código INEP</label>
                    <input
                      type="text"
                      value={editingSchool.codigoInep || ''}
                      onChange={(e) => setEditingSchool({ ...editingSchool, codigoInep: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Situação de Funcionamento</label>
                    <select
                      value={editingSchool.situacaoFuncionamento || 'Em atividade'}
                      onChange={(e) => setEditingSchool({ ...editingSchool, situacaoFuncionamento: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="Em atividade">Em atividade</option>
                      <option value="Paralisada">Paralisada</option>
                      <option value="Extinta em projetos anteriores">Extinta em projetos anteriores</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Status do Fechamento Censo</label>
                    <select
                      value={editingSchool.situacaoFechamento || 'Aberta'}
                      onChange={(e) => setEditingSchool({ ...editingSchool, situacaoFechamento: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="Aberta">Aberta (Pendente)</option>
                      <option value="Fechada">Fechada (Concluída)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Oferece Alimentação Escolar?</label>
                    <select
                      value={editingSchool.ofereceAlimentacaoEscolar || 'Sim'}
                      onChange={(e) => setEditingSchool({ ...editingSchool, ofereceAlimentacaoEscolar: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="Sim">Sim</option>
                      <option value="Não">Não</option>
                      <option value="-">- (Não se aplica)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Nome do Diretor / Gestor Escolar</label>
                  <input
                    type="text"
                    placeholder="Nome completo do gestor responsável"
                    value={editingSchool.gestorEscolar || ''}
                    onChange={(e) => setEditingSchool({ ...editingSchool, gestorEscolar: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Telefone Contato</label>
                    <input
                      type="text"
                      value={editingSchool.telefone || ''}
                      onChange={(e) => setEditingSchool({ ...editingSchool, telefone: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">E-mail Institucional</label>
                    <input
                      type="text"
                      value={editingSchool.email || ''}
                      onChange={(e) => setEditingSchool({ ...editingSchool, email: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Dependência Administrativa</label>
                    <select
                      value={editingSchool.dependenciaAdministrativa || 'Municipal'}
                      onChange={(e) => setEditingSchool({ ...editingSchool, dependenciaAdministrativa: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="Municipal">Municipal</option>
                      <option value="Privada">Privada</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Localização</label>
                    <select
                      value={editingSchool.localizacao || 'Urbana'}
                      onChange={(e) => setEditingSchool({ ...editingSchool, localizacao: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="Urbana">Urbana</option>
                      <option value="Rural">Rural</option>
                    </select>
                  </div>
                </div>

                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                  <label className="flex items-center space-x-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={!!editingSchool.desativadaMonitoramentoLocal}
                      onChange={(e) => setEditingSchool({ ...editingSchool, desativadaMonitoramentoLocal: e.target.checked })}
                      className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                    />
                    <span className="text-xs font-extrabold text-slate-800">
                      Não Acompanhar / Desativada do Monitoramento Municipal
                    </span>
                  </label>
                  <p className="text-[11px] text-slate-500 mt-1 pl-6">
                    Marque esta opção para escolas privadas ou unidades das quais você não deseja emitir relatórios de acompanhamento municipal.
                  </p>
                </div>

              </div>

              <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end space-x-2">
                <button
                  type="button"
                  onClick={() => setEditingSchool(null)}
                  className="px-4 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-bold rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold rounded-xl shadow-xs"
                >
                  Salvar Alterações
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* Modal for Adding New School */}
      {isAddingSchool && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <form onSubmit={handleCreateNewSchool}>
              <div className="p-4 bg-blue-600 text-white flex items-center justify-between">
                <h3 className="font-extrabold text-sm text-white">Cadastrar Nova Escola</h3>
                <button
                  type="button"
                  onClick={() => setIsAddingSchool(false)}
                  className="text-white/80 hover:text-white p-1 rounded-lg"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 space-y-3 text-xs text-slate-800">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Nome Completo Oficial *</label>
                  <input
                    type="text"
                    placeholder="Ex: ESCOLA MUNICIPAL EXEMPLO"
                    value={newSchoolName}
                    onChange={(e) => setNewSchoolName(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                    required
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Apelido / Nome Abreviado (Opcional)</label>
                  <input
                    type="text"
                    placeholder="Ex: Sebastião Falcão"
                    value={newSchoolApelido}
                    onChange={(e) => setNewSchoolApelido(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <p className="text-[10px] text-slate-500 mt-0.5">Nome reduzido apenas para facilitador de acompanhamento no sistema.</p>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Código INEP</label>
                  <input
                    type="text"
                    placeholder="Ex: 27012345"
                    value={newSchoolInep}
                    onChange={(e) => setNewSchoolInep(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Situação</label>
                    <select
                      value={newSchoolStatus}
                      onChange={(e) => setNewSchoolStatus(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold"
                    >
                      <option value="Em atividade">Em atividade</option>
                      <option value="Paralisada">Paralisada</option>
                      <option value="Extinta em projetos anteriores">Extinta</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Localização</label>
                    <select
                      value={newSchoolLocalizacao}
                      onChange={(e) => setNewSchoolLocalizacao(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold"
                    >
                      <option value="Urbana">Urbana</option>
                      <option value="Rural">Rural</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Dependência Administrativa</label>
                  <select
                    value={newSchoolDependencia}
                    onChange={(e) => setNewSchoolDependencia(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold"
                  >
                    <option value="Municipal">Municipal</option>
                    <option value="Privada">Privada</option>
                  </select>
                </div>
              </div>

              <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end space-x-2">
                <button
                  type="button"
                  onClick={() => setIsAddingSchool(false)}
                  className="px-4 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-bold rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold rounded-xl shadow-xs"
                >
                  Cadastrar Escola
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Inline Confirmation Modal for Deleting an Imported File */}
      {fileToDelete && (
        <div className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center space-x-3 text-rose-600">
              <div className="p-3 bg-rose-100 rounded-xl">
                <Trash2 className="w-6 h-6 text-rose-600" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Apagar Arquivo Importado?</h3>
                <p className="text-xs text-slate-500 font-medium">Censo {fileToDelete.year}</p>
              </div>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed bg-slate-50 border border-slate-200 p-3 rounded-xl">
              Tem certeza que deseja apagar o arquivo <strong className="text-slate-900">"{fileToDelete.fileName}"</strong> da escola <strong className="text-slate-900">{fileToDelete.school.nome}</strong>? Os dados desta escola serão reprocessados automaticamente.
            </p>
            <div className="flex items-center justify-end space-x-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setFileToDelete(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmDeleteFile}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white transition shadow-xs cursor-pointer"
              >
                Apagar e Reprocessar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Inline Confirmation Modal for Resetting 32 Censo Schools */}
      {isResetConfirmOpen && (
        <div className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center space-x-3 text-amber-600">
              <div className="p-3 bg-amber-100 rounded-xl">
                <AlertTriangle className="w-6 h-6 text-amber-600" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Restaurar 32 Escolas Oficiais?</h3>
                <p className="text-xs text-slate-500 font-medium">Ação irreversível nos cadastros manuais</p>
              </div>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed bg-slate-50 border border-slate-200 p-3 rounded-xl">
              Deseja restaurar as 32 escolas originais do Censo Porto de Pedras? Alterações manuais personalizadas serão resetadas para o padrão do relatório.
            </p>
            <div className="flex items-center justify-end space-x-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsResetConfirmOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsResetConfirmOpen(false);
                  onResetCensoSchools();
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white transition shadow-xs cursor-pointer"
              >
                Sim, Restaurar Lista Oficial
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Gestores Report Modal */}
      <GestoresReportModal
        isOpen={isGestoresModalOpen}
        onClose={() => setIsGestoresModalOpen(false)}
        schools={cleanSchools}
        year={defaultYear}
        headerConfig={headerConfig}
        teachers={cleanSchools.flatMap(s =>
          s.datasets?.[defaultYear]?.teachers ||
          Object.values(s.datasets || {}).flatMap((d: any) => d?.teachers || [])
        )}
      />

    </div>
  );
};
