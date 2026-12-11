import React, { useState, useEffect, useRef } from 'react';
import { SchoolInfo, SchoolDataset, StudentRecord, ReportHeaderConfig, ActiveTab } from './types';
import { loadSchoolsFromStorage, saveSchoolsToStorage, resetToDefaultData, resetToCenso32Schools, clearAllData, loadHeaderConfigFromStorage, saveHeaderConfigToStorage } from './utils/storage';
import { getActiveSchoolIds, getSchoolStatusCategory, getSchoolDisplayName } from './utils/schoolUtils';
import { Navbar } from './components/Navbar';
import { SchoolManagerModal } from './components/SchoolManagerModal';
import { CensoSchoolsManagerModal } from './components/CensoSchoolsManagerModal';
import { FileImportModal } from './components/FileImportModal';
import { MasterReportImportModal } from './components/MasterReportImportModal';
import { FolderImportModal } from './components/FolderImportModal';
import { StudentDetailModal } from './components/StudentDetailModal';
import { PrintReportModal } from './components/PrintReportModal';
import { CensoAuditReportsModal } from './components/CensoAuditReportsModal';
import { SettingsModal } from './components/SettingsModal';
import { DEFAULT_HEADER_CONFIG } from './components/ReportHeaderConfigModal';

import { OverviewTab } from './components/tabs/OverviewTab';
import { StudentsTab } from './components/tabs/StudentsTab';
import { TeachersTab } from './components/tabs/TeachersTab';
import { ClassesTab } from './components/tabs/ClassesTab';
import { IntegralTab } from './components/tabs/IntegralTab';
import { AtividadeComplementarTab } from './components/tabs/AtividadeComplementarTab';
import { CrossTabulationTab } from './components/tabs/CrossTabulationTab';
import { QuickAnswersTab } from './components/tabs/QuickAnswersTab';
import { YearComparisonTab } from './components/tabs/YearComparisonTab';
import { AuditTab, AuditDatasetChangeMeta } from './components/tabs/AuditTab';
import { WeightedTab } from './components/tabs/WeightedTab';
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
  };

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

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-blue-600 selection:text-white">
      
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
        headerConfig={headerConfig}
      />

      {/* Main Body Layout */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        
        {selectedSchools.length === 0 ? (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-10 text-center max-w-lg mx-auto space-y-4 my-12 shadow-xl">
            <div className="w-14 h-14 bg-amber-500/10 text-amber-400 rounded-2xl flex items-center justify-center mx-auto border border-amber-500/20">
              <Building2 className="w-7 h-7" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-100">Nenhuma Escola Selecionada</h3>
              <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                Você desmarcou todas as escolas. Selecione pelo menos uma escola no menu superior para visualizar dados, relatórios e estatísticas.
              </p>
            </div>
            <div className="pt-2">
              <button
                onClick={() => handleSelectSchoolIds(getActiveSchoolIds(schools))}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs shadow-md transition-all cursor-pointer inline-flex items-center space-x-2"
              >
                <span>Selecionar Escolas Em Atividade ({schools.filter(s => getSchoolStatusCategory(s) === 'em_atividade').length})</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Navigation Tabs Bar */}
            <div className="relative flex items-center bg-slate-900 border border-slate-800 rounded-2xl p-1.5 shadow-md">
              <button
                onClick={() => scrollTabs('left')}
                className="p-2 text-slate-400 hover:text-white bg-slate-800/80 hover:bg-slate-700/80 rounded-xl transition cursor-pointer shrink-0 mr-1 shadow-xs flex items-center justify-center border border-slate-700/50"
                title="Rolar abas para a esquerda"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <div 
                ref={tabsRef} 
                className="flex items-center overflow-x-auto scrollbar-thin scrollbar-thumb-slate-700 scrollbar-track-transparent gap-1.5 scroll-smooth py-0.5 px-0.5 flex-1"
              >
                <button
                  onClick={() => setActiveTab('overview')}
                  className={`flex items-center space-x-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                    activeTab === 'overview'
                      ? 'bg-blue-600 text-white shadow-md'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                  }`}
                >
                  <BarChart3 className="w-4 h-4" />
                  <span>Geral</span>
                </button>

                <button
                  onClick={() => setActiveTab('students')}
                  className={`flex items-center space-x-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                    activeTab === 'students'
                      ? 'bg-blue-600 text-white shadow-md'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                  }`}
                >
                  <Users className="w-4 h-4" />
                  <span>Alunos ({currentDataset?.students.length || 0})</span>
                </button>

                <button
                  onClick={() => setActiveTab('teachers')}
                  className={`flex items-center space-x-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                    activeTab === 'teachers'
                      ? 'bg-blue-600 text-white shadow-md'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                  }`}
                >
                  <GraduationCap className="w-4 h-4" />
                  <span>
                    Corpo Docente ({
                      (() => {
                        const uniqueCount = getDeduplicatedTeachers(currentDataset?.teachers || []).length;
                        const schoolCount = currentDataset?.teachersSchoolEnrollmentsCount || uniqueCount;
                        return schoolCount > uniqueCount ? `${schoolCount} / ${uniqueCount}` : uniqueCount;
                      })()
                    })
                  </span>
                </button>

                <button
                  onClick={() => setActiveTab('classes')}
                  className={`flex items-center space-x-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                    activeTab === 'classes'
                      ? 'bg-blue-600 text-white shadow-md'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                  }`}
                >
                  <School className="w-4 h-4" />
                  <span>Turmas ({currentDataset?.classes.length || 0})</span>
                </button>

                <button
                  onClick={() => setActiveTab('integral')}
                  className={`flex items-center space-x-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                    activeTab === 'integral'
                      ? 'bg-emerald-600 text-white shadow-md'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                  }`}
                >
                  <Sun className="w-4 h-4 text-emerald-400" />
                  <span>Tempo Integral (35h+)</span>
                </button>

                <button
                  onClick={() => setActiveTab('complementar')}
                  className={`flex items-center space-x-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                    activeTab === 'complementar'
                      ? 'bg-violet-600 text-white shadow-md'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                  }`}
                >
                  <Puzzle className="w-4 h-4 text-violet-400" />
                  <span>Ativ. Complementar</span>
                </button>

                <button
                  onClick={() => setActiveTab('crosstab')}
                  className={`flex items-center space-x-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                    activeTab === 'crosstab'
                      ? 'bg-indigo-600 text-white shadow-md'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                  }`}
                >
                  <Layers className="w-4 h-4" />
                  <span>Cruzador de Dados</span>
                </button>

                <button
                  onClick={() => setActiveTab('weighted')}
                  className={`flex items-center space-x-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                    activeTab === 'weighted'
                      ? 'bg-blue-600 text-white shadow-md'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                  }`}
                >
                  <Calculator className="w-4 h-4 text-blue-400" />
                  <span>Matrículas Ponderadas & FUNDEB</span>
                </button>

                <button
                  onClick={() => setActiveTab('quickanswers')}
                  className={`flex items-center space-x-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                    activeTab === 'quickanswers'
                      ? 'bg-purple-600 text-white shadow-md'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                  }`}
                >
                  <FileCheck className="w-4 h-4" />
                  <span>Relatórios Burocracia</span>
                </button>

                <button
                  onClick={() => setActiveTab('comparison')}
                  className={`flex items-center space-x-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                    activeTab === 'comparison'
                      ? 'bg-emerald-600 text-white shadow-md'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                  }`}
                >
                  <GitCompare className="w-4 h-4" />
                  <span>Comparar Anos</span>
                </button>

                <button
                  onClick={() => setActiveTab('audit')}
                  className={`flex items-center space-x-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                    activeTab === 'audit'
                      ? 'bg-red-600 text-white shadow-md'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                  }`}
                >
                  <ShieldAlert className="w-4 h-4 text-red-400" />
                  <span>Auditoria & Alertas</span>
                </button>
              </div>

              <button
                onClick={() => scrollTabs('right')}
                className="p-2 text-slate-400 hover:text-white bg-slate-800/80 hover:bg-slate-700/80 rounded-xl transition cursor-pointer shrink-0 ml-1 shadow-xs flex items-center justify-center border border-slate-700/50"
                title="Rolar abas para a direita"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

        {/* Tab Content Display */}
        {currentDataset ? (
          <>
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
          </>
        ) : (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-10 text-center space-y-4">
            <Upload className="w-12 h-12 text-slate-500 mx-auto" />
            <h3 className="text-base font-bold text-slate-200">
              Nenhum dado importado para o ano {selectedYear}
            </h3>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Clique no botão abaixo para anexar até 5 arquivos Excel ou CSV da escola <strong className="text-slate-200">{getSchoolDisplayName(currentSchool)}</strong>.
            </p>
            <button
              onClick={() => setIsImportModalOpen(true)}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold rounded-xl shadow transition-colors"
            >
              Importar Relatórios ({selectedYear})
            </button>
          </div>
        )}
          </>
        )}

      </main>

      {/* Modals */}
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

      {/* Footer */}
      <footer className="border-t border-slate-900 bg-slate-950 py-4 text-center text-xs text-slate-500">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>Analisador de Relatórios Escolares & Censo • Processamento Local e Seguro</span>
          <span className="text-[11px] text-slate-600">Alunos Desduplicados • Suporte multi-ano CSV/XLSX</span>
        </div>
      </footer>

    </div>
  );
}
export default App;
