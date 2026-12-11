import React, { useState, useEffect, useMemo } from 'react';
import { ReportHeaderConfig, SignatureConfig, SchoolInfo, SchoolDataset } from '../types';
import { DEFAULT_HEADER_CONFIG } from './ReportHeaderConfigModal';
import { parseFileToMatrix, detectReportType, processRawData, FileReportType, fixMojibake, fixMojibakeDeep } from '../utils/csvParser';
import { 
  X, 
  Settings, 
  FileText, 
  Database, 
  Trash2, 
  RotateCcw, 
  Save, 
  Check, 
  Plus, 
  Image as ImageIcon, 
  AlertTriangle,
  School,
  Sliders,
  Edit2,
  Upload,
  UploadCloud,
  FileSpreadsheet,
  CheckCircle2,
  Building2,
  HardDrive,
  Download,
  ShieldCheck,
  Monitor
} from 'lucide-react';
import {
  exportFullBackupJSON,
  importFullBackupJSON,
  getLastBackupTimestamp,
  loadReportDisplayPrefs,
  saveReportDisplayPrefs
} from '../utils/storage';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  headerConfig: ReportHeaderConfig;
  onSaveHeaderConfig: (newConfig: ReportHeaderConfig) => void;
  schools: SchoolInfo[];
  currentSchool?: SchoolInfo;
  selectedYear: string;
  onSaveSchool: (school: SchoolInfo) => void;
  onUpdateSchool: (school: SchoolInfo) => void;
  onDeleteSchool: (schoolId: string) => void;
  onDatasetImportedForSchool: (schoolId: string, year: string, dataset: SchoolDataset) => void;
  onOpenImportModalForSchool?: (schoolId: string, year?: string) => void;
  onOpenMasterImportModal?: () => void;
  onOpenFolderModal?: () => void;
  onClearYearData: () => void;
  onDeleteCurrentSchool: () => void;
  onClearAllSystemData: () => void;
  onRestoreBackup?: (restoredSchools: SchoolInfo[], restoredHeaderConfig: ReportHeaderConfig) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  headerConfig,
  onSaveHeaderConfig,
  schools,
  currentSchool,
  selectedYear,
  onSaveSchool,
  onUpdateSchool,
  onDeleteSchool,
  onDatasetImportedForSchool,
  onOpenImportModalForSchool,
  onOpenFolderModal,
  onClearYearData,
  onDeleteCurrentSchool,
  onClearAllSystemData,
  onRestoreBackup
}) => {
  const [activeTab, setActiveTab] = useState<'timbrado' | 'escolas' | 'data' | 'backup' | 'preferences'>('timbrado');
  const [backupStatus, setBackupStatus] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [lastBackupTime, setLastBackupTime] = useState<string | null>(null);

  const cleanSchools = useMemo(() => fixMojibakeDeep(schools), [schools]);
  const cleanCurrentSchool = useMemo(
    () => (currentSchool ? fixMojibakeDeep(currentSchool) : undefined),
    [currentSchool]
  );

  // Header Timbrado Form State
  const [formConfig, setFormConfig] = useState<ReportHeaderConfig>(() => ({
    ...DEFAULT_HEADER_CONFIG,
    ...headerConfig,
    signatures: headerConfig?.signatures?.length ? headerConfig.signatures : DEFAULT_HEADER_CONFIG.signatures
  }));
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [timbradoFeedback, setTimbradoFeedback] = useState<string | null>(null);

  // Preference switches
  const [showCPFInReports, setShowCPFInReports] = useState(() => loadReportDisplayPrefs().showCPFInReports);
  const [showInepInReports, setShowInepInReports] = useState(() => loadReportDisplayPrefs().showInepInReports);

  // School Form State (New / Edit)
  const [isAddingSchool, setIsAddingSchool] = useState(false);
  const [editingSchoolId, setEditingSchoolId] = useState<string | null>(null);
  const [schoolName, setSchoolName] = useState('');
  const [schoolInep, setSchoolInep] = useState('');
  const [schoolFormError, setSchoolFormError] = useState<string | null>(null);

  // School Direct File Import & Delete Confirmation State
  const [importYear, setImportYear] = useState(selectedYear || '2026');
  const [schoolSelectedYears, setSchoolSelectedYears] = useState<Record<string, string>>({});
  const [importingStatus, setImportingStatus] = useState<string | null>(null);
  const [importingError, setImportingError] = useState<string | null>(null);
  const [schoolToDelete, setSchoolToDelete] = useState<{ id: string; name: string } | null>(null);
  const [actionToConfirm, setActionToConfirm] = useState<{
    title: string;
    subtitle: string;
    message: React.ReactNode;
    confirmText: string;
    confirmAction: () => void | Promise<void>;
    color: 'red' | 'amber' | 'blue';
    icon: React.ReactNode;
  } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setFormConfig({
        ...DEFAULT_HEADER_CONFIG,
        ...headerConfig,
        signatures: headerConfig?.signatures?.length ? headerConfig.signatures : DEFAULT_HEADER_CONFIG.signatures
      });
      setImportYear(selectedYear || '2026');
      const prefs = loadReportDisplayPrefs();
      setShowCPFInReports(prefs.showCPFInReports);
      setShowInepInReports(prefs.showInepInReports);
      setTimbradoFeedback(null);
      setSchoolFormError(null);
      setImportingError(null);
      setImportingStatus(null);
      setBackupError(null);
      setBackupStatus(null);
      setActionToConfirm(null);
      getLastBackupTimestamp().then(ts => setLastBackupTime(ts));
    }
  }, [isOpen, headerConfig, selectedYear]);

  if (!isOpen) return null;

  // Handlers for Timbrado
  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>, side: 'left' | 'right') => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > 3 * 1024 * 1024) {
      setTimbradoFeedback('A imagem selecionada é muito grande. Escolha uma imagem de até 3MB.');
      return;
    }

    setTimbradoFeedback(null);
    const reader = new FileReader();
    reader.onload = (evt) => {
      const base64 = evt.target?.result as string;
      setFormConfig(prev => ({
        ...prev,
        [side === 'left' ? 'leftLogoUrl' : 'rightLogoUrl']: base64
      }));
    };
    reader.readAsDataURL(file);
  };

  const removeLogo = (side: 'left' | 'right') => {
    setFormConfig(prev => ({
      ...prev,
      [side === 'left' ? 'leftLogoUrl' : 'rightLogoUrl']: ''
    }));
  };

  const handleAddSignature = () => {
    if (formConfig.signatures.length >= 4) {
      setTimbradoFeedback('Limite máximo de 4 assinaturas por relatório.');
      return;
    }
    setTimbradoFeedback(null);
    const newSig: SignatureConfig = {
      id: `sig_${Date.now()}`,
      name: '',
      role: 'RESPONSÁVEL TÉCNICO',
      document: ''
    };
    setFormConfig(prev => ({
      ...prev,
      signatures: [...prev.signatures, newSig]
    }));
  };

  const handleRemoveSignature = (id: string) => {
    setFormConfig(prev => ({
      ...prev,
      signatures: prev.signatures.filter(s => s.id !== id)
    }));
  };

  const handleUpdateSignature = (id: string, field: keyof SignatureConfig, val: string) => {
    setFormConfig(prev => ({
      ...prev,
      signatures: prev.signatures.map(s => s.id === id ? { ...s, [field]: val } : s)
    }));
  };

  const handleResetTimbradoDefault = () => {
    setActionToConfirm({
      title: 'Restaurar Timbrado Padrão',
      subtitle: 'Redefinir textos, logotipos e assinaturas',
      message: <>Deseja restaurar as configurações padrão de cabeçalho, rodapé e assinaturas?</>,
      confirmText: 'Sim, Restaurar Padrão',
      confirmAction: () => {
        setFormConfig({ ...DEFAULT_HEADER_CONFIG });
        setTimbradoFeedback(null);
        setActionToConfirm(null);
      },
      color: 'amber',
      icon: <RotateCcw className="w-6 h-6 text-amber-600" />
    });
  };

  const handleSaveTimbrado = (e: React.FormEvent) => {
    e.preventDefault();
    setTimbradoFeedback(null);
    onSaveHeaderConfig(formConfig);
    setSavedSuccess(true);
    setTimeout(() => {
      setSavedSuccess(false);
    }, 1500);
  };

  // Handlers for School Management
  const handleStartAddSchool = () => {
    setSchoolName('');
    setSchoolInep('');
    setSchoolFormError(null);
    setEditingSchoolId(null);
    setIsAddingSchool(true);
  };

  const handleStartEditSchool = (sc: SchoolInfo) => {
    setSchoolName(fixMojibake(sc.nome));
    setSchoolInep(sc.codigoInep || '');
    setSchoolFormError(null);
    setEditingSchoolId(sc.id);
    setIsAddingSchool(false);
  };

  const handleSaveSchoolForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!schoolName.trim()) {
      setSchoolFormError('Informe o nome da escola.');
      return;
    }
    setSchoolFormError(null);

    if (editingSchoolId) {
      const existing = cleanSchools.find(s => s.id === editingSchoolId);
      if (existing) {
        onUpdateSchool({
          ...existing,
          nome: schoolName.trim(),
          codigoInep: schoolInep.trim()
        });
      }
      setEditingSchoolId(null);
    } else {
      const newSchool: SchoolInfo = {
        id: `school_${Date.now()}`,
        nome: schoolName.trim(),
        codigoInep: schoolInep.trim(),
        municipio: 'PORTO DE PEDRAS',
        uf: 'AL',
        situacaoFuncionamento: 'Em atividade',
        situacaoFechamento: 'Aberta',
        datasets: {}
      };
      onSaveSchool(newSchool);
      setIsAddingSchool(false);
    }

    setSchoolName('');
    setSchoolInep('');
  };

  const handleDirectSchoolImport = async (
    e: React.ChangeEvent<HTMLInputElement>,
    schoolId: string,
    explicitYear?: string
  ) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const filesArray = Array.from(files) as File[];
    e.target.value = '';

    const targetYear = (explicitYear || schoolSelectedYears[schoolId] || importYear || selectedYear || '2026').trim() || '2026';
    setImportingError(null);
    setImportingStatus(`Lendo e processando arquivos do Educacenso (${targetYear})...`);

    try {
      const targetSch = cleanSchools.find(s => s.id === schoolId);
      const existingRawFiles = targetSch?.datasets[targetYear]?.rawFiles || [];

      // Create a map of files by file name to merge existing and new files
      const fileMap = new Map<string, { fileName: string; type: FileReportType; matrix: string[][]; rowCount: number }>();
      existingRawFiles.forEach(rf => {
        fileMap.set(rf.fileName.toLowerCase(), {
          fileName: rf.fileName,
          type: rf.type as FileReportType,
          matrix: rf.matrix,
          rowCount: rf.rowCount
        });
      });

      for (let i = 0; i < filesArray.length; i++) {
        const file = filesArray[i];
        const matrix = await parseFileToMatrix(file);
        const type = detectReportType(matrix, file.name);
        fileMap.set(file.name.toLowerCase(), {
          fileName: file.name,
          type,
          matrix,
          rowCount: Math.max(0, matrix.length - 1)
        });
      }

      const allFilesList = Array.from(fileMap.values());
      const newDataset = processRawData(allFilesList.map(f => ({ type: f.type, matrix: f.matrix })));
      newDataset.year = targetYear;
      newDataset.rawFiles = allFilesList;
      newDataset.rawFilesCount = allFilesList.length;
      newDataset.lastUpdated = new Date().toISOString();

      onDatasetImportedForSchool(schoolId, targetYear, newDataset);
      setImportingStatus(`Importação (${targetYear}) concluída com sucesso!`);
      setTimeout(() => {
        setImportingStatus(null);
      }, 2500);
    } catch (err: any) {
      setImportingError(`Erro ao importar arquivo: ${err?.message || err}`);
      setImportingStatus(null);
    }
  };

  const defaultLine5 = cleanCurrentSchool
    ? `${cleanCurrentSchool.nome}${cleanCurrentSchool.codigoInep ? ` (INEP: ${cleanCurrentSchool.codigoInep})` : ''}`
    : 'ESCOLA MUNICIPAL';

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        
        {/* Header */}
        <div className="bg-slate-900 text-white p-5 flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 bg-blue-600/30 text-blue-400 rounded-xl border border-blue-500/30">
              <Settings className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white">Configurações Gerais do Sistema</h2>
              <p className="text-xs text-slate-400">Timbrado de relatórios, cadastro de escolas, importação e banco de dados</p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Navigation Tabs */}
        <div className="bg-slate-100 border-b border-slate-200 px-5 pt-3 flex items-center space-x-2 overflow-x-auto shrink-0">
          <button
            onClick={() => setActiveTab('timbrado')}
            className={`flex items-center space-x-2 px-4 py-2.5 rounded-t-xl text-xs font-bold transition-all border-t border-x cursor-pointer ${
              activeTab === 'timbrado'
                ? 'bg-white text-blue-900 border-slate-300 shadow-xs'
                : 'bg-transparent text-slate-600 border-transparent hover:text-slate-900 hover:bg-slate-200/60'
            }`}
          >
            <FileText className="w-4 h-4 text-blue-600" />
            <span>Cabeçalho & Timbrado</span>
          </button>

          <button
            onClick={() => setActiveTab('escolas')}
            className={`flex items-center space-x-2 px-4 py-2.5 rounded-t-xl text-xs font-bold transition-all border-t border-x cursor-pointer ${
              activeTab === 'escolas'
                ? 'bg-white text-blue-900 border-slate-300 shadow-xs'
                : 'bg-transparent text-slate-600 border-transparent hover:text-slate-900 hover:bg-slate-200/60'
            }`}
          >
            <School className="w-4 h-4 text-blue-600" />
            <span>Gerenciar Escolas ({schools.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('backup')}
            className={`flex items-center space-x-2 px-4 py-2.5 rounded-t-xl text-xs font-bold transition-all border-t border-x cursor-pointer ${
              activeTab === 'backup'
                ? 'bg-white text-emerald-900 border-slate-300 shadow-xs'
                : 'bg-transparent text-slate-600 border-transparent hover:text-slate-900 hover:bg-slate-200/60'
            }`}
          >
            <HardDrive className="w-4 h-4 text-emerald-600" />
            <span>Backups & Instalador Offline</span>
          </button>

          <button
            onClick={() => setActiveTab('data')}
            className={`flex items-center space-x-2 px-4 py-2.5 rounded-t-xl text-xs font-bold transition-all border-t border-x cursor-pointer ${
              activeTab === 'data'
                ? 'bg-white text-red-900 border-slate-300 shadow-xs'
                : 'bg-transparent text-slate-600 border-transparent hover:text-slate-900 hover:bg-slate-200/60'
            }`}
          >
            <Database className="w-4 h-4 text-red-600" />
            <span>Limpeza de Dados</span>
          </button>

          <button
            onClick={() => setActiveTab('preferences')}
            className={`flex items-center space-x-2 px-4 py-2.5 rounded-t-xl text-xs font-bold transition-all border-t border-x cursor-pointer ${
              activeTab === 'preferences'
                ? 'bg-white text-slate-900 border-slate-300 shadow-xs'
                : 'bg-transparent text-slate-600 border-transparent hover:text-slate-900 hover:bg-slate-200/60'
            }`}
          >
            <Sliders className="w-4 h-4 text-slate-600" />
            <span>Preferências</span>
          </button>
        </div>

        {/* Tab Content */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 text-slate-800">
          
          {/* TAB 1: TIMBRADO & CABEÇALHO */}
          {activeTab === 'timbrado' && (
            <form onSubmit={handleSaveTimbrado} className="space-y-6">
              {timbradoFeedback && (
                <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-2xl p-3 flex items-center space-x-2 text-xs font-bold">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>{timbradoFeedback}</span>
                </div>
              )}

              {/* Live Preview Box */}
              <div className="space-y-2">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-600">Pré-Visualização do Papel Timbrado Oficial</label>
                <div className="bg-slate-50 border-2 border-dashed border-slate-300 rounded-2xl p-4 sm:p-6 flex items-start justify-between gap-4">
                  {/* Left Logo */}
                  <div className="w-16 h-16 shrink-0 border border-slate-200 rounded-xl bg-white flex items-center justify-center overflow-hidden">
                    {formConfig.leftLogoUrl ? (
                      <img src={formConfig.leftLogoUrl} alt="Logo Esquerda" className="max-w-full max-h-full object-contain" />
                    ) : (
                      <span className="text-[10px] text-slate-400 text-center font-semibold">Logo Esquerda</span>
                    )}
                  </div>

                  {/* Center Header Text */}
                  <div 
                    className="flex-1 text-center space-y-0.5 leading-tight"
                    style={{
                      fontFamily: formConfig.fontFamily === 'times' ? 'Times New Roman, serif' : formConfig.fontFamily === 'courier' ? 'Courier, monospace' : 'Arial, sans-serif',
                      fontSize: formConfig.fontSize === '10' ? '10px' : formConfig.fontSize === '12' ? '12px' : '11px'
                    }}
                  >
                    <p className="font-bold uppercase text-slate-900">{formConfig.line1 || 'ESTADO DE ALAGOAS'}</p>
                    <p className="font-bold uppercase text-slate-900">{formConfig.line2 || 'PREFEITURA MUNICIPAL DE PORTO DE PEDRAS'}</p>
                    <p className="font-bold uppercase text-slate-900">{formConfig.line3 || 'SECRETARIA MUNICIPAL DE EDUCAÇÃO'}</p>
                    <p className="font-bold uppercase text-blue-900 mt-1">{formConfig.line4 || `CENSO ESCOLAR - ${selectedYear || '2026'}`}</p>
                    <p className="font-bold uppercase text-slate-800">{formConfig.line5 || defaultLine5}</p>
                  </div>

                  {/* Right Logo */}
                  <div className="w-16 h-16 shrink-0 border border-slate-200 rounded-xl bg-white flex items-center justify-center overflow-hidden">
                    {formConfig.rightLogoUrl ? (
                      <img src={formConfig.rightLogoUrl} alt="Logo Direita" className="max-w-full max-h-full object-contain" />
                    ) : (
                      <span className="text-[10px] text-slate-400 text-center font-semibold">Logo Direita</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Logotypes Section */}
              <div className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <ImageIcon className="w-4 h-4 text-blue-600" />
                  <span>Logotipos do Cabeçalho (Esquerda e Direita)</span>
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Left Logo Control */}
                  <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 space-y-2">
                    <span className="text-xs font-bold text-slate-800">Brasão / Logo Esquerda</span>
                    <div className="flex items-center space-x-3">
                      <input
                        type="file"
                        accept="image/*"
                        id="leftLogoInput"
                        className="hidden"
                        onChange={(e) => handleImageUpload(e, 'left')}
                      />
                      <label
                        htmlFor="leftLogoInput"
                        className="px-3 py-1.5 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-xl border border-blue-200 text-xs font-bold transition cursor-pointer"
                      >
                        {formConfig.leftLogoUrl ? 'Alterar Imagem' : 'Carregar Imagem'}
                      </label>
                      {formConfig.leftLogoUrl && (
                        <button
                          type="button"
                          onClick={() => removeLogo('left')}
                          className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg transition cursor-pointer"
                          title="Remover Imagem"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Right Logo Control */}
                  <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 space-y-2">
                    <span className="text-xs font-bold text-slate-800">Selo / Logo Direita</span>
                    <div className="flex items-center space-x-3">
                      <input
                        type="file"
                        accept="image/*"
                        id="rightLogoInput"
                        className="hidden"
                        onChange={(e) => handleImageUpload(e, 'right')}
                      />
                      <label
                        htmlFor="rightLogoInput"
                        className="px-3 py-1.5 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-xl border border-blue-200 text-xs font-bold transition cursor-pointer"
                      >
                        {formConfig.rightLogoUrl ? 'Alterar Imagem' : 'Carregar Imagem'}
                      </label>
                      {formConfig.rightLogoUrl && (
                        <button
                          type="button"
                          onClick={() => removeLogo('right')}
                          className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg transition cursor-pointer"
                          title="Remover Imagem"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Typography & Font Settings */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Fonte do Cabeçalho</label>
                  <select
                    value={formConfig.fontFamily}
                    onChange={(e) => setFormConfig({ ...formConfig, fontFamily: e.target.value as any })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-medium focus:ring-2 focus:ring-blue-500 outline-none"
                  >
                    <option value="times">Times New Roman (Serifada Clássica)</option>
                    <option value="helvetica">Helvetica / Arial (Moderna Sem Serifa)</option>
                    <option value="courier">Courier (Monoespaçada)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Tamanho da Fonte</label>
                  <select
                    value={formConfig.fontSize}
                    onChange={(e) => setFormConfig({ ...formConfig, fontSize: e.target.value as any })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-medium focus:ring-2 focus:ring-blue-500 outline-none"
                  >
                    <option value="10">Fonte 10 pt (Compacta)</option>
                    <option value="11">Fonte 11 pt (Padrão Oficial)</option>
                    <option value="12">Fonte 12 pt (Destaque Ampliado)</option>
                  </select>
                </div>
              </div>

              {/* Lines Customization */}
              <div className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">Textos do Cabeçalho (Linha por Linha)</h3>
                
                <div className="space-y-2 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-600 mb-0.5">Linha 1 (Estado / Orgão Superior)</label>
                    <input
                      type="text"
                      value={formConfig.line1}
                      onChange={(e) => setFormConfig({ ...formConfig, line1: e.target.value })}
                      placeholder="Ex: ESTADO DE ALAGOAS"
                      className="w-full px-3 py-1.5 border border-slate-300 rounded-xl font-bold uppercase text-xs"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-600 mb-0.5">Linha 2 (Prefeitura / Ente)</label>
                    <input
                      type="text"
                      value={formConfig.line2}
                      onChange={(e) => setFormConfig({ ...formConfig, line2: e.target.value })}
                      placeholder="Ex: PREFEITURA MUNICIPAL DE PORTO DE PEDRAS"
                      className="w-full px-3 py-1.5 border border-slate-300 rounded-xl font-bold uppercase text-xs"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-600 mb-0.5">Linha 3 (Secretaria)</label>
                    <input
                      type="text"
                      value={formConfig.line3}
                      onChange={(e) => setFormConfig({ ...formConfig, line3: e.target.value })}
                      placeholder="Ex: SECRETARIA MUNICIPAL DE EDUCAÇÃO"
                      className="w-full px-3 py-1.5 border border-slate-300 rounded-xl font-bold uppercase text-xs"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-600 mb-0.5">Linha 4 (Título do Documento / Programa)</label>
                    <input
                      type="text"
                      value={formConfig.line4}
                      onChange={(e) => setFormConfig({ ...formConfig, line4: e.target.value })}
                      placeholder="Ex: CENSO ESCOLAR - 2026"
                      className="w-full px-3 py-1.5 border border-slate-300 rounded-xl font-bold uppercase text-xs text-blue-900"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-600 mb-0.5">Linha 5 (Nome da Escola e INEP - deixe em branco para usar a escola selecionada)</label>
                    <input
                      type="text"
                      value={formConfig.line5}
                      onChange={(e) => setFormConfig({ ...formConfig, line5: e.target.value })}
                      placeholder={`Padrão automático: ${defaultLine5}`}
                      className="w-full px-3 py-1.5 border border-slate-300 rounded-xl font-bold uppercase text-xs"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-0.5">Texto do Rodapé da Escola (aparece na parte inferior de todos os PDFs)</label>
                    <input
                      type="text"
                      value={formConfig.footerText || ''}
                      onChange={(e) => setFormConfig({ ...formConfig, footerText: e.target.value })}
                      placeholder="Ex: Escola Municipal • Endereço / CNPJ / Contato (vazio = padrão automático)"
                      className="w-full px-3 py-1.5 border border-blue-300 bg-blue-50/40 rounded-xl font-medium text-xs"
                    />
                  </div>

                  <label className="inline-flex items-center gap-2 pt-1 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formConfig.showSignaturesInPdf !== false}
                      onChange={(e) => setFormConfig({ ...formConfig, showSignaturesInPdf: e.target.checked })}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span>Incluir linhas de assinatura ao final dos PDFs de Relatórios Burocracia</span>
                  </label>
                </div>
              </div>

              {/* Signatures Section */}
              <div className="space-y-3 pt-2 border-t border-slate-200">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">Quadros de Assinatura nos Relatórios</h3>
                  <button
                    type="button"
                    onClick={handleAddSignature}
                    className="flex items-center space-x-1 px-3 py-1 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-xl text-xs font-bold border border-blue-200 transition cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Adicionar Assinatura</span>
                  </button>
                </div>

                <div className="space-y-3">
                  {formConfig.signatures.map((sig, idx) => (
                    <div key={sig.id || idx} className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-2 relative">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-extrabold text-blue-900">Assinatura #{idx + 1}</span>
                        {formConfig.signatures.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveSignature(sig.id)}
                            className="p-1 text-slate-400 hover:text-red-600 transition cursor-pointer"
                            title="Remover Assinatura"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">Cargo / Função</label>
                          <input
                            type="text"
                            value={sig.role}
                            onChange={(e) => handleUpdateSignature(sig.id, 'role', e.target.value)}
                            placeholder="Ex: DIREÇÃO ESCOLAR"
                            className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-bold uppercase"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">Nome do Responsável</label>
                          <input
                            type="text"
                            value={sig.name}
                            onChange={(e) => handleUpdateSignature(sig.id, 'name', e.target.value)}
                            placeholder="Ex: Maria das Graças Silva"
                            className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-medium"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">Documento / Matrícula</label>
                          <input
                            type="text"
                            value={sig.document || ''}
                            onChange={(e) => handleUpdateSignature(sig.id, 'document', e.target.value)}
                            placeholder="Ex: Portaria nº 045/2025"
                            className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-medium"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Save Timbrado Actions */}
              <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <button
                  type="button"
                  onClick={handleResetTimbradoDefault}
                  className="flex items-center space-x-1 px-3 py-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl text-xs font-bold transition cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Restaurar Timbrado Padrão</span>
                </button>

                <div className="flex items-center space-x-2">
                  <button
                    type="submit"
                    className="flex items-center space-x-1.5 px-5 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold transition shadow-md cursor-pointer"
                  >
                    {savedSuccess ? (
                      <>
                        <Check className="w-4 h-4 text-emerald-300" />
                        <span>Timbrado Salvo!</span>
                      </>
                    ) : (
                      <>
                        <Save className="w-4 h-4" />
                        <span>Salvar Timbrado</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

            </form>
          )}

          {/* TAB 2: GERENCIAR ESCOLAS */}
          {activeTab === 'escolas' && (
            <div className="space-y-6">
              
              {/* Folder Importer Callout */}
              {onOpenFolderModal && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-teal-50 border border-teal-200 rounded-2xl p-4 text-teal-950">
                  <div className="flex items-start space-x-3">
                    <div className="p-2 bg-teal-600/20 text-teal-800 rounded-xl mt-0.5 shrink-0">
                      <Building2 className="w-5 h-5 text-teal-700" />
                    </div>
                    <div>
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-teal-900">
                        Importação Inteligente por Pastas de Escolas (Educacenso)
                      </h4>
                      <p className="text-xs text-teal-800 mt-0.5 leading-relaxed">
                        Selecione a pasta com as subpastas das escolas para cadastrar e importar todos os relatórios (Alunos, Profissionais, Turmas e Jornada) de uma só vez.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenFolderModal();
                    }}
                    className="flex items-center space-x-1.5 px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-extrabold transition shadow-xs shrink-0 cursor-pointer"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Importar Pastas de Escolas</span>
                  </button>
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-blue-50/70 border border-blue-200 rounded-2xl p-4 text-blue-950">
                <div>
                  <h3 className="text-sm font-bold text-blue-900">Gerenciamento Completo das Escolas da Rede</h3>
                  <p className="text-xs text-blue-800/80 mt-0.5">
                    Cadastre novas unidades escolares, edite nomes e INEP, apague registros e importe arquivos do Censo diretamente para cada escola.
                  </p>
                </div>
                {!isAddingSchool && (
                  <button
                    type="button"
                    onClick={handleStartAddSchool}
                    className="flex items-center space-x-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition shadow-xs shrink-0 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>+ Cadastrar Nova Escola</span>
                  </button>
                )}
              </div>

              {/* Add / Edit School Form */}
              {(isAddingSchool || editingSchoolId) && (
                <form onSubmit={handleSaveSchoolForm} className="bg-slate-50 border-2 border-blue-200 rounded-2xl p-4 sm:p-5 space-y-4 animate-in fade-in zoom-in-95">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-blue-900 flex items-center gap-1.5">
                      <School className="w-4 h-4 text-blue-600" />
                      <span>{editingSchoolId ? 'Editar Dados da Escola' : 'Cadastrar Nova Escola'}</span>
                    </h4>
                    <button
                      type="button"
                      onClick={() => { setIsAddingSchool(false); setEditingSchoolId(null); setSchoolFormError(null); }}
                      className="text-slate-400 hover:text-slate-700 text-xs font-bold transition cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>

                  {schoolFormError && (
                    <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-2.5 flex items-center gap-2 text-xs font-bold">
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>{schoolFormError}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Nome da Escola *</label>
                      <input
                        type="text"
                        required
                        value={schoolName}
                        onChange={(e) => setSchoolName(e.target.value)}
                        placeholder="Ex: Escola Municipal Amaro da Silva"
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-medium focus:ring-2 focus:ring-blue-500 outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Código INEP (Opcional)</label>
                      <input
                        type="text"
                        value={schoolInep}
                        onChange={(e) => setSchoolInep(e.target.value)}
                        placeholder="Ex: 27012345"
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-medium focus:ring-2 focus:ring-blue-500 outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end space-x-2 pt-2">
                    <button
                      type="button"
                      onClick={() => { setIsAddingSchool(false); setEditingSchoolId(null); setSchoolFormError(null); }}
                      className="px-4 py-2 text-slate-600 hover:bg-slate-200 rounded-xl text-xs font-bold transition cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
                    >
                      {editingSchoolId ? 'Salvar Alterações' : 'Cadastrar Escola'}
                    </button>
                  </div>
                </form>
              )}

              {/* Status / Error Message for Direct Import */}
              {importingError && (
                <div className="bg-rose-50 border border-rose-200 text-rose-900 rounded-2xl p-3 flex items-center space-x-2 text-xs font-bold animate-in fade-in">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{importingError}</span>
                </div>
              )}
              {importingStatus && (
                <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-2xl p-3 flex items-center space-x-2 text-xs font-bold animate-in fade-in">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{importingStatus}</span>
                </div>
              )}

              {/* Schools List */}
              <div className="space-y-3">
                {cleanSchools.length === 0 ? (
                  <div className="text-center py-8 bg-slate-50 border border-dashed border-slate-300 rounded-2xl">
                    <School className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-xs text-slate-500 font-medium">Nenhuma escola cadastrada na rede.</p>
                  </div>
                ) : (
                  cleanSchools.map(sc => {
                    const years = Object.keys(sc.datasets).sort().reverse();
                    const activeSchoolYear = schoolSelectedYears[sc.id] || importYear || '2026';

                    return (
                      <div key={sc.id} className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs hover:border-blue-200 transition space-y-3">
                        
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-start space-x-3">
                            <div className="p-2.5 bg-blue-50 text-blue-700 rounded-xl border border-blue-100 shrink-0 mt-0.5">
                              <School className="w-5 h-5" />
                            </div>
                            <div>
                              <h4 className="text-sm font-bold text-slate-900">{sc.nome}</h4>
                              <p className="text-xs text-slate-500 font-medium">
                                INEP: <span className="font-semibold text-slate-700">{sc.codigoInep || 'Não informado'}</span>
                              </p>
                              
                              {/* Datasets Badges & Year Selection */}
                              <div className="flex flex-wrap items-center gap-1.5 mt-2">
                                {years.length === 0 ? (
                                  <span className="text-[11px] text-slate-400 bg-slate-100 px-2 py-0.5 rounded-md font-medium">
                                    Nenhum relatório importado
                                  </span>
                                ) : (
                                  years.map(yr => {
                                    const stCount = sc.datasets[yr]?.students?.length || 0;
                                    const isSelectedYr = yr === activeSchoolYear;
                                    return (
                                      <button
                                        key={yr}
                                        type="button"
                                        onClick={() => {
                                          setSchoolSelectedYears(prev => ({ ...prev, [sc.id]: yr }));
                                          setImportYear(yr);
                                        }}
                                        className={`text-[11px] font-bold px-2 py-0.5 rounded-md border transition cursor-pointer ${
                                          isSelectedYr
                                            ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                                            : 'bg-blue-50 text-blue-800 border-blue-200 hover:bg-blue-100'
                                        }`}
                                        title={`Clique para selecionar o ano ${yr} para esta escola`}
                                      >
                                        Ano {yr}: {stCount} alunos
                                      </button>
                                    );
                                  })
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Action Buttons & Year Picker */}
                          <div className="flex flex-col sm:items-end gap-2 shrink-0">
                            
                            {/* Target Year Selector for this school */}
                            <div className="flex items-center space-x-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1 text-xs">
                              <span className="font-bold text-slate-600 text-[11px]">Ano de Destino:</span>
                              <input
                                type="text"
                                value={activeSchoolYear}
                                onChange={(e) => {
                                  const yr = e.target.value;
                                  setSchoolSelectedYears(prev => ({ ...prev, [sc.id]: yr }));
                                  setImportYear(yr);
                                }}
                                placeholder="2026"
                                className="w-16 bg-white border border-slate-300 rounded-md font-extrabold text-center text-xs py-0.5 text-blue-900 focus:outline-none focus:border-blue-500"
                                title="Digite outro ano (ex: 2024, 2025) para cadastrar novos dados nesta escola"
                              />
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              {/* Complete Import Modal Button */}
                              {onOpenImportModalForSchool && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onClose();
                                    onOpenImportModalForSchool(sc.id, activeSchoolYear);
                                  }}
                                  className="flex items-center space-x-1 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
                                  title={`Abrir importador completo para o ano ${activeSchoolYear}`}
                                >
                                  <Upload className="w-3.5 h-3.5" />
                                  <span>Importar ({activeSchoolYear})</span>
                                </button>
                              )}

                              {/* Direct Quick Import Input */}
                              <div className="relative">
                                <input
                                  type="file"
                                  accept=".txt,.csv,.tsv,.xlsx"
                                  multiple
                                  id={`import_file_${sc.id}`}
                                  className="hidden"
                                  onChange={(e) => handleDirectSchoolImport(e, sc.id, activeSchoolYear)}
                                />
                                <label
                                  htmlFor={`import_file_${sc.id}`}
                                  onClick={() => {
                                    setImportYear(activeSchoolYear);
                                  }}
                                  className="flex items-center space-x-1 px-2.5 py-1.5 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-xl text-xs font-semibold border border-slate-200 transition cursor-pointer"
                                  title={`Selecionar arquivos TXT/CSV rapidamente para o ano ${activeSchoolYear}`}
                                >
                                  <FileSpreadsheet className="w-3.5 h-3.5 text-slate-500" />
                                  <span>Seleção Rápida</span>
                                </label>
                              </div>

                              {/* Edit Button */}
                              <button
                                type="button"
                                onClick={() => handleStartEditSchool(sc)}
                                className="flex items-center space-x-1 px-3 py-1.5 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-xl text-xs font-bold border border-slate-200 transition cursor-pointer"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                                <span>Editar</span>
                              </button>

                              {/* Delete Button */}
                              <button
                                type="button"
                                onClick={() => setSchoolToDelete({ id: sc.id, name: sc.nome })}
                                className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition cursor-pointer"
                                title="Excluir Escola"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>

                          </div>
                        </div>

                      </div>
                    );
                  })
                )}
              </div>

            </div>
          )}

          {/* TAB: BACKUPS & INSTALADOR OFFLINE */}
          {activeTab === 'backup' && (
            <div className="space-y-6">
              
              {/* Privacy & Safety Callout */}
              <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-start space-x-3 text-emerald-950">
                <ShieldCheck className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
                <div className="text-xs space-y-1">
                  <p className="font-extrabold text-sm text-emerald-900">Operação 100% Local, Privada e Offline</p>
                  <p className="text-emerald-800 leading-relaxed">
                    Este sistema é totalmente independente da internet. Todos os relatórios do Educacenso, matrículas, CPFs e dados de escolas são processados exclusivamente na memória e no armazenamento local do seu computador. Nenhuma informação é transmitida para servidores externos.
                  </p>
                </div>
              </div>

              {/* Status / Error Message */}
              {backupError && (
                <div className="bg-rose-50 border border-rose-200 text-rose-900 rounded-2xl p-3 flex items-center space-x-2 text-xs font-bold animate-in fade-in">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{backupError}</span>
                </div>
              )}
              {backupStatus && (
                <div className="bg-blue-50 border border-blue-200 text-blue-900 rounded-2xl p-3 flex items-center space-x-2 text-xs font-bold animate-in fade-in">
                  <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>{backupStatus}</span>
                </div>
              )}

              {/* Grid 2 Columns: Backup & Restore */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                
                {/* Export Backup Card */}
                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs hover:border-emerald-200 transition space-y-3 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center space-x-2 text-emerald-700 font-extrabold text-sm">
                      <Download className="w-5 h-5 text-emerald-600" />
                      <h4>Exportar Backup Completo (.JSON)</h4>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Gera uma cópia de segurança em arquivo <strong className="text-slate-800">.JSON</strong> contendo todas as escolas cadastradas, relatórios importados de todos os anos, timbrado oficial e preferências.
                    </p>
                    {lastBackupTime && (
                      <p className="text-[11px] text-slate-400 font-medium pt-1">
                        Última alteração no banco local: {new Date(lastBackupTime).toLocaleString('pt-BR')}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={async () => {
                      setBackupError(null);
                      await exportFullBackupJSON();
                      setBackupStatus('Arquivo de backup (.JSON) baixado com sucesso!');
                      getLastBackupTimestamp().then(ts => setLastBackupTime(ts));
                      setTimeout(() => setBackupStatus(null), 3000);
                    }}
                    className="w-full flex items-center justify-center space-x-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold transition shadow-xs cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Baixar Backup Completo Agora</span>
                  </button>
                </div>

                {/* Import Backup Card */}
                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs hover:border-blue-200 transition space-y-3 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center space-x-2 text-blue-700 font-extrabold text-sm">
                      <UploadCloud className="w-5 h-5 text-blue-600" />
                      <h4>Restaurar Backup do Sistema</h4>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Carregue um arquivo <strong className="text-slate-800">.JSON</strong> de backup gerado anteriormente para restaurar instantaneamente todo o banco de dados em qualquer computador.
                    </p>
                  </div>

                  <div className="relative">
                    <input
                      type="file"
                      accept=".json"
                      id="restore_backup_input"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        setBackupError(null);
                        setActionToConfirm({
                          title: 'Restaurar Backup do Sistema',
                          subtitle: `Arquivo: ${file.name}`,
                          message: <>Restaurar este backup irá substituir o banco de dados atual no seu navegador pelas escolas e configurações contidas em <strong className="font-bold text-slate-900">"{file.name}"</strong>. Deseja continuar?</>,
                          confirmText: 'Sim, Restaurar Backup',
                          confirmAction: async () => {
                            setActionToConfirm(null);
                            try {
                              setBackupStatus('Restaurando banco de dados...');
                              const restored = await importFullBackupJSON(file);
                              if (onRestoreBackup) {
                                onRestoreBackup(restored.schools, restored.headerConfig);
                              }
                              setBackupStatus('Backup restaurado com sucesso! Dados atualizados.');
                              getLastBackupTimestamp().then(ts => setLastBackupTime(ts));
                              setTimeout(() => setBackupStatus(null), 3000);
                            } catch (err: any) {
                              setBackupError(`Erro ao restaurar backup: ${err?.message || err}`);
                              setBackupStatus(null);
                            }
                          },
                          color: 'blue',
                          icon: <UploadCloud className="w-6 h-6 text-blue-600" />
                        });
                      }}
                    />
                    <label
                      htmlFor="restore_backup_input"
                      className="w-full flex items-center justify-center space-x-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-extrabold transition shadow-xs cursor-pointer"
                    >
                      <UploadCloud className="w-4 h-4" />
                      <span>Selecionar Arquivo .JSON de Backup</span>
                    </label>
                  </div>
                </div>

              </div>

              {/* Desktop Installer / Standalone PWA Section */}
              <div className="bg-slate-900 text-white rounded-2xl p-5 space-y-4 shadow-md">
                <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
                  <div className="flex items-center space-x-3">
                    <div className="p-2.5 bg-blue-600/30 text-blue-400 rounded-xl border border-blue-500/30">
                      <Monitor className="w-6 h-6" />
                    </div>
                    <div>
                      <h4 className="text-sm font-extrabold text-white">Instalação na Área de Trabalho (Modo App Desktop)</h4>
                      <p className="text-xs text-slate-400">Execute o sistema como um programa nativo sem precisar de navegador ou internet</p>
                    </div>
                  </div>
                  <span className="bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-[11px] font-bold px-2.5 py-1 rounded-lg shrink-0">
                    PWA Ready / Offline
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="bg-slate-800/80 p-3 rounded-xl border border-slate-700/60 space-y-1">
                    <span className="text-blue-400 font-extrabold">1. Atalho Nativos:</span>
                    <p className="text-slate-300 text-[11px]">No seu navegador (Chrome/Edge), clique nos três pontos ⋮ no canto superior e selecione <strong className="text-white">"Instalar aplicativo..."</strong>.</p>
                  </div>

                  <div className="bg-slate-800/80 p-3 rounded-xl border border-slate-700/60 space-y-1">
                    <span className="text-blue-400 font-extrabold">2. Ícone na Área de Trabalho:</span>
                    <p className="text-slate-300 text-[11px]">O programa ganhará um ícone próprio no menu Iniciar e na Área de Trabalho para abertura em 1 clique.</p>
                  </div>

                  <div className="bg-slate-800/80 p-3 rounded-xl border border-slate-700/60 space-y-1">
                    <span className="text-blue-400 font-extrabold">3. Acesso Direto às Pastas:</span>
                    <p className="text-slate-300 text-[11px]">Salve e carregue planilhas diretamente da pasta Documentos do seu computador de forma totalmente independente.</p>
                  </div>
                </div>
              </div>

            </div>
          )}

          {/* TAB 3: GERENCIAMENTO DE DADOS & LIMPEZA */}
          {activeTab === 'data' && (
            <div className="space-y-6">
              
              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-start space-x-3 text-amber-900">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div className="text-xs space-y-1">
                  <p className="font-bold">Atenção ao gerenciar dados do sistema!</p>
                  <p className="text-amber-800 leading-relaxed">
                    Você pode limpar apenas os relatórios importados do ano atual, remover uma escola específica ou resetar todo o banco de dados.
                  </p>
                </div>
              </div>

              <div className="space-y-4">
                
                {/* Option 1: Clear current year dataset */}
                {currentSchool && currentSchool.id !== 'ALL_SCHOOLS' && (
                  <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs hover:border-slate-300 transition flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center space-x-2">
                        <Trash2 className="w-4 h-4 text-amber-600" />
                        <h4 className="text-sm font-bold text-slate-900">Limpar Importação do Ano {selectedYear}</h4>
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        Remove todos os alunos, docentes e turmas importados para o ano <strong className="text-slate-800">{selectedYear}</strong> na escola <strong className="text-slate-800">{currentSchool.nome}</strong>. A escola continuará cadastrada.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setActionToConfirm({
                          title: `Limpar Dados do Ano ${selectedYear}`,
                          subtitle: 'Esta ação removerá apenas os alunos e turmas deste ano.',
                          message: <>Você está prestes a apagar todos os dados do ano <strong className="font-bold text-slate-900">{selectedYear}</strong> vinculados à escola <strong className="font-bold text-slate-900">"{currentSchool.nome}"</strong>.</>,
                          confirmText: `Limpar Ano ${selectedYear}`,
                          confirmAction: () => {
                            onClearYearData();
                            setActionToConfirm(null);
                          },
                          color: 'amber',
                          icon: <Trash2 className="w-6 h-6 text-amber-600" />
                        });
                      }}
                      className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition shadow-xs whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Limpar Ano {selectedYear}
                    </button>
                  </div>
                )}

                {/* Option 2: Delete current school */}
                {currentSchool && currentSchool.id !== 'ALL_SCHOOLS' && (
                  <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs hover:border-slate-300 transition flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center space-x-2">
                        <School className="w-4 h-4 text-red-600" />
                        <h4 className="text-sm font-bold text-slate-900">Excluir Escola "{currentSchool.nome}"</h4>
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        Exclui permanentemente o cadastro da escola <strong className="text-slate-800">{currentSchool.nome}</strong> e todos os seus históricos e datasets importados.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setActionToConfirm({
                          title: `Excluir Escola "${currentSchool.nome}"`,
                          subtitle: 'Esta ação não poderá ser desfeita.',
                          message: <>Você vai excluir permanentemente a escola <strong className="font-bold text-slate-900">"{currentSchool.nome}"</strong> e TODOS os seus históricos e datasets importados para todos os anos.</>,
                          confirmText: 'Sim, Excluir Escola',
                          confirmAction: () => {
                            onDeleteCurrentSchool();
                            setActionToConfirm(null);
                          },
                          color: 'red',
                          icon: <School className="w-6 h-6 text-red-600" />
                        });
                      }}
                      className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold transition shadow-xs whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Excluir Escola
                    </button>
                  </div>
                )}

                {/* Option 3: Wipe entire system database */}
                <div className="bg-red-50/60 border border-red-200 rounded-2xl p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center space-x-2">
                      <RotateCcw className="w-4 h-4 text-red-700" />
                      <h4 className="text-sm font-extrabold text-red-950">Zerar Todo o Banco de Dados (Limpeza Total)</h4>
                    </div>
                    <p className="text-xs text-red-800/80 mt-1">
                      Remove todas as escolas, relatórios, cadastros e dados armazenados no navegador, retornando o sistema para o estado inicial limpo.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActionToConfirm({
                        title: 'Zerar Todo o Banco de Dados',
                        subtitle: 'ATENÇÃO EXTREMA',
                        message: <>Você está prestes a apagar <strong>TODOS os dados e escolas</strong> do sistema local. Esta ação não poderá ser desfeita e retornará o sistema para o estado inicial limpo.</>,
                        confirmText: 'Zerar Banco de Dados',
                        confirmAction: () => {
                          onClearAllSystemData();
                          setActionToConfirm(null);
                        },
                        color: 'red',
                        icon: <RotateCcw className="w-6 h-6 text-red-700" />
                      });
                    }}
                    className="px-4 py-2 bg-red-700 hover:bg-red-800 text-white rounded-xl text-xs font-extrabold transition shadow-sm whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Zerar Banco de Dados
                  </button>
                </div>

              </div>

            </div>
          )}

          {/* TAB 4: PREFERÊNCIAS & EXIBIÇÃO */}
          {activeTab === 'preferences' && (
            <div className="space-y-6 text-slate-800">
              
              <div className="space-y-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">Formatação e Exibição de Documentos</h3>

                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-4">
                  
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-bold text-slate-900">Exibir CPF Completo nos Relatórios</p>
                      <p className="text-[11px] text-slate-500">Muda a forma como o CPF do aluno e docente aparece nas impressões em PDF e planilhas</p>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input 
                        type="checkbox" 
                        checked={showCPFInReports} 
                        onChange={(e) => {
                          const next = e.target.checked;
                          setShowCPFInReports(next);
                          saveReportDisplayPrefs({ showCPFInReports: next, showInepInReports });
                        }}
                        className="sr-only peer" 
                      />
                      <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600"></div>
                    </label>
                  </div>

                  <div className="border-t border-slate-200 pt-3 flex items-center justify-between">
                    <div>
                      <p className="text-xs font-bold text-slate-900">Exibir Código ID INEP nos Relatórios</p>
                      <p className="text-[11px] text-slate-500">Inclui a identificação única do Censo Escolar para alunos e turmas</p>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input 
                        type="checkbox" 
                        checked={showInepInReports} 
                        onChange={(e) => {
                          const next = e.target.checked;
                          setShowInepInReports(next);
                          saveReportDisplayPrefs({ showCPFInReports, showInepInReports: next });
                        }}
                        className="sr-only peer" 
                      />
                      <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600"></div>
                    </label>
                  </div>

                </div>
              </div>

              <div className="space-y-2 pt-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">Informaçoes do Sistema</h3>
                <div className="bg-blue-50/50 border border-blue-100 rounded-2xl p-4 text-xs text-blue-900 space-y-1">
                  <p className="font-bold">Analisador de Relatórios Escolares & Censo v2.0</p>
                  <p className="text-[11px] text-blue-700">Módulo local seguro com exportação PDF Oficial, Excel (.xlsx), CSV e motor de auditoria automatizado.</p>
                </div>
              </div>

            </div>
          )}

        </div>

        {/* Footer */}
        <div className="bg-slate-100 border-t border-slate-200 p-4 flex items-center justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
          >
            Fechar Configurações
          </button>
        </div>

      </div>

      {/* Confirmation Modal for School Deletion */}
      {schoolToDelete && (
        <div className="fixed inset-0 z-[100] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 space-y-4">
            <div className="flex items-center space-x-3 text-red-600">
              <div className="p-3 bg-red-100 rounded-xl">
                <Trash2 className="w-6 h-6 text-red-600" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Excluir Escola Permanentemente?</h3>
                <p className="text-xs text-slate-500 font-medium">Esta ação não poderá ser desfeita</p>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed bg-slate-50 border border-slate-200 p-3 rounded-xl">
              Você está prestes a excluir a escola <strong className="text-slate-900 font-bold">"{schoolToDelete.name}"</strong>. Todos os relatórios, matrículas e históricos de todos os anos letivos vinculados a esta escola serão apagados permanentemente.
            </p>

            <div className="flex items-center justify-end space-x-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setSchoolToDelete(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteSchool(schoolToDelete.id);
                  setSchoolToDelete(null);
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-700 text-white transition shadow-xs cursor-pointer"
              >
                Sim, Excluir Escola
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Generic Confirmation Modal for Data Cleaning */}
      {actionToConfirm && (
        <div className="fixed inset-0 z-[100] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 space-y-4">
            <div className={`flex items-center space-x-3 ${
              actionToConfirm.color === 'red' ? 'text-red-600' :
              actionToConfirm.color === 'amber' ? 'text-amber-600' :
              'text-blue-600'
            }`}>
              <div className={`p-3 rounded-xl ${
                actionToConfirm.color === 'red' ? 'bg-red-100' :
                actionToConfirm.color === 'amber' ? 'bg-amber-100' :
                'bg-blue-100'
              }`}>
                {actionToConfirm.icon}
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">{actionToConfirm.title}</h3>
                <p className="text-xs text-slate-500 font-medium">{actionToConfirm.subtitle}</p>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed bg-slate-50 border border-slate-200 p-3 rounded-xl">
              {actionToConfirm.message}
            </p>

            <div className="flex items-center justify-end space-x-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setActionToConfirm(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={actionToConfirm.confirmAction}
                className={`px-4 py-2 rounded-xl text-xs font-bold text-white transition shadow-xs cursor-pointer ${
                  actionToConfirm.color === 'red' ? 'bg-red-600 hover:bg-red-700' :
                  actionToConfirm.color === 'amber' ? 'bg-amber-600 hover:bg-amber-700' :
                  'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                {actionToConfirm.confirmText}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
