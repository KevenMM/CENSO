import React, { useState, useEffect, useRef, useMemo, Suspense, lazy } from 'react';
import { SchoolInfo, SchoolDataset, StudentRecord, ReportHeaderConfig, ActiveTab } from './types';
import { loadSchoolsFromStorage, saveSchoolsToStorage, resetToDefaultData, resetToCenso32Schools, clearAllData, loadHeaderConfigFromStorage, saveHeaderConfigToStorage } from './utils/storage';
import { getActiveSchoolIds, getSchoolStatusCategory, getSchoolDisplayName } from './utils/schoolUtils';
import { runDatasetAudit } from './utils/auditChecker';
import { Navbar } from './components/Navbar';
import { Sidebar } from './components/Sidebar';
import { CommandPalette } from './components/CommandPalette';
import { ToastContainer, ToastItem } from './components/ToastContainer';
import { SchoolManagerModal } from './components/SchoolManagerModal';
import { FileImportModal } from './components/FileImportModal';
import { DEFAULT_HEADER_CONFIG } from './components/ReportHeaderConfigModal';
import type { AuditDatasetChangeMeta } from './components/tabs/AuditTab';

const CensoSchoolsManagerModal = lazy(() => import('./components/CensoSchoolsManagerModal').then(m => ({ default: m.CensoSchoolsManagerModal })));
const MasterReportImportModal = lazy(() => import('./components/MasterReportImportModal').then(m => ({ default: m.MasterReportImportModal })));
const FolderImportModal = lazy(() => import('./components/FolderImportModal').then(m => ({ default: m.FolderImportModal })));
const StudentDetailModal = lazy(() => import('./components/StudentDetailModal').then(m => ({ default: m.StudentDetailModal })));
const PrintReportModal = lazy(() => import('./components/PrintReportModal').then(m => ({ default: m.PrintReportModal })));
const CensoAuditReportsModal = lazy(() => import('./components/CensoAuditReportsModal').then(m => ({ default: m.CensoAuditReportsModal })));
const SettingsModal = lazy(() => import('./components/SettingsModal').then(m => ({ default: m.SettingsModal })));

const OverviewTab = lazy(() => import('./components/tabs/OverviewTab').then(m => ({ default: m.OverviewTab })));
const StudentsTab = lazy(() => import('./components/tabs/StudentsTab').then(m => ({ default: m.StudentsTab })));
const TeachersTab = lazy(() => import('./components/tabs/TeachersTab').then(m => ({ default: m.TeachersTab })));
const ClassesTab = lazy(() => import('./components/tabs/ClassesTab').then(m => ({ default: m.ClassesTab })));
const IntegralTab = lazy(() => import('./components/tabs/IntegralTab').then(m => ({ default: m.IntegralTab })));
const AtividadeComplementarTab = lazy(() => import('./components/tabs/AtividadeComplementarTab').then(m => ({ default: m.AtividadeComplementarTab })));
const CrossTabulationTab = lazy(() => import('./components/tabs/CrossTabulationTab').then(m => ({ default: m.CrossTabulationTab })));
const QuickAnswersTab = lazy(() => import('./components/tabs/QuickAnswersTab').then(m => ({ default: m.QuickAnswersTab })));
const YearComparisonTab = lazy(() => import('./components/tabs/YearComparisonTab').then(m => ({ default: m.YearComparisonTab })));
const AuditTab = lazy(() => import('./components/tabs/AuditTab').then(m => ({ default: m.AuditTab })));
const WeightedTab = lazy(() => import('./components/tabs/WeightedTab').then(m => ({ default: m.WeightedTab })));
import { getDeduplicatedTeachers } from './utils/teacherSubjectUtils';
import { fixMojibakeDeep } from './utils/csvParser';

import { BarChart3, Users, GraduationCap, School, Layers, FileCheck, GitCompare, Sparkles, Upload, ShieldAlert, Plus, Settings, Building2, Calculator, FileSpreadsheet, FolderOpen, ChevronLeft, ChevronRight, Sun, Puzzle } from 'lucide-react';

export function App() {
  const [schools, setSchools] = useState<SchoolInfo[]>([]);
  const [selectedSchoolIds, setSelectedSchoolIds] = useState<string[]>([]);
  const [selectedYear, setSelectedYear] = useState<string>('2026');
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');

  const tabsRef = useRef<HTMLDivElement>(null);

  const scrollTabs = (direction: 'left' | 'right') => {
    if (tabsRef.current) {
      const scrollAmount = direction === 'left' ? -280 : 280;
      tabsRef.current.scrollBy({ left: scrollAmount, behavior: 'smooth' });
    }
  };

  // Modals state
  const [isSchoolModalOpen, setIsSchoolModalOpen] = useState(false);
  const [isCensoModalOpen, setIsCensoModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isMasterImportModalOpen, setIsMasterImportModalOpen] = useState(false);
  const [isFolderModalOpen, setIsFolderModalOpen] = useState(false);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [isAuditReportsModalOpen, setIsAuditReportsModalOpen] = useState(false);
  const [isConfigModalOpen, setIsConfigModalOpen] = useState(false);
  const [selectedStudentForDetail, setSelectedStudentForDetail] = useState<StudentRecord | null>(null);
  const [headerConfig, setHeaderConfig] = useState<ReportHeaderConfig>(DEFAULT_HEADER_CONFIG);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1280 : false
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const addToast = (title: string, description?: string, type: ToastItem['type'] = 'success') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, title, description, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  };

  const dismissToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  // Global keyboard shortcuts: Ctrl+K / Cmd+K for Command Palette, Escape to close open modals
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
        return;
      }
      if (e.key === 'Escape') {
        if (isCommandPaletteOpen) setIsCommandPaletteOpen(false);
        else if (selectedStudentForDetail) setSelectedStudentForDetail(null);
        else if (isPrintModalOpen) setIsPrintModalOpen(false);
        else if (isAuditReportsModalOpen) setIsAuditReportsModalOpen(false);
        else if (isFolderModalOpen) setIsFolderModalOpen(false);
        else if (isMasterImportModalOpen) setIsMasterImportModalOpen(false);
        else if (isImportModalOpen) setIsImportModalOpen(false);
        else if (isCensoModalOpen) setIsCensoModalOpen(false);
        else if (isSchoolModalOpen) setIsSchoolModalOpen(false);
        else if (isConfigModalOpen) setIsConfigModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isCommandPaletteOpen,
    selectedStudentForDetail,
    isPrintModalOpen,
    isAuditReportsModalOpen,
    isFolderModalOpen,
    isMasterImportModalOpen,
    isImportModalOpen,
    isCensoModalOpen,
    isSchoolModalOpen,
    isConfigModalOpen,
  ]);

  // Initialize schools and header config from storage on mount
  useEffect(() => {
    setHeaderConfig(loadHeaderConfigFromStorage());
    loadSchoolsFromStorage()
      .then(loaded => {
        finishInit(loaded || []);
      })
      .catch(err => {
        console.error('Erro ao inicializar dados locais:', err);
        finishInit([]);
      });

    function finishInit(loaded: SchoolInfo[]) {
      setSchools(loaded);
      if (loaded.length > 0) {
        const storedIdsRaw = localStorage.getItem('selected_school_ids_v2');
        let initialIds: string[] = [];
        if (storedIdsRaw) {
          try {
            const parsed = JSON.parse(storedIdsRaw);
            if (Array.isArray(parsed)) {
              initialIds = parsed.filter(id => loaded.some(s => s.id === id));
            }
          } catch (e) {
            // ignore
          }
        }
        if (initialIds.length === 0) {
          initialIds = getActiveSchoolIds(loaded);
          if (initialIds.length === 0) initialIds = [loaded[0].id];
        }
        setSelectedSchoolIds(initialIds);
        localStorage.setItem('selected_school_ids_v2', JSON.stringify(initialIds));
      } else {
        setSelectedSchoolIds([]);
      }
    }
  }, []);

  // Handle changing selected school IDs
  const handleSelectSchoolIds = (ids: string[]) => {
    setSelectedSchoolIds(ids);
    localStorage.setItem('selected_school_ids_v2', JSON.stringify(ids));

    const activeSchools = schools.filter(s => ids.includes(s.id));
    const availableYears = Array.from<string>(
      new Set(activeSchools.flatMap(s => Object.keys(s.datasets)))
    ).sort().reverse();

    if (availableYears.length > 0 && !availableYears.includes(selectedYear)) {
      setSelectedYear(availableYears[0]);
    }
  };

  // Callback when Master Report (Relatório de Acompanhamento de Coleta) is imported
  const handleMasterSchoolsImported = (updatedSchools: SchoolInfo[], importedYear: string) => {
    setSchools(updatedSchools);
    saveSchoolsToStorage(updatedSchools);
    const activeIds = getActiveSchoolIds(updatedSchools);
    const targetIds = activeIds.length > 0 ? activeIds : updatedSchools.map(s => s.id);
    handleSelectSchoolIds(targetIds);
    if (importedYear) {
      setSelectedYear(importedYear);
    }
  };

  const effectiveSelectedIds = selectedSchoolIds;

  const selectedSchools = schools.filter(s => effectiveSelectedIds.includes(s.id));
  const isAllSchools = schools.length > 0 && selectedSchools.length === schools.length;
  const isSingleSchool = selectedSchools.length === 1;

  const effectiveCurrentSchoolId = isAllSchools
    ? 'ALL_SCHOOLS'
    : effectiveSelectedIds.join(',');

  // Calculate available years across selected schools
  const allAvailableYears: string[] = Array.from<string>(
    new Set(selectedSchools.flatMap((s: SchoolInfo) => Object.keys(s.datasets)))
  ).sort().reverse();

  const fallbackSchool: SchoolInfo = schools[0] || {
    id: 'default_school',
    nome: 'REDE MUNICIPAL DE ENSINO',
    municipio: headerConfig.line2 || 'Município',
    uf: '',
    datasets: {}
  };

  // Create consolidated school object when multiple or all schools are selected
  const consolidatedSchool: SchoolInfo | undefined = selectedSchools.length > 1
    ? {
        id: effectiveCurrentSchoolId,
        nome: isAllSchools
          ? 'REDE MUNICIPAL DE ENSINO (Todas as Escolas)'
          : `SELEÇÃO (${selectedSchools.length} Escolas)`,
        codigoInep: isAllSchools ? 'REDE_CONSOLIDADA' : 'SELECAO_ESCOLAS',
        municipio: headerConfig.line2 || 'Município',
        uf: '',
        datasets: allAvailableYears.reduce<Record<string, SchoolDataset>>((acc, yr) => {
          const schoolDatasetsWithInfo = selectedSchools
            .map(s => ({ school: s, dataset: s.datasets[yr] }))
            .filter((item): item is { school: SchoolInfo; dataset: SchoolDataset } => !!item.dataset);

          if (schoolDatasetsWithInfo.length > 0) {
            const rawClasses = schoolDatasetsWithInfo.flatMap(({ school, dataset }) =>
              dataset.classes.map(c => ({
                ...c,
                schoolName: c.schoolName || school.nome,
                schoolInep: c.schoolInep || school.codigoInep
              }))
            );
            const dedupedClassesMap = new Map<string, typeof rawClasses[number]>();
            rawClasses.forEach(cls => {
              const code = (cls.codigoTurma || '').trim();
              const schoolKey = (cls.schoolName || '').trim().toLowerCase();
              const key = code
                ? code.length > 4
                  ? `code:${code}`
                  : `code:${schoolKey}|${code}`
                : `name:${schoolKey}|${cls.nomeTurma.trim().toLowerCase()}`;
              if (!dedupedClassesMap.has(key)) {
                dedupedClassesMap.set(key, cls);
              }
            });

            const teachersBySchoolList = schoolDatasetsWithInfo.flatMap(({ school, dataset }) =>
              getDeduplicatedTeachers(dataset.teachers).map(t => ({
                ...t,
                schoolName: t.schoolName || school.nome,
                schoolInep: t.schoolInep || school.codigoInep,
                turmaCompPairs: t.turmaCompPairs?.map(p => ({
                  ...p,
                  schoolName: p.schoolName || t.schoolName || school.nome,
                  schoolInep: p.schoolInep || t.schoolInep || school.codigoInep
                }))
              }))
            );

            acc[yr] = {
              year: yr,
              students: schoolDatasetsWithInfo.flatMap(({ school, dataset }) =>
                dataset.students.map(st => ({
                  ...st,
                  schoolName: st.schoolName || school.nome,
                  schoolInep: st.schoolInep || school.codigoInep
                }))
              ),
              studentEnrollmentsCount: schoolDatasetsWithInfo.reduce((sum, item) => sum + (item.dataset.studentEnrollmentsCount || item.dataset.students.length), 0),
              teachers: getDeduplicatedTeachers(teachersBySchoolList),
              teachersBySchool: teachersBySchoolList,
              teachersSchoolEnrollmentsCount: teachersBySchoolList.length,
              classes: Array.from(dedupedClassesMap.values()),
              aeeLinks: schoolDatasetsWithInfo.flatMap(({ dataset }) => dataset.aeeLinks || []),
              rawFilesCount: schoolDatasetsWithInfo.reduce((sum, item) => sum + (item.dataset.rawFilesCount || 0), 0),
              rawFiles: [],
              lastUpdated: new Date().toISOString()
            };
          }
          return acc;
        }, {})
      }
    : undefined;

  const rawCurrentSchool: SchoolInfo | undefined = isSingleSchool
    ? selectedSchools[0]
    : (consolidatedSchool || (selectedSchools.length > 0 ? selectedSchools[0] : undefined));

  const currentSchool: SchoolInfo | undefined = rawCurrentSchool ? fixMojibakeDeep(rawCurrentSchool) : undefined;

  const currentDataset: SchoolDataset | undefined = currentSchool?.datasets[selectedYear];

  // Save new school
  const handleSaveNewSchool = (newSchool: SchoolInfo) => {
    const updated = [...schools, newSchool];
    setSchools(updated);
    saveSchoolsToStorage(updated);
    const newSelected = [...selectedSchoolIds, newSchool.id];
    handleSelectSchoolIds(newSelected);
    const datasetYears = Object.keys(newSchool.datasets || {});
    if (datasetYears.length > 0 && !datasetYears.includes(selectedYear)) {
      setSelectedYear(datasetYears[0]);
    }
  };

  // Update existing school
  const handleUpdateSchool = (updatedSchool: SchoolInfo) => {
    const updatedList = schools.map(s => s.id === updatedSchool.id ? updatedSchool : s);
    setSchools(updatedList);
    saveSchoolsToStorage(updatedList);
  };

  // Delete school by ID
  const handleDeleteSchool = (schoolId: string) => {
    const updatedList = schools.filter(s => s.id !== schoolId);
    setSchools(updatedList);
    saveSchoolsToStorage(updatedList);
    const newSelected = selectedSchoolIds.filter(id => id !== schoolId);
    handleSelectSchoolIds(newSelected.length > 0 ? newSelected : (updatedList.length > 0 ? [updatedList[0].id] : []));
  };

  // Import dataset for a specific school
  const handleDatasetImportedForSchool = (schoolId: string, year: string, dataset: SchoolDataset) => {
    const target = schools.find(s => s.id === schoolId);
    if (!target) return;

    const updatedSchool: SchoolInfo = {
      ...target,
      datasets: {
        ...target.datasets,
        [year]: dataset
      }
    };

    const updatedList = schools.map(s => s.id === schoolId ? updatedSchool : s);
    setSchools(updatedList);
    saveSchoolsToStorage(updatedList);
    setSelectedYear(year);
  };

  // Handle importing dataset for currently selected school
  const handleDatasetImported = (year: string, dataset: SchoolDataset) => {
    if (!currentSchool) return;
    const targetSchoolId = isSingleSchool ? currentSchool.id : (selectedSchools[0]?.id || schools[0]?.id || '');
    if (!targetSchoolId) return;

    handleDatasetImportedForSchool(targetSchoolId, year, dataset);
  };

  // Handle updating dataset (e.g. from Audit tab corrections/deletions — single school or multi-school)
  const handleUpdateDataset = (updatedDataset: SchoolDataset, meta?: AuditDatasetChangeMeta) => {
    if (!currentSchool) return;

    if (isSingleSchool) {
      const updatedSchool: SchoolInfo = {
        ...currentSchool,
        datasets: {
          ...currentSchool.datasets,
          [selectedYear]: updatedDataset
        }
      };

      const updatedList = schools.map(s => (s.id === currentSchool.id ? updatedSchool : s));
      setSchools(updatedList);
      saveSchoolsToStorage(updatedList);
      return;
    }

    if (!meta) return;

    const targetSchoolNorm = (meta.schoolName || '').trim().toLowerCase();
    const updatedList = schools.map(sch => {
      if (!effectiveSelectedIds.includes(sch.id)) return sch;
      const ds = sch.datasets[selectedYear];
      if (!ds) return sch;
      if (targetSchoolNorm && sch.nome.trim().toLowerCase() !== targetSchoolNorm) return sch;

      let changed = false;
      let nextDs = ds;

      if (meta.type === 'student') {
        const exists = ds.students.some(s => s.id === meta.itemId);
        if (exists) {
          changed = true;
          nextDs = {
            ...ds,
            students:
              meta.action === 'delete'
                ? ds.students.filter(s => s.id !== meta.itemId)
                : ds.students.map(s =>
                    s.id === meta.itemId
                      ? { ...s, ...(meta.patch || {}), auditStatus: 'confirmado' as const }
                      : s
                  )
          };
        }
      } else if (meta.type === 'teacher') {
        const exists = ds.teachers.some(t => t.id === meta.itemId);
        if (exists) {
          changed = true;
          nextDs = {
            ...ds,
            teachers:
              meta.action === 'delete'
                ? ds.teachers.filter(t => t.id !== meta.itemId)
                : ds.teachers.map(t =>
                    t.id === meta.itemId
                      ? { ...t, ...(meta.patch || {}), auditStatus: 'confirmado' as const }
                      : t
                  )
          };
        }
      } else if (meta.type === 'class') {
        const exists = ds.classes.some(c => c.id === meta.itemId);
        if (exists) {
          changed = true;
          nextDs = {
            ...ds,
            classes:
              meta.action === 'delete'
                ? ds.classes.filter(c => c.id !== meta.itemId)
                : ds.classes.map(c =>
                    c.id === meta.itemId
                      ? { ...c, ...(meta.patch || {}), auditStatus: 'confirmado' as const }
                      : c
                  )
          };
        }
      }

      if (!changed) return sch;
      return {
        ...sch,
        datasets: {
          ...sch.datasets,
          [selectedYear]: nextDs
        }
      };
    });

    setSchools(updatedList);
    saveSchoolsToStorage(updatedList);
  };

  // Clear data handlers
  const handleClearYearData = () => {
    if (!currentSchool || !isSingleSchool) return;
    const newDatasets = { ...currentSchool.datasets };
    delete newDatasets[selectedYear];
    const updatedSchool = { ...currentSchool, datasets: newDatasets };
    const updatedList = schools.map(s => s.id === currentSchool.id ? updatedSchool : s);
    setSchools(updatedList);
    saveSchoolsToStorage(updatedList);
    setIsConfigModalOpen(false);
  };

  const handleDeleteCurrentSchool = () => {
    if (!currentSchool || !isSingleSchool) return;
    handleDeleteSchool(currentSchool.id);
    setIsConfigModalOpen(false);
  };

  const handleClearAllSystemData = () => {
    clearAllData();
    setSchools([]);
    handleSelectSchoolIds([]);
    setIsConfigModalOpen(false);
  };

  // Import schools/datasets from Folder Structure
  const handleFolderSchoolsUpdated = (updatedSchools: SchoolInfo[], importedYear?: string) => {
    setSchools(updatedSchools);
    saveSchoolsToStorage(updatedSchools);
    if (updatedSchools.length > 0) {
      const activeIds = getActiveSchoolIds(updatedSchools);
      const targetIds = activeIds.length > 0 ? activeIds : updatedSchools.map(s => s.id);
      setSelectedSchoolIds(targetIds);
      localStorage.setItem('selected_school_ids_v2', JSON.stringify(targetIds));
    }
    if (importedYear) {
      setSelectedYear(importedYear);
    }
    setIsFolderModalOpen(false);
    addToast('Pastas importadas com sucesso', `${updatedSchools.length} escola(s) atualizada(s)`);
  };

  const auditAlertsCount = useMemo(() => {
    if (!currentDataset) return 0;
    return runDatasetAudit(currentDataset).totalAlerts;
  }, [currentDataset]);

  if (schools.length === 0) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center text-white p-6">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 max-w-lg w-full text-center space-y-6 shadow-2xl">
          <div className="w-16 h-16 bg-emerald-500/10 text-emerald-400 rounded-2xl flex items-center justify-center mx-auto border border-emerald-500/20">
            <Building2 className="w-8 h-8" />
          </div>
          <div>
            <h2 className="text-xl font-extrabold text-slate-100">Nenhuma Escola Cadastrada</h2>
            <p className="text-xs text-slate-400 mt-2 leading-relaxed">
              Não há nenhuma escola cadastrada no sistema. Você pode <strong className="text-teal-400 font-semibold">importar as pastas com arquivos das escolas</strong> diretamente do computador ou cadastrar manualmente.
            </p>
          </div>

          <div className="space-y-3 pt-1">
            <button
              type="button"
              onClick={() => setIsFolderModalOpen(true)}
              className="w-full bg-teal-600 hover:bg-teal-500 text-white font-extrabold py-3.5 px-4 rounded-xl text-sm transition-all shadow-lg flex items-center justify-center space-x-2.5 cursor-pointer border border-teal-400/30"
            >
              <FolderOpen className="w-5 h-5 text-teal-200" />
              <span>Importar Pastas de Escolas (Arquivos Educacenso)</span>
            </button>

            <button
              type="button"
              onClick={() => setIsSchoolModalOpen(true)}
              className="w-full bg-blue-600 hover:bg-blue-500 text-white font-bold py-3 px-4 rounded-xl text-xs transition-all shadow-md flex items-center justify-center space-x-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Cadastrar Escola Manualmente</span>
            </button>

            <button
              type="button"
              onClick={() => setIsConfigModalOpen(true)}
              className="w-full bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold py-3 px-4 rounded-xl text-xs transition-all border border-slate-700 flex items-center justify-center space-x-2 cursor-pointer"
            >
              <Settings className="w-4 h-4 text-slate-400" />
              <span>Configurações & Restauração de Backup</span>
            </button>
          </div>
        </div>

        <FolderImportModal
          isOpen={isFolderModalOpen}
          onClose={() => setIsFolderModalOpen(false)}
          existingSchools={schools}
          onSchoolsUpdated={handleFolderSchoolsUpdated}
          defaultYear={selectedYear}
        />

        <SchoolManagerModal
          isOpen={isSchoolModalOpen}
          onClose={() => setIsSchoolModalOpen(false)}
          onSaveSchool={handleSaveNewSchool}
          existingSchools={schools}
        />

        <MasterReportImportModal
          isOpen={isMasterImportModalOpen}
          onClose={() => setIsMasterImportModalOpen(false)}
          existingSchools={schools}
          onSchoolsImported={handleMasterSchoolsImported}
        />

        <SettingsModal
          isOpen={isConfigModalOpen}
          onClose={() => setIsConfigModalOpen(false)}
          headerConfig={headerConfig}
          onSaveHeaderConfig={(newCfg) => {
            setHeaderConfig(newCfg);
            saveHeaderConfigToStorage(newCfg);
          }}
          schools={schools}
          currentSchool={currentSchool}
          selectedYear={selectedYear}
          onSaveSchool={handleSaveNewSchool}
          onUpdateSchool={handleUpdateSchool}
          onDeleteSchool={handleDeleteSchool}
          onDatasetImportedForSchool={handleDatasetImportedForSchool}
          onOpenImportModalForSchool={(schoolId, year) => {
            if (schoolId) handleSelectSchoolIds([schoolId]);
            if (year) setSelectedYear(year);
            setIsImportModalOpen(true);
          }}
          onOpenFolderModal={() => setIsFolderModalOpen(true)}
          onClearYearData={handleClearYearData}
          onDeleteCurrentSchool={handleDeleteCurrentSchool}
          onClearAllSystemData={handleClearAllSystemData}
          onRestoreBackup={(restoredSchools, restoredHeader) => {
            setSchools(restoredSchools);
            setHeaderConfig(restoredHeader);
            if (restoredSchools.length > 0) {
              const activeIds = getActiveSchoolIds(restoredSchools);
              const targetIds = activeIds.length > 0 ? activeIds : restoredSchools.map(s => s.id);
              setSelectedSchoolIds(targetIds);
              localStorage.setItem('selected_school_ids_v2', JSON.stringify(targetIds));
            }
          }}
        />
      </div>
    );
  }

  const teacherBadgeLabel = (() => {
    const uniqueCount = getDeduplicatedTeachers(currentDataset?.teachers || []).length;
    const schoolCount = currentDataset?.teachersSchoolEnrollmentsCount || uniqueCount;
    return schoolCount > uniqueCount ? `${schoolCount}/${uniqueCount}` : String(uniqueCount);
  })();

  const activeTabLabelMap: Partial<Record<ActiveTab, string>> = {
    overview: 'Visão Geral',
    students: 'Alunos',
    teachers: 'Corpo Docente',
    classes: 'Turmas',
    integral: 'Tempo Integral (35h+)',
    complementar: 'Ativ. Complementar',
    weighted: 'FUNDEB & Ponderadas',
    crosstab: 'Cruzador de Dados',
    quickanswers: 'Relatórios Burocracia',
    comparison: 'Comparar Anos',
    audit: 'Auditoria & Alertas',
  };

  return (
    <div className="min-h-screen bg-[#F5F6F8] text-slate-900 flex font-sans selection:bg-blue-600 selection:text-white">
      
      {/* Sidebar Navigation */}
      <Sidebar
        activeTab={activeTab}
        onSelectTab={(tab) => setActiveTab(tab)}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        studentsCount={currentDataset?.students.length || 0}
        teachersLabel={teacherBadgeLabel}
        classesCount={currentDataset?.classes.length || 0}
        auditAlertsCount={auditAlertsCount}
        municipalityLabel={headerConfig?.line2 || 'Gestão Educacional'}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Navbar Header */}
        <Navbar
          schools={schools}
          selectedSchoolIds={selectedSchoolIds}
          selectedYear={selectedYear}
          onSelectSchoolIds={handleSelectSchoolIds}
          onSelectYear={(yr) => setSelectedYear(yr)}
          onOpenPrintModal={() => setIsPrintModalOpen(true)}
          onOpenConfigModal={() => setIsConfigModalOpen(true)}
          onOpenCensoModal={() => setIsCensoModalOpen(true)}
          onOpenAuditReportsModal={() => setIsAuditReportsModalOpen(true)}
          onOpenFolderModal={() => setIsFolderModalOpen(true)}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
          headerConfig={headerConfig}
        />

        {/* Main Body Layout */}
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        
        {schools.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-10 max-w-3xl mx-auto my-8 shadow-xs space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-6">
              <div>
                <span className="inline-flex items-center px-2.5 py-1 rounded-md text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200 mb-2">
                  Censo Escolar {selectedYear} • Modo Offline
                </span>
                <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                  Configure sua rede municipal em 3 passos
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  O sistema está limpo e pronto para receber os dados das escolas do seu município.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <button
                type="button"
                onClick={() => setIsFolderModalOpen(true)}
                className="text-left p-4 rounded-xl border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 transition-all cursor-pointer group"
              >
                <div className="w-9 h-9 rounded-lg bg-blue-600 text-white flex items-center justify-center mb-3 font-bold text-sm">
                  1
                </div>
                <h3 className="text-sm font-bold text-slate-900 group-hover:text-blue-700">Importar Pastas</h3>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Carregue pastas com planilhas CSV ou Excel de várias escolas de uma só vez.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setIsConfigModalOpen(true)}
                className="text-left p-4 rounded-xl border border-slate-200 hover:border-slate-400 hover:bg-slate-50 transition-all cursor-pointer group"
              >
                <div className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center mb-3 font-bold text-sm">
                  2
                </div>
                <h3 className="text-sm font-bold text-slate-900">Timbrado Oficial</h3>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Personalize prefeitura, secretaria, brasões e assinaturas para os PDFs.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setIsSchoolModalOpen(true)}
                className="text-left p-4 rounded-xl border border-slate-200 hover:border-slate-400 hover:bg-slate-50 transition-all cursor-pointer group"
              >
                <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-800 border border-slate-200 flex items-center justify-center mb-3 font-bold text-sm">
                  3
                </div>
                <h3 className="text-sm font-bold text-slate-900">Cadastrar Escola</h3>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Adicione unidades escolares manualmente com código INEP e localização.
                </p>
              </button>
            </div>
          </div>
        ) : selectedSchools.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center max-w-lg mx-auto space-y-4 my-12 shadow-xs">
            <div className="w-12 h-12 bg-amber-50 text-amber-600 rounded-xl flex items-center justify-center mx-auto border border-amber-200">
              <Building2 className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900">Nenhuma Escola Selecionada</h3>
              <p className="text-xs text-slate-500 mt-2 leading-relaxed">
                Você desmarcou todas as escolas. Selecione pelo menos uma escola no menu superior para visualizar dados, relatórios e estatísticas.
              </p>
            </div>
            <div className="pt-2">
              <button
                onClick={() => handleSelectSchoolIds(getActiveSchoolIds(schools))}
                className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs shadow-xs transition-all cursor-pointer inline-flex items-center space-x-2"
              >
                <span>Selecionar Escolas Em Atividade ({schools.filter(s => getSchoolStatusCategory(s) === 'em_atividade').length})</span>
              </button>
            </div>
          </div>
        ) : (
          <>

        {/* Contextual Breadcrumbs */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 min-w-0">
            <span className="font-semibold text-slate-700">CENSO</span>
            <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="truncate max-w-[240px] sm:max-w-[360px]">
              {getSchoolDisplayName(currentSchool)}
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="tabular-nums font-medium text-slate-600">{selectedYear}</span>
            <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="font-semibold text-blue-700">{activeTabLabelMap[activeTab]}</span>
          </nav>
          <button
            type="button"
            onClick={() => setIsCommandPaletteOpen(true)}
            className="hidden sm:inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-700 transition cursor-pointer"
          >
            <span>Busca rápida</span>
            <kbd className="px-1.5 py-0.2 bg-white border border-slate-200 rounded text-[10px] font-semibold text-slate-500">Ctrl+K</kbd>
          </button>
        </div>

        {/* Tab Content Display */}
        {currentDataset ? (
          <Suspense
            fallback={
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 animate-pulse">
                <div className="h-6 bg-slate-200 rounded w-1/3" />
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="h-28 bg-slate-100 rounded-xl" />
                  <div className="h-28 bg-slate-100 rounded-xl" />
                  <div className="h-28 bg-slate-100 rounded-xl" />
                </div>
              </div>
            }
          >
            {activeTab === 'overview' && (
              <OverviewTab 
                dataset={currentDataset} 
                schoolName={getSchoolDisplayName(currentSchool)}
                headerConfig={headerConfig}
                onSelectStudentDetail={(st) => setSelectedStudentForDetail(st)}
                onNavigateTab={(tab) => setActiveTab(tab)}
              />
            )}

            {activeTab === 'students' && (
              <StudentsTab
                students={currentDataset.students}
                classes={currentDataset.classes}
                schoolName={getSchoolDisplayName(currentSchool)}
                year={selectedYear}
                headerConfig={headerConfig}
                onSelectStudent={(st) => setSelectedStudentForDetail(st)}
              />
            )}

            {activeTab === 'teachers' && (
              <TeachersTab 
                teachers={currentDataset.teachers}
                teachersBySchool={currentDataset.teachersBySchool}
                teachersSchoolEnrollmentsCount={currentDataset.teachersSchoolEnrollmentsCount}
                schoolName={getSchoolDisplayName(currentSchool)} 
                year={selectedYear}
                schools={selectedSchools.length > 0 ? selectedSchools : schools}
                headerConfig={headerConfig}
              />
            )}

            {activeTab === 'classes' && (
              <ClassesTab 
                classes={currentDataset.classes} 
                students={currentDataset.students} 
                teachers={currentDataset.teachers}
                schoolName={getSchoolDisplayName(currentSchool)}
                year={selectedYear}
                headerConfig={headerConfig}
              />
            )}

            {activeTab === 'integral' && (
              <IntegralTab
                dataset={currentDataset}
                schoolName={getSchoolDisplayName(currentSchool)}
                headerConfig={headerConfig}
                onSelectStudentDetail={(st) => setSelectedStudentForDetail(st)}
              />
            )}

            {activeTab === 'complementar' && (
              <AtividadeComplementarTab
                dataset={currentDataset}
                schoolName={getSchoolDisplayName(currentSchool)}
                headerConfig={headerConfig}
                onSelectStudentDetail={(st) => setSelectedStudentForDetail(st)}
              />
            )}

            {activeTab === 'crosstab' && (
              <CrossTabulationTab 
                students={currentDataset.students} 
                teachers={currentDataset.teachers}
                classes={currentDataset.classes}
                schoolName={getSchoolDisplayName(currentSchool)}
                year={selectedYear}
                headerConfig={headerConfig}
                allSchools={schools}
                currentSchoolId={effectiveCurrentSchoolId}
                onSelectStudentDetail={(st) => setSelectedStudentForDetail(st)}
              />
            )}

            {activeTab === 'weighted' && (
              <WeightedTab
                dataset={currentDataset}
                schoolName={getSchoolDisplayName(currentSchool)}
                year={selectedYear}
                headerConfig={headerConfig}
              />
            )}

            {activeTab === 'quickanswers' && (
              <QuickAnswersTab
                students={currentDataset.students}
                teachers={currentDataset.teachers}
                teachersBySchool={currentDataset.teachersBySchool}
                classes={currentDataset.classes}
                schoolName={getSchoolDisplayName(currentSchool)}
                year={selectedYear}
                headerConfig={headerConfig}
                onUpdateHeaderConfig={(newCfg) => {
                  setHeaderConfig(newCfg);
                  saveHeaderConfigToStorage(newCfg);
                }}
              />
            )}

            {activeTab === 'comparison' && (
              <YearComparisonTab school={currentSchool} headerConfig={headerConfig} />
            )}

            {activeTab === 'audit' && (
              <AuditTab
                dataset={currentDataset}
                schoolName={getSchoolDisplayName(currentSchool)}
                year={selectedYear}
                headerConfig={headerConfig}
                onUpdateDataset={handleUpdateDataset}
                onSelectStudentDetail={(st) => setSelectedStudentForDetail(st)}
                onOpenAuditReportsModal={() => setIsAuditReportsModalOpen(true)}
              />
            )}
          </Suspense>
        ) : (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-4 shadow-xs">
            <Upload className="w-10 h-10 text-slate-400 mx-auto" />
            <h3 className="text-base font-bold text-slate-900">
              Nenhum dado importado para o ano {selectedYear}
            </h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Clique no botão abaixo para anexar até 5 arquivos Excel ou CSV da escola <strong className="text-slate-800">{getSchoolDisplayName(currentSchool)}</strong>.
            </p>
            <button
              onClick={() => setIsImportModalOpen(true)}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl shadow-xs transition-colors cursor-pointer"
            >
              Importar Relatórios ({selectedYear})
            </button>
          </div>
        )}
          </>
        )}

      </main>

      {/* Modals */}
      <Suspense fallback={null}>
      <CensoSchoolsManagerModal
        isOpen={isCensoModalOpen}
        schools={schools}
        selectedYear={selectedYear}
        headerConfig={headerConfig}
        onClose={() => setIsCensoModalOpen(false)}
        onUpdateSchool={handleUpdateSchool}
        onResetCensoSchools={() => {
          resetToCenso32Schools().then(res => {
            setSchools(res);
            handleSelectSchoolIds(getActiveSchoolIds(res));
            setIsCensoModalOpen(false);
          });
        }}
        onAddSchool={handleSaveNewSchool}
        onOpenFolderModal={() => setIsFolderModalOpen(true)}
      />

      <SchoolManagerModal
        isOpen={isSchoolModalOpen}
        onClose={() => setIsSchoolModalOpen(false)}
        onSaveSchool={handleSaveNewSchool}
        existingSchools={schools}
        defaultYear={selectedYear}
      />

      <FileImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        schoolName={currentSchool?.nome || 'Escola'}
        selectedYear={selectedYear}
        currentDataset={currentDataset}
        allDatasets={currentSchool?.datasets}
        onDatasetImported={handleDatasetImported}
      />

      <StudentDetailModal
        student={selectedStudentForDetail}
        onClose={() => setSelectedStudentForDetail(null)}
        classes={currentDataset?.classes}
        schoolName={getSchoolDisplayName(currentSchool)}
        year={selectedYear}
        headerConfig={headerConfig}
      />

      {(currentDataset || isAllSchools || selectedSchools.length > 1) && currentSchool && (
        <PrintReportModal
          isOpen={isPrintModalOpen}
          onClose={() => setIsPrintModalOpen(false)}
          school={currentSchool}
          dataset={
            currentDataset || {
              year: selectedYear,
              students: [],
              studentEnrollmentsCount: 0,
              teachers: [],
              classes: [],
              aeeLinks: [],
              rawFilesCount: 0,
              lastUpdated: new Date().toISOString()
            }
          }
          headerConfig={headerConfig}
          schools={schools}
          selectedSchools={selectedSchools}
          isAllSchools={isAllSchools}
          selectedYear={selectedYear}
        />
      )}

      <SettingsModal
        isOpen={isConfigModalOpen}
        onClose={() => setIsConfigModalOpen(false)}
        headerConfig={headerConfig}
        onSaveHeaderConfig={(newCfg) => {
          setHeaderConfig(newCfg);
          saveHeaderConfigToStorage(newCfg);
        }}
        schools={schools}
        currentSchool={currentSchool}
        selectedYear={selectedYear}
        onSaveSchool={handleSaveNewSchool}
        onUpdateSchool={handleUpdateSchool}
        onDeleteSchool={handleDeleteSchool}
        onDatasetImportedForSchool={handleDatasetImportedForSchool}
        onOpenImportModalForSchool={(schoolId, year) => {
          if (schoolId) handleSelectSchoolIds([schoolId]);
          if (year) setSelectedYear(year);
          setIsImportModalOpen(true);
        }}
        onOpenFolderModal={() => setIsFolderModalOpen(true)}
        onClearYearData={handleClearYearData}
        onDeleteCurrentSchool={handleDeleteCurrentSchool}
        onClearAllSystemData={handleClearAllSystemData}
        onRestoreBackup={(restoredSchools, restoredHeader) => {
          setSchools(restoredSchools);
          setHeaderConfig(restoredHeader);
          if (restoredSchools.length > 0) {
            const activeIds = getActiveSchoolIds(restoredSchools);
            const targetIds = activeIds.length > 0 ? activeIds : restoredSchools.map(s => s.id);
            setSelectedSchoolIds(targetIds);
            localStorage.setItem('selected_school_ids_v2', JSON.stringify(targetIds));
          }
        }}
      />

      <MasterReportImportModal
        isOpen={isMasterImportModalOpen}
        onClose={() => setIsMasterImportModalOpen(false)}
        existingSchools={schools}
        onSchoolsImported={handleMasterSchoolsImported}
      />

      <FolderImportModal
        isOpen={isFolderModalOpen}
        onClose={() => setIsFolderModalOpen(false)}
        existingSchools={schools}
        onSchoolsUpdated={handleFolderSchoolsUpdated}
        defaultYear={selectedYear}
      />

      <CensoAuditReportsModal
        isOpen={isAuditReportsModalOpen}
        onClose={() => setIsAuditReportsModalOpen(false)}
        schools={schools}
        selectedYear={selectedYear}
        currentSchool={currentSchool}
        headerConfig={headerConfig}
      />
      </Suspense>

      <CommandPalette
        isOpen={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
        schools={schools}
        onSelectTab={(tab) => setActiveTab(tab)}
        onSelectSchool={(id) => {
          handleSelectSchoolIds([id]);
          addToast('Escola selecionada', schools.find((s) => s.id === id)?.nome, 'info');
        }}
        onSelectAllSchools={() => {
          handleSelectSchoolIds(schools.map((s) => s.id));
          addToast('Rede completa selecionada', `${schools.length} escolas consolidadas`, 'info');
        }}
        onOpenFolderModal={() => setIsFolderModalOpen(true)}
        onOpenPrintModal={() => setIsPrintModalOpen(true)}
        onOpenAuditReportsModal={() => setIsAuditReportsModalOpen(true)}
        onOpenCensoModal={() => setIsCensoModalOpen(true)}
        onOpenConfigModal={() => setIsConfigModalOpen(true)}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-white py-3.5 text-xs text-slate-500">
        <div className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>CENSO — Analisador de Relatórios Escolares • Processamento Local e Seguro</span>
          <span className="text-[11px] text-slate-400">Alunos Desduplicados • Suporte multi-ano CSV/XLSX</span>
        </div>
      </footer>
      </div>

    </div>
  );
}
export default App;
