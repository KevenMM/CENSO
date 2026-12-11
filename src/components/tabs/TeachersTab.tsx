import React, { useState, useMemo, useEffect } from 'react';
import { TeacherRecord, SchoolInfo, ReportHeaderConfig } from '../../types';
import { fixMojibake, fixMojibakeDeep } from '../../utils/csvParser';
import { TeacherReportModal } from '../TeacherReportModal';
import { GestoresReportModal } from '../GestoresReportModal';
import { 
  getTeacherSituacaoCategory, 
  formatTeacherComponentes, 
  saveTeacherOverride, 
  getStoredTeacherOverrides,
  formatCPF,
  parsePosGraduacao,
  detectTeacherEtapaStage,
  extractCleanTurmaList,
  TeacherSituacaoCategory 
} from '../../utils/teacherUtils';
import { getTeacherClassLinks } from '../../utils/teacherSubjectUtils';
import {
  buildTeacherStageSummaryFromEntries,
  buildTeacherStageTableModel
} from '../../utils/teacherStageSummaryUtils';
import {
  TeacherStagePreferencesPanel,
  useTeacherStagePreferences
} from '../TeacherStagePreferencesPanel';
import { 
  GraduationCap, 
  Search, 
  Download, 
  Briefcase, 
  UserCheck, 
  HeartHandshake, 
  Award, 
  AlertTriangle,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  FileSpreadsheet,
  FileText,
  FileCode,
  Check,
  BookOpen,
  X,
  Eye,
  Columns,
  Printer,
  Layers,
  Building,
  User,
  School,
  Users,
  HelpCircle,
  CheckCircle,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal
} from 'lucide-react';
import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

interface TeachersTabProps {
  teachers: TeacherRecord[];
  teachersBySchool?: TeacherRecord[];
  teachersSchoolEnrollmentsCount?: number;
  schoolName?: string;
  year?: string;
  schools?: SchoolInfo[];
  headerConfig?: ReportHeaderConfig;
}

interface ProfessionalEntry {
  id: string;
  cpf: string;
  primary: TeacherRecord;
  turmas: string[];
  componentesSet: Set<string>;
  allRecords: TeacherRecord[];
  funcaoNormalizada: string;
  schoolName: string;
  schoolsList: string[];
  isMultiSchoolPerson: boolean;
  schoolOccurrenceLabel?: string;
}

// Function normalizer helper
function normalizeFuncaoLabel(funcaoRaw?: string): string {
  if (!funcaoRaw) return 'Docente';
  const lower = funcaoRaw.toLowerCase();
  if (lower.includes('apoio') || lower.includes('deficiên') || lower.includes('inclus') || lower.includes('13.146')) {
    return 'Profissional de Apoio';
  }
  if (lower.includes('auxiliar') || lower.includes('assistente')) {
    return 'Auxiliar / Assistente';
  }
  if (lower.includes('monitor') || lower.includes('complementar')) {
    return 'Monitor de Ativ. Complementar';
  }
  if (lower.includes('docente') || lower.includes('professor')) {
    return 'Docente';
  }
  return funcaoRaw.trim();
}

type SortField = 'id' | 'cpf' | 'nome' | 'escola' | 'funcao' | 'turmasCount' | 'escolaridade' | 'situacaoFuncional' | 'componentes';

interface SortRule {
  field: SortField;
  dir: 'asc' | 'desc';
}

export const TeachersTab: React.FC<TeachersTabProps> = ({ 
  teachers: rawTeachers, 
  teachersBySchool: rawTeachersBySchool,
  teachersSchoolEnrollmentsCount,
  schoolName: rawSchoolName = 'Escola Municipal', 
  year = '2026',
  schools = [],
  headerConfig
}) => {
  const teachers = useMemo(() => fixMojibakeDeep(rawTeachers), [rawTeachers]);
  const teachersBySchool = useMemo(
    () => (rawTeachersBySchool && rawTeachersBySchool.length > 0 ? fixMojibakeDeep(rawTeachersBySchool) : teachers),
    [rawTeachersBySchool, teachers]
  );
  const schoolName = useMemo(() => fixMojibake(rawSchoolName), [rawSchoolName]);
  const [search, setSearch] = useState('');
  const [listingMode, setListingMode] = useState<'por_escola' | 'cpf_unico' | 'compartilhados'>('por_escola');

  // Helper to resolve clean school name for a record
  const resolveRecordSchool = (t: TeacherRecord): string => {
    const s = (t.schoolName || '').trim();
    if (s && !s.toUpperCase().startsWith('REDE MUNICIPAL') && !s.toUpperCase().startsWith('SELEÇÃO')) {
      return s;
    }
    return schoolName;
  };

  // --- 1A. Network-Wide Unique Professionals (206 CPFs Únicos) ---
  const networkUniqueProfList = useMemo<ProfessionalEntry[]>(() => {
    const map = new Map<string, ProfessionalEntry>();
    const sourceList = teachersBySchool.length > 0 ? teachersBySchool : teachers;

    const extractTurmasAndComps = (t: TeacherRecord) => {
      const links = getTeacherClassLinks(t);
      const rawTurmas = links.length > 0 ? links.map(l => l.turma) : [t.nomeTurma];
      const turmas = extractCleanTurmaList(rawTurmas);
      const comps = new Set<string>(t.componentesCurriculares || []);
      links.forEach(l => (l.comps || []).forEach(c => c && comps.add(c)));
      return { turmas, comps };
    };

    sourceList.forEach(t => {
      const cleanCpf = (t.cpf || '').replace(/\D/g, '');
      const key = cleanCpf.length >= 11 ? `CPF:${cleanCpf}` : `NAME:${(t.nome || '').trim().toUpperCase()}`;
      if (!key || key === 'NAME:') return;

      const normFuncao = normalizeFuncaoLabel(t.funcao);
      const recSchool = resolveRecordSchool(t);
      const { turmas: initialTurmas, comps: initialComps } = extractTurmasAndComps(t);

      if (!map.has(key)) {
        map.set(key, {
          id: t.identificacaoUnica || t.id || 'ND',
          cpf: formatCPF(t.cpf),
          primary: t,
          turmas: initialTurmas,
          componentesSet: initialComps,
          allRecords: [t],
          funcaoNormalizada: normFuncao,
          schoolName: recSchool,
          schoolsList: recSchool ? [recSchool] : [],
          isMultiSchoolPerson: false
        });
      } else {
        const entry = map.get(key)!;
        entry.allRecords.push(t);
        if (recSchool && !entry.schoolsList.includes(recSchool)) {
          entry.schoolsList.push(recSchool);
        }
        initialTurmas.forEach(trimmed => {
          if (trimmed && !entry.turmas.includes(trimmed)) {
            entry.turmas.push(trimmed);
          }
        });
        initialComps.forEach(c => entry.componentesSet.add(c));
        if ((!entry.cpf || entry.cpf === 'Não informado') && formatCPF(t.cpf) !== 'Não informado') {
          entry.cpf = formatCPF(t.cpf);
        }
        if ((!entry.id || entry.id === 'ND') && t.identificacaoUnica) {
          entry.id = t.identificacaoUnica;
        }
        // Prefer Docente if person has multiple roles across schools
        if (entry.funcaoNormalizada !== 'Docente' && normFuncao === 'Docente') {
          entry.funcaoNormalizada = 'Docente';
        }
      }
    });

    const list = Array.from(map.values());
    list.forEach(item => {
      item.isMultiSchoolPerson = item.schoolsList.length > 1;
      item.schoolName = item.schoolsList.join(' • ') || schoolName;
    });
    return list;
  }, [teachers, teachersBySchool, schoolName]);

  // --- 1B. By-School Professionals (Critério Censo por Escola) ---
  const bySchoolProfList = useMemo<ProfessionalEntry[]>(() => {
    const map = new Map<string, ProfessionalEntry>();
    const sourceList = teachersBySchool.length > 0 ? teachersBySchool : teachers;

    const extractTurmasAndComps = (t: TeacherRecord) => {
      const links = getTeacherClassLinks(t);
      const rawTurmas = links.length > 0 ? links.map(l => l.turma) : [t.nomeTurma];
      const turmas = extractCleanTurmaList(rawTurmas);
      const comps = new Set<string>(t.componentesCurriculares || []);
      links.forEach(l => (l.comps || []).forEach(c => c && comps.add(c)));
      return { turmas, comps };
    };

    // Lookup map of all schools per person
    const personSchoolsLookup = new Map<string, string[]>();
    networkUniqueProfList.forEach(p => {
      const cleanCpf = (p.cpf || '').replace(/\D/g, '');
      const personKey = cleanCpf.length >= 11 ? `CPF:${cleanCpf}` : `NAME:${(p.primary.nome || '').trim().toUpperCase()}`;
      personSchoolsLookup.set(personKey, p.schoolsList);
    });

    sourceList.forEach(t => {
      const cleanCpf = (t.cpf || '').replace(/\D/g, '');
      const personKey = cleanCpf.length >= 11 ? `CPF:${cleanCpf}` : `NAME:${(t.nome || '').trim().toUpperCase()}`;
      if (!personKey || personKey === 'NAME:') return;

      const recSchool = resolveRecordSchool(t);
      const compositeKey = `${recSchool.toUpperCase()}::${personKey}`;
      const normFuncao = normalizeFuncaoLabel(t.funcao);
      const { turmas: initialTurmas, comps: initialComps } = extractTurmasAndComps(t);

      const personAllSchools = personSchoolsLookup.get(personKey) || (recSchool ? [recSchool] : []);

      if (!map.has(compositeKey)) {
        map.set(compositeKey, {
          id: t.identificacaoUnica || t.id || 'ND',
          cpf: formatCPF(t.cpf),
          primary: t,
          turmas: initialTurmas,
          componentesSet: initialComps,
          allRecords: [t],
          funcaoNormalizada: normFuncao,
          schoolName: recSchool,
          schoolsList: personAllSchools,
          isMultiSchoolPerson: personAllSchools.length > 1
        });
      } else {
        const entry = map.get(compositeKey)!;
        entry.allRecords.push(t);
        initialTurmas.forEach(trimmed => {
          if (trimmed && !entry.turmas.includes(trimmed)) {
            entry.turmas.push(trimmed);
          }
        });
        initialComps.forEach(c => entry.componentesSet.add(c));
        if ((!entry.cpf || entry.cpf === 'Não informado') && formatCPF(t.cpf) !== 'Não informado') {
          entry.cpf = formatCPF(t.cpf);
        }
        if ((!entry.id || entry.id === 'ND') && t.identificacaoUnica) {
          entry.id = t.identificacaoUnica;
        }
        // Prefer Docente if person has multiple roles within the same school
        if (entry.funcaoNormalizada !== 'Docente' && normFuncao === 'Docente') {
          entry.funcaoNormalizada = 'Docente';
        }
      }
    });

    // Annotate occurrence index for multi-school professionals (e.g., 1ª de 2 escolas)
    const personSeenCount = new Map<string, number>();
    const result = Array.from(map.values());
    result.forEach(entry => {
      if (entry.isMultiSchoolPerson) {
        const cleanCpf = (entry.cpf || '').replace(/\D/g, '');
        const personKey = cleanCpf.length >= 11 ? `CPF:${cleanCpf}` : `NAME:${(entry.primary.nome || '').trim().toUpperCase()}`;
        const currentIdx = (personSeenCount.get(personKey) || 0) + 1;
        personSeenCount.set(personKey, currentIdx);
        entry.schoolOccurrenceLabel = `${currentIdx}ª de ${entry.schoolsList.length} escolas`;
      }
    });

    return result;
  }, [teachers, teachersBySchool, networkUniqueProfList, schoolName]);

  // --- 1C. Shared Professionals across 2+ Schools ---
  const sharedProfList = useMemo<ProfessionalEntry[]>(() => {
    return bySchoolProfList.filter(p => p.isMultiSchoolPerson);
  }, [bySchoolProfList]);

  const sharedUniquePeopleCount = useMemo(() => {
    return networkUniqueProfList.filter(p => p.isMultiSchoolPerson).length;
  }, [networkUniqueProfList]);

  const hasMultipleSchoolsDifference = bySchoolProfList.length > networkUniqueProfList.length;

  // Active list according to listingMode
  const uniqueProfList = useMemo<ProfessionalEntry[]>(() => {
    if (listingMode === 'por_escola') return bySchoolProfList;
    if (listingMode === 'compartilhados') return sharedProfList;
    return networkUniqueProfList;
  }, [listingMode, bySchoolProfList, sharedProfList, networkUniqueProfList]);

  // Extract all distinct functions present in the dataset (dynamic)
  const availableFuncoes = useMemo(() => {
    const set = new Set<string>();
    bySchoolProfList.forEach(p => set.add(p.funcaoNormalizada));
    networkUniqueProfList.forEach(p => set.add(p.funcaoNormalizada));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' }));
  }, [bySchoolProfList, networkUniqueProfList]);

  // Extract all distinct turmas present across professionals
  const availableTurmas = useMemo(() => {
    const set = new Set<string>();
    uniqueProfList.forEach(p => p.turmas.forEach(t => set.add(t)));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' }));
  }, [uniqueProfList]);

  // Extract all distinct componentes (matérias) present across professionals
  const availableComponentes = useMemo(() => {
    const set = new Set<string>();
    uniqueProfList.forEach(p => p.componentesSet.forEach(c => {
      if (c) set.add(c);
    }));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' }));
  }, [uniqueProfList]);

  // Multi-select state sets
  const [selectedFuncoes, setSelectedFuncoes] = useState<Set<string>>(() => new Set(availableFuncoes));
  const [selectedRegimes, setSelectedRegimes] = useState<Set<string>>(() => new Set(['EFETIVO', 'TEMPORARIO', 'NAO_INFORMADO']));
  const [selectedEscolaridades, setSelectedEscolaridades] = useState<Set<string>>(() => new Set(['POS', 'SUPERIOR', 'MEDIO', 'FUNDAMENTAL', 'NAO_INFORMADO']));
  const [selectedTurmas, setSelectedTurmas] = useState<Set<string>>(() => new Set(availableTurmas));
  const [selectedComponentes, setSelectedComponentes] = useState<Set<string>>(() => new Set(availableComponentes));

  // Teacher Overrides State
  const [teacherOverrides, setTeacherOverrides] = useState<Record<string, TeacherSituacaoCategory>>(() => getStoredTeacherOverrides());
  const [showUnclassifiedModal, setShowUnclassifiedModal] = useState(false);

  const handleOverrideTeacher = (teacherName: string, category: TeacherSituacaoCategory) => {
    const updated = saveTeacherOverride(teacherName, category);
    setTeacherOverrides({ ...updated });
  };

  // Column Visibility State
  const [visibleColumns, setVisibleColumns] = useState<Record<string, boolean>>({
    id: true,
    nome: true,
    escola: true,
    funcao: true,
    turmas: true,
    componentes: true,
    escolaridade: true,
    situacaoFuncional: true,
  });

  const toggleColumnVisibility = (colKey: string) => {
    setVisibleColumns(prev => {
      const activeCount = Object.values(prev).filter(Boolean).length;
      if (prev[colKey] && activeCount <= 1) return prev; // Keep at least 1 column visible
      return { ...prev, [colKey]: !prev[colKey] };
    });
  };

  // Selected Professional for Individual Profile Modal ("Ficha do Profissional")
  const [selectedProfessional, setSelectedProfessional] = useState<ProfessionalEntry | null>(null);

  // Sync selected sets when available items change (e.g. switching school dataset)
  useEffect(() => {
    setSelectedFuncoes(new Set(availableFuncoes));
  }, [availableFuncoes]);

  useEffect(() => {
    setSelectedTurmas(new Set(availableTurmas));
  }, [availableTurmas]);

  useEffect(() => {
    setSelectedComponentes(new Set(availableComponentes));
  }, [availableComponentes]);

  // Multi-column sorting state
  const [sortRules, setSortRules] = useState<SortRule[]>([
    { field: 'nome', dir: 'asc' }
  ]);

  // Dropdown for Export
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [showGestoresModal, setShowGestoresModal] = useState(false);
  const [showStageMatrix, setShowStageMatrix] = useState(true);
  const [showStagePreferences, setShowStagePreferences] = useState(false);
  const { preferences: stagePrefs, updatePreferences: updateStagePrefs, resetPreferences: resetStagePrefs } = useTeacherStagePreferences();

  // Metrics calculation (Reflects active listingMode: 236 Por Escola vs 206 CPF Único)
  const uniqueCount = uniqueProfList.length;
  const bySchoolTotalCount = teachersSchoolEnrollmentsCount || bySchoolProfList.length;
  const cpfUnicoTotalCount = networkUniqueProfList.length;
  const totalVinculos = teachers.length;

  const docentesCount = uniqueProfList.filter(p => p.funcaoNormalizada === 'Docente').length;
  const apoioCount = uniqueProfList.filter(p => p.funcaoNormalizada === 'Profissional de Apoio').length;
  const auxiliaresCount = uniqueProfList.filter(p => p.funcaoNormalizada === 'Auxiliar / Assistente').length;
  const monitoresCount = uniqueProfList.filter(p => p.funcaoNormalizada === 'Monitor de Ativ. Complementar').length;

  const efetivosUnique = uniqueProfList.filter(p => getTeacherSituacaoCategory(p.primary, teacherOverrides) === 'concursado').length;
  const temporariosUnique = uniqueProfList.filter(p => getTeacherSituacaoCategory(p.primary, teacherOverrides) === 'temporario').length;
  const naoInformadosUnique = uniqueProfList.filter(p => getTeacherSituacaoCategory(p.primary, teacherOverrides) === 'nao_informado').length;

  // Qualification breakdown
  const posGraduadosCount = uniqueProfList.filter(p => parsePosGraduacao(p.primary.posGraduacao).length > 0).length;
  const superiorCount = uniqueProfList.filter(p => (p.primary.escolaridadeMax || '').toLowerCase().includes('superior')).length;
  const medioCount = uniqueProfList.filter(p => (p.primary.escolaridadeMax || '').toLowerCase().includes('médio') || (p.primary.escolaridadeMax || '').toLowerCase().includes('medio') || (p.primary.escolaridadeMax || '').toLowerCase().includes('magistério') || (p.primary.escolaridadeMax || '').toLowerCase().includes('magisterio')).length;
  const fundamentalCount = uniqueProfList.filter(p => (p.primary.escolaridadeMax || '').toLowerCase().includes('fundamental')).length;
  const naoInformadoEscCount = uniqueProfList.filter(p => {
    const escLower = (p.primary.escolaridadeMax || '').toLowerCase();
    const hasPos = parsePosGraduacao(p.primary.posGraduacao).length > 0;
    const isSup = escLower.includes('superior') || escLower.includes('licenciatura') || escLower.includes('bacharel') || escLower.includes('gradua');
    const isMed = escLower.includes('médio') || escLower.includes('medio') || escLower.includes('magistério') || escLower.includes('magisterio');
    const isFund = escLower.includes('fundamental');
    return !hasPos && !isSup && !isMed && !isFund;
  }).length;

  // Stage breakdown (counts professionals per stage according to active listingMode, inspecting turmaCompPairs links)
  const stageCounts = useMemo(() => {
    const map = new Map<string, Set<string>>();

    uniqueProfList.forEach((p, idx) => {
      const entryKey = `${p.schoolName}::${p.id}::${idx}`;
      p.allRecords.forEach(r => {
        const links = getTeacherClassLinks(r);
        if (links.length > 0) {
          links.forEach(lnk => {
            const stage = detectTeacherEtapaStage(lnk.etapaEnsino || r.etapaEnsino, lnk.turma || r.nomeTurma);
            if (stage) {
              if (!map.has(stage)) map.set(stage, new Set());
              map.get(stage)!.add(entryKey);
            }
          });
        } else {
          const stage = detectTeacherEtapaStage(r.etapaEnsino, r.nomeTurma);
          if (stage) {
            if (!map.has(stage)) map.set(stage, new Set());
            map.get(stage)!.add(entryKey);
          }
        }
      });
    });

    const standardOrder = ['Creche', 'Pré-Escola', 'Ed. Infantil', 'Fundamental I', 'Fundamental II', 'Multi / Fundamental', 'Ensino Fundamental', 'Ensino Médio', 'EJA', 'Ed. Especial', 'Ativ. Complementar'];

    const result: Array<{ stage: string; count: number }> = [];

    map.forEach((set, stage) => {
      if (set.size > 0) {
        result.push({ stage, count: set.size });
      }
    });

    result.sort((a, b) => {
      const idxA = standardOrder.indexOf(a.stage);
      const idxB = standardOrder.indexOf(b.stage);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return b.count - a.count;
    });

    return result;
  }, [uniqueProfList]);

  // Executive Stage Summary Matrix (Educação Infantil grouped + Creche/Pré-escola, Fund I, Fund II, EJA, etc.)
  const teacherStageSummary = useMemo(() => {
    const entries = uniqueProfList.map((p, idx) => ({
      entryKey: `${p.schoolName}::${p.id}::${idx}`,
      funcao: p.funcaoNormalizada,
      records: p.allRecords
    }));
    return buildTeacherStageSummaryFromEntries(entries, {
      mode: listingMode === 'cpf_unico' ? 'cpf_unico' : 'por_escola',
      preferences: stagePrefs
    });
  }, [uniqueProfList, listingMode, stagePrefs]);

  const stageTableModel = useMemo(
    () => buildTeacherStageTableModel(teacherStageSummary),
    [teacherStageSummary]
  );

  const stagePdfTableModel = useMemo(
    () => buildTeacherStageTableModel(teacherStageSummary, { pdfBulletPrefix: true }),
    [teacherStageSummary]
  );

  // Multi-select toggle helpers
  const toggleFuncaoFilter = (func: string) => {
    setSelectedFuncoes(prev => {
      const next = new Set(prev);
      if (next.has(func)) {
        if (next.size > 1) next.delete(func);
      } else {
        next.add(func);
      }
      return next;
    });
  };

  const toggleRegimeFilter = (regime: string) => {
    setSelectedRegimes(prev => {
      const next = new Set(prev);
      if (next.has(regime)) {
        if (next.size > 1) next.delete(regime);
      } else {
        next.add(regime);
      }
      return next;
    });
  };

  const toggleEscolaridadeFilter = (escKey: string) => {
    setSelectedEscolaridades(prev => {
      const next = new Set(prev);
      if (next.has(escKey)) {
        if (next.size > 1) next.delete(escKey);
      } else {
        next.add(escKey);
      }
      return next;
    });
  };

  const toggleTurmaFilter = (turmaName: string) => {
    setSelectedTurmas(prev => {
      const next = new Set(prev);
      if (next.has(turmaName)) {
        if (next.size > 1) next.delete(turmaName);
      } else {
        next.add(turmaName);
      }
      return next;
    });
  };

  const selectAllTurmas = () => setSelectedTurmas(new Set(availableTurmas));

  const toggleComponenteFilter = (compName: string) => {
    setSelectedComponentes(prev => {
      const next = new Set(prev);
      if (next.has(compName)) {
        if (next.size > 1) next.delete(compName);
      } else {
        next.add(compName);
      }
      return next;
    });
  };

  const selectAllComponentes = () => setSelectedComponentes(new Set(availableComponentes));

  // --- Filter Logic ---
  const filteredProfList = useMemo(() => {
    return uniqueProfList.filter(p => {
      const t = p.primary;

      // 1. Text Search
      if (search.trim()) {
        const q = search.toLowerCase().trim();
        const matchName = t.nome.toLowerCase().includes(q);
        const matchCpf = (p.cpf || '').toLowerCase().includes(q);
        const matchId = (p.id || '').toLowerCase().includes(q);
        const matchSchool = (p.schoolName || '').toLowerCase().includes(q) || p.schoolsList.some(s => s.toLowerCase().includes(q));
        const matchTurma = p.turmas.some(tm => tm.toLowerCase().includes(q));
        const matchFuncao = p.funcaoNormalizada.toLowerCase().includes(q);
        const matchComp = Array.from(p.componentesSet).some(c => String(c).toLowerCase().includes(q));
        if (!matchName && !matchCpf && !matchId && !matchSchool && !matchTurma && !matchFuncao && !matchComp) return false;
      }

      // 2. Multi-select Funções (Dynamic exact match)
      if (!selectedFuncoes.has(p.funcaoNormalizada)) return false;

      // 3. Multi-select Regimes
      const cat = getTeacherSituacaoCategory(t, teacherOverrides);
      if (cat === 'concursado' && !selectedRegimes.has('EFETIVO')) return false;
      if (cat === 'temporario' && !selectedRegimes.has('TEMPORARIO')) return false;
      if (cat === 'nao_informado' && !selectedRegimes.has('NAO_INFORMADO')) return false;

      // 4. Multi-select Escolaridade
      const escLower = (t.escolaridadeMax || '').toLowerCase();
      const hasPos = parsePosGraduacao(t.posGraduacao).length > 0;
      const isSuperior = escLower.includes('superior') || escLower.includes('licenciatura') || escLower.includes('bacharel') || escLower.includes('gradua');
      const isMedio = escLower.includes('médio') || escLower.includes('medio') || escLower.includes('magistério') || escLower.includes('magisterio');
      const isFundamental = escLower.includes('fundamental');
      const isNaoInformadoEsc = !hasPos && !isSuperior && !isMedio && !isFundamental;

      let matchesEsc = false;
      if (hasPos && selectedEscolaridades.has('POS')) matchesEsc = true;
      if (isSuperior && selectedEscolaridades.has('SUPERIOR')) matchesEsc = true;
      if (isMedio && selectedEscolaridades.has('MEDIO')) matchesEsc = true;
      if (isFundamental && selectedEscolaridades.has('FUNDAMENTAL')) matchesEsc = true;
      if (isNaoInformadoEsc && selectedEscolaridades.has('NAO_INFORMADO')) matchesEsc = true;

      if (!matchesEsc) return false;

      // 5. Multi-select Turmas (strict when narrowed)
      if (availableTurmas.length > 0 && selectedTurmas.size < availableTurmas.length) {
        if (p.turmas.length === 0 || !p.turmas.some(tm => selectedTurmas.has(tm))) return false;
      }

      // 6. Multi-select Disciplinas / Matérias (strict when narrowed)
      if (availableComponentes.length > 0 && selectedComponentes.size < availableComponentes.length) {
        if (p.componentesSet.size === 0 || !Array.from(p.componentesSet).some(c => selectedComponentes.has(c))) return false;
      }

      return true;
    });
  }, [uniqueProfList, search, selectedFuncoes, selectedRegimes, selectedEscolaridades, selectedTurmas, availableTurmas, selectedComponentes, availableComponentes, teacherOverrides]);

  // --- Multi-Column Sorting Logic ---
  const handleSortClick = (field: SortField) => {
    setSortRules(prev => {
      const existingIdx = prev.findIndex(r => r.field === field);
      if (existingIdx === -1) {
        return [...prev, { field, dir: 'asc' }];
      } else {
        const currentRule = prev[existingIdx];
        if (currentRule.dir === 'asc') {
          const next = [...prev];
          next[existingIdx] = { field, dir: 'desc' };
          return next;
        } else {
          if (prev.length > 1) {
            return prev.filter(r => r.field !== field);
          } else {
            return [{ field, dir: 'asc' }];
          }
        }
      }
    });
  };

  const sortedProfList = useMemo(() => {
    return [...filteredProfList].sort((a, b) => {
      for (const rule of sortRules) {
        if (rule.field === 'turmasCount') {
          const diff = a.turmas.length - b.turmas.length;
          if (diff !== 0) return rule.dir === 'asc' ? diff : -diff;
          continue;
        }

        let valA = '';
        let valB = '';

        if (rule.field === 'id') {
          valA = a.id;
          valB = b.id;
        } else if (rule.field === 'cpf') {
          valA = a.cpf;
          valB = b.cpf;
        } else if (rule.field === 'nome') {
          valA = a.primary.nome;
          valB = b.primary.nome;
        } else if (rule.field === 'escola') {
          valA = a.schoolName || '';
          valB = b.schoolName || '';
        } else if (rule.field === 'funcao') {
          valA = a.funcaoNormalizada;
          valB = b.funcaoNormalizada;
        } else if (rule.field === 'escolaridade') {
          valA = a.primary.escolaridadeMax || '';
          valB = b.primary.escolaridadeMax || '';
        } else if (rule.field === 'situacaoFuncional') {
          const catMap: Record<TeacherSituacaoCategory, string> = {
            concursado: 'Efetivo / Concursado',
            temporario: 'Contrato Temporário',
            nao_informado: 'Não Informado'
          };
          valA = catMap[getTeacherSituacaoCategory(a.primary, teacherOverrides)];
          valB = catMap[getTeacherSituacaoCategory(b.primary, teacherOverrides)];
        } else if (rule.field === 'componentes') {
          valA = Array.from(a.componentesSet).join(', ');
          valB = Array.from(b.componentesSet).join(', ');
        }

        const cmp = String(valA).localeCompare(String(valB), 'pt-BR', { numeric: true, sensitivity: 'base' });
        if (cmp !== 0) return rule.dir === 'asc' ? cmp : -cmp;
      }
      return 0;
    });
  }, [filteredProfList, sortRules, teacherOverrides]);

  const modeLabelSuffix = listingMode === 'por_escola'
    ? 'Critério Censo Por Escola (Em Sala)'
    : listingMode === 'compartilhados'
    ? 'Profissionais em 2+ Escolas da Rede'
    : 'CPFs Únicos na Rede';

  // --- Export Data Generator ---
  const getExportData = () => {
    return sortedProfList.map((p, idx) => ({
      Ordem: idx + 1,
      Escola_Unidade: p.schoolName || schoolName,
      Atua_Multiplas_Escolas: p.isMultiSchoolPerson ? `Sim (${p.schoolsList.length} escolas: ${p.schoolsList.join(' / ')})` : 'Não (1 escola)',
      ID_Censo: p.id,
      CPF: formatCPF(p.cpf),
      Nome: p.primary.nome,
      Funcao: p.funcaoNormalizada,
      TurmasAlocadas: p.turmas.join('; '),
      DisciplinasComponentes: formatTeacherComponentes(Array.from(p.componentesSet), p.primary.funcao),
      QtdTurmas: p.turmas.length,
      Escolaridade: p.primary.escolaridadeMax || 'Não informada',
      PosGraduacao: parsePosGraduacao(p.primary.posGraduacao).join('; ') || '--',
      SituacaoFuncional: p.primary.situacaoFuncional || ''
    }));
  };

  // CSV
  const handleExportCSV = () => {
    const data = getExportData();
    const csvStr = Papa.unparse(data, { delimiter: ';' });
    const blob = new Blob(['\ufeff' + csvStr], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `corpo_docente_${listingMode}_${schoolName.toLowerCase().replace(/\s+/g, '_')}_${year}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setShowExportMenu(false);
  };

  // Excel (.xlsx)
  const handleExportXLSX = () => {
    const data = getExportData();
    const worksheet = XLSX.utils.json_to_sheet(data);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Corpo Docente');
    
    const max_width = data.reduce((w, r) => {
      return {
        Ordem: 6,
        Escola_Unidade: Math.max(w.Escola_Unidade || 22, (r.Escola_Unidade || '').length),
        Atua_Multiplas_Escolas: Math.max(w.Atua_Multiplas_Escolas || 20, (r.Atua_Multiplas_Escolas || '').length),
        ID_Censo: Math.max(w.ID_Censo || 12, (r.ID_Censo || '').length),
        CPF: Math.max(w.CPF || 14, (r.CPF || '').length),
        Nome: Math.max(w.Nome || 24, (r.Nome || '').length),
        Funcao: Math.max(w.Funcao || 18, (r.Funcao || '').length),
        TurmasAlocadas: Math.max(w.TurmasAlocadas || 20, (r.TurmasAlocadas || '').length),
        DisciplinasComponentes: Math.max(w.DisciplinasComponentes || 25, (r.DisciplinasComponentes || '').length),
        QtdTurmas: 10,
        Escolaridade: Math.max(w.Escolaridade || 15, (r.Escolaridade || '').length),
        PosGraduacao: Math.max(w.PosGraduacao || 12, (r.PosGraduacao || '').length),
        SituacaoFuncional: Math.max(w.SituacaoFuncional || 18, (r.SituacaoFuncional || '').length)
      };
    }, {} as any);

    worksheet['!cols'] = Object.keys(max_width).map(k => ({ wch: Math.min(50, max_width[k] + 3) }));

    // Add Stage Summary sheet
    const makeSheetRowObj = (cells: string[]) => {
      const obj: Record<string, string | number> = {};
      stageTableModel.columns.forEach((col, cIdx) => {
        const val = cells[cIdx];
        const num = Number(val);
        obj[col.label] = cIdx > 0 && val !== '' && !val.endsWith('%') && !Number.isNaN(num) ? num : val;
      });
      return obj;
    };
    const stageSheetRows = stageTableModel.rows.map(r => makeSheetRowObj(r.cells));
    stageSheetRows.push(makeSheetRowObj(stageTableModel.footerCells));
    const stageWs = XLSX.utils.json_to_sheet(stageSheetRows);
    stageWs['!cols'] = stageTableModel.columns.map((_, cIdx) => ({ wch: cIdx === 0 ? 44 : 15 }));
    XLSX.utils.book_append_sheet(workbook, stageWs, 'Resumo por Etapa');

    XLSX.writeFile(workbook, `corpo_docente_${listingMode}_${schoolName.toLowerCase().replace(/\s+/g, '_')}_${year}.xlsx`);
    setShowExportMenu(false);
  };

  // Dedicated Stage Summary Excel export
  const handleExportStageSummaryXLSX = () => {
    const toRow = (cells: string[]) => {
      const obj: Record<string, string | number> = {};
      stageTableModel.columns.forEach((col, cIdx) => {
        const val = cells[cIdx];
        const num = Number(val);
        obj[col.label] = cIdx > 0 && val !== '' && !val.endsWith('%') && !Number.isNaN(num) ? num : val;
      });
      return obj;
    };
    const rows = stageTableModel.rows.map(r => toRow(r.cells));
    rows.push(toRow(stageTableModel.footerCells));

    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = stageTableModel.columns.map((_, cIdx) => ({ wch: cIdx === 0 ? 44 : 15 }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Profissionais por Etapa');
    XLSX.writeFile(wb, `quadro_profissionais_por_etapa_${listingMode}_${schoolName.toLowerCase().replace(/\s+/g, '_')}_${year}.xlsx`);
  };

  // Dedicated Stage Summary PDF export
  const handleExportStageSummaryPDF = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const fontName =
      headerConfig?.fontFamily === 'times'
        ? 'times'
        : headerConfig?.fontFamily === 'courier'
        ? 'courier'
        : 'helvetica';
    const customSchoolTitle = headerConfig?.line5?.trim() || schoolName;
    const orgHeader = [headerConfig?.line2, headerConfig?.line3].filter(Boolean).join(' • ');

    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, 210, 30, 'F');
    doc.setFont(fontName, 'bold');
    if (orgHeader) {
      doc.setFontSize(8);
      doc.setTextColor(203, 213, 225);
      doc.text(orgHeader.toUpperCase(), 14, 8.5);
    }
    doc.setFontSize(12.5);
    doc.setTextColor(255, 255, 255);
    doc.text('QUADRO-RESUMO: PROFISSIONAIS POR ETAPA DE ENSINO', 14, 16);
    doc.setFontSize(8.2);
    doc.setFont(fontName, 'normal');
    doc.setTextColor(203, 213, 225);
    doc.text(`${customSchoolTitle}  |  ${modeLabelSuffix}  |  Censo ${year}`, 14, 23.5);

    const bodyRows = stagePdfTableModel.rows.map(r => r.cells);
    bodyRows.push(stagePdfTableModel.footerCells);

    const colStyles: Record<number, any> = {};
    const extraCount = Math.max(1, stagePdfTableModel.columns.length - 1);
    const firstColW = Math.max(58, 182 - extraCount * 19);
    const otherColW = (182 - firstColW) / extraCount;
    stagePdfTableModel.columns.forEach((col, idx) => {
      if (idx === 0) {
        colStyles[idx] = { cellWidth: firstColW };
      } else {
        colStyles[idx] = {
          cellWidth: otherColW,
          halign: 'center',
          fontStyle: col.key === 'total' ? 'bold' : 'normal'
        };
      }
    });

    autoTable(doc, {
      startY: 37,
      head: [stagePdfTableModel.columns.map(c => c.label)],
      body: bodyRows,
      theme: 'grid',
      styles: { fontSize: 8.3, font: fontName, cellPadding: 2.5 },
      headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold', halign: 'center' },
      columnStyles: colStyles,
      didParseCell: (data) => {
        if (data.section === 'body') {
          const rIdx = data.row.index;
          if (rIdx === bodyRows.length - 1) {
            data.cell.styles.fillColor = [226, 232, 240];
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.textColor = [15, 23, 42];
          } else {
            const rowObj = stagePdfTableModel.rows[rIdx]?.meta;
            if (rowObj?.isGroupTotal) {
              data.cell.styles.fillColor = [239, 246, 255];
              data.cell.styles.fontStyle = 'bold';
            } else if (rowObj?.isSubRow) {
              data.cell.styles.textColor = [71, 85, 105];
              data.cell.styles.fontSize = 7.7;
            }
          }
        }
      },
      margin: { left: 14, right: 14, bottom: 20 }
    });

    const customFooter = (headerConfig?.footerText || '').trim();
    doc.setFont(fontName, 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(customFooter || `Quadro-Resumo por Etapa - ${customSchoolTitle} (${year})`, 14, 287);
    doc.text('Página 1 de 1', 196, 287, { align: 'right' });

    doc.save(`quadro_profissionais_por_etapa_${listingMode}_${schoolName.toLowerCase().replace(/\s+/g, '_')}_${year}.pdf`);
  };

  // --- PDF Exports ---

  // 1. Landscape Table PDF (Horizontal - Clean, formatted, includes Escola column)
  const handleExportLandscapePDF = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const fontName =
      headerConfig?.fontFamily === 'times'
        ? 'times'
        : headerConfig?.fontFamily === 'courier'
        ? 'courier'
        : 'helvetica';
    const customSchoolTitle = headerConfig?.line5?.trim() || schoolName;
    const orgHeader = [headerConfig?.line2, headerConfig?.line3].filter(Boolean).join(' • ');

    // Header Banner - Slate 900
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, 297, 26, 'F');

    doc.setFontSize(orgHeader ? 11.5 : 13);
    doc.setTextColor(255, 255, 255);
    doc.setFont(fontName, 'bold');
    if (orgHeader) {
      doc.setFontSize(8);
      doc.setTextColor(203, 213, 225);
      doc.text(orgHeader.toUpperCase(), 14, 7.5);
      doc.setFontSize(11.5);
      doc.setTextColor(255, 255, 255);
      doc.text(`RELATÓRIO DO CORPO DOCENTE E QUADRO DE PESSOAL (${modeLabelSuffix.toUpperCase()})`, 14, 14);
    } else {
      doc.text(`RELATÓRIO DO CORPO DOCENTE E QUADRO DE PESSOAL (${modeLabelSuffix.toUpperCase()})`, 14, 12);
    }

    doc.setFontSize(8.5);
    doc.setFont(fontName, 'normal');
    doc.setTextColor(203, 213, 225);
    doc.text(`${customSchoolTitle}  |  Ano Letivo: ${year}  |  Listados: ${sortedProfList.length}  |  Emissão: ${new Date().toLocaleDateString('pt-BR')}`, 14, 20.5);

    // Filtered qualification & role indicators over sortedProfList (matches exported rows)
    let fundCount = 0;
    let medCount = 0;
    let supCount = 0;
    let posCount = 0;
    let naoInfEscCount = 0;

    let pdfDocentes = 0;
    let pdfApoio = 0;
    let pdfAux = 0;
    let pdfMon = 0;
    let pdfEfetivos = 0;
    let pdfTemp = 0;

    sortedProfList.forEach(p => {
      if (p.funcaoNormalizada === 'Docente') pdfDocentes++;
      else if (p.funcaoNormalizada === 'Profissional de Apoio') pdfApoio++;
      else if (p.funcaoNormalizada === 'Auxiliar / Assistente') pdfAux++;
      else if (p.funcaoNormalizada === 'Monitor de Ativ. Complementar') pdfMon++;

      const sitCat = getTeacherSituacaoCategory(p.primary, teacherOverrides);
      if (sitCat === 'concursado') pdfEfetivos++;
      else if (sitCat === 'temporario') pdfTemp++;

      const posDegs = parsePosGraduacao(p.primary.posGraduacao);
      const esc = (p.primary.escolaridadeMax || '').toLowerCase();
      if (posDegs.length > 0 || esc.includes('pós') || esc.includes('pos') || esc.includes('mestre') || esc.includes('doutor') || esc.includes('especializa')) {
        posCount++;
      } else if (esc.includes('superior') || esc.includes('licenciatura') || esc.includes('bacharel') || esc.includes('gradua')) {
        supCount++;
      } else if (esc.includes('médio') || esc.includes('medio') || esc.includes('magistério') || esc.includes('magisterio')) {
        medCount++;
      } else if (esc.includes('fundamental')) {
        fundCount++;
      } else {
        naoInfEscCount++;
      }
    });

    const qualifParts: string[] = [];
    if (fundCount > 0) qualifParts.push(`${fundCount} Ensino Fundamental`);
    if (medCount > 0) qualifParts.push(`${medCount} Ensino Médio/Magistério`);
    if (supCount > 0) qualifParts.push(`${supCount} Ensino Superior`);
    if (posCount > 0) qualifParts.push(`${posCount} Pós-Graduação`);
    if (naoInfEscCount > 0) qualifParts.push(`${naoInfEscCount} Não Informada`);

    // Summary Indicators
    const indParts: string[] = [
      `Listados (${modeLabelSuffix}): ${sortedProfList.length}`,
      `Docentes: ${pdfDocentes}`
    ];
    if (pdfApoio > 0) indParts.push(`Apoio PCD: ${pdfApoio}`);
    if (pdfAux > 0) indParts.push(`Auxiliares: ${pdfAux}`);
    if (pdfMon > 0) indParts.push(`Monitores: ${pdfMon}`);
    if (pdfEfetivos > 0) indParts.push(`Efetivos: ${pdfEfetivos}`);
    if (pdfTemp > 0) indParts.push(`Temporários: ${pdfTemp}`);

    // Summary Box
    doc.setFillColor(241, 245, 249);
    doc.roundedRect(14, 30, 269, 16, 2, 2, 'F');

    doc.setFontSize(7.5);
    doc.setTextColor(30, 58, 138);
    doc.setFont(fontName, 'bold');
    doc.text(`INDICADORES:  ` + indParts.join('  |  '), 18, 36);

    doc.setFontSize(7.5);
    doc.setTextColor(51, 65, 85);
    doc.setFont(fontName, 'normal');
    doc.text(`QUALIFICAÇÃO:  ` + (qualifParts.length > 0 ? qualifParts.join('  |  ') : 'Não informada'), 18, 41.5);

    const tableData = sortedProfList.map((p, i) => [
      (i + 1).toString(),
      p.schoolName || schoolName,
      formatCPF(p.cpf),
      p.primary.nome + (p.isMultiSchoolPerson && listingMode !== 'cpf_unico' ? ` (${p.schoolOccurrenceLabel || '2+ escolas'})` : ''),
      p.funcaoNormalizada,
      p.turmas.join('; ') || 'Sem alocação',
      formatTeacherComponentes(Array.from(p.componentesSet), p.primary.funcao),
      p.primary.escolaridadeMax || 'Não informada',
      (p.primary.situacaoFuncional || 'Não informada').replace(/\//g, ' / ')
    ]);

    autoTable(doc, {
      startY: 50,
      head: [['#', 'Escola / Unidade', 'CPF', 'Nome do Profissional', 'Função / Cargo', 'Turmas', 'Disciplinas / Componentes', 'Escolaridade', 'Vínculo Funcional']],
      body: tableData,
      theme: 'grid',
      styles: {
        fontSize: 6.8,
        cellPadding: 1.6,
        overflow: 'linebreak',
        font: fontName
      },
      headStyles: {
        fillColor: [30, 58, 138],
        textColor: [255, 255, 255],
        fontSize: 7.2,
        fontStyle: 'bold',
        halign: 'left'
      },
      bodyStyles: {
        textColor: [51, 65, 85]
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252]
      },
      columnStyles: {
        0: { cellWidth: 7, halign: 'center' },
        1: { cellWidth: 38 },
        2: { cellWidth: 23 },
        3: { cellWidth: 44, fontStyle: 'bold' },
        4: { cellWidth: 25 },
        5: { cellWidth: 30 },
        6: { cellWidth: 38 },
        7: { cellWidth: 28 },
        8: { cellWidth: 34 }
      },
      margin: { left: 14, right: 14 }
    });

    // Page Numbers & Custom Footer
    const totalPages = (doc as any).internal.getNumberOfPages();
    const customFooter = (headerConfig?.footerText || '').trim();
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      doc.setFontSize(8);
      doc.setFont(fontName, 'normal');
      doc.setTextColor(148, 163, 184);
      doc.text(customFooter || `${customSchoolTitle} (${year}) • ${modeLabelSuffix}`, 14, 202);
      doc.text(`Página ${i} de ${totalPages}`, 283, 202, { align: 'right' });
    }

    doc.save(`relatorio_tabela_docentes_${listingMode}_${schoolName.toLowerCase().replace(/\s+/g, '_')}_${year}.pdf`);
    setShowExportMenu(false);
  };

  // 2. Executive Analytical PDF (Portrait A4 Vertical)
  const handleExportPortraitExecutivePDF = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const fontName =
      headerConfig?.fontFamily === 'times'
        ? 'times'
        : headerConfig?.fontFamily === 'courier'
        ? 'courier'
        : 'helvetica';
    const customSchoolTitle = headerConfig?.line5?.trim() || schoolName;
    const orgHeader = [headerConfig?.line2, headerConfig?.line3].filter(Boolean).join(' • ');

    // Executive Header Banner
    doc.setFillColor(15, 23, 42); // Slate 900
    doc.rect(0, 0, 210, 32, 'F');

    doc.setFont(fontName, 'bold');
    if (orgHeader) {
      doc.setFontSize(8);
      doc.setTextColor(203, 213, 225);
      doc.text(orgHeader.toUpperCase(), 14, 8.5);
    }
    doc.setFontSize(13);
    doc.setTextColor(255, 255, 255);
    doc.text(`RELATÓRIO GERENCIAL DO QUADRO DOCENTE`, 14, 16);

    doc.setFontSize(8.5);
    doc.setFont(fontName, 'normal');
    doc.setTextColor(203, 213, 225);
    doc.text(`${customSchoolTitle}  |  ${modeLabelSuffix}  |  Ano Letivo: ${year}`, 14, 24);

    // Filtered breakdown over sortedProfList (matches exported rows)
    let fundCount = 0;
    let medCount = 0;
    let supCount = 0;
    let posCount = 0;
    let naoInfEscCount = 0;

    let pdfDocentes = 0;
    let pdfApoio = 0;
    let pdfAux = 0;
    let pdfMon = 0;
    let pdfEfetivos = 0;
    let pdfTemp = 0;
    let pdfNaoInfSit = 0;

    sortedProfList.forEach(p => {
      if (p.funcaoNormalizada === 'Docente') pdfDocentes++;
      else if (p.funcaoNormalizada === 'Profissional de Apoio') pdfApoio++;
      else if (p.funcaoNormalizada === 'Auxiliar / Assistente') pdfAux++;
      else if (p.funcaoNormalizada === 'Monitor de Ativ. Complementar') pdfMon++;

      const sitCat = getTeacherSituacaoCategory(p.primary, teacherOverrides);
      if (sitCat === 'concursado') pdfEfetivos++;
      else if (sitCat === 'temporario') pdfTemp++;
      else pdfNaoInfSit++;

      const posDegs = parsePosGraduacao(p.primary.posGraduacao);
      const esc = (p.primary.escolaridadeMax || '').toLowerCase();
      if (posDegs.length > 0 || esc.includes('pós') || esc.includes('pos') || esc.includes('mestre') || esc.includes('doutor') || esc.includes('especializa')) {
        posCount++;
      } else if (esc.includes('superior') || esc.includes('licenciatura') || esc.includes('bacharel') || esc.includes('gradua')) {
        supCount++;
      } else if (esc.includes('médio') || esc.includes('medio') || esc.includes('magistério') || esc.includes('magisterio')) {
        medCount++;
      } else if (esc.includes('fundamental')) {
        fundCount++;
      } else {
        naoInfEscCount++;
      }
    });

    const qualifParts: string[] = [];
    if (fundCount > 0) qualifParts.push(`${fundCount} Ensino Fundamental`);
    if (medCount > 0) qualifParts.push(`${medCount} Ensino Médio/Magistério`);
    if (supCount > 0) qualifParts.push(`${supCount} Ensino Superior`);
    if (posCount > 0) qualifParts.push(`${posCount} Pós-Graduação`);
    if (naoInfEscCount > 0) qualifParts.push(`${naoInfEscCount} Não Informada`);

    const qualifText = `• Qualificação: ` + (qualifParts.length > 0 ? qualifParts.join('  |  ') : 'Não informada');

    const totalExported = sortedProfList.length || 1;
    const leftCol: string[] = [
      `• Listados (${modeLabelSuffix}): ${sortedProfList.length}`,
      `• Geral na Rede (Por Escola: ${bySchoolTotalCount} | CPFs Únicos: ${cpfUnicoTotalCount})`,
      `• Corpo Docente (Professores): ${pdfDocentes} (${Math.round((pdfDocentes / totalExported) * 100)}%)`
    ];
    if (pdfApoio > 0) {
      leftCol.push(`• Suporte e Apoio à Inclusão (PCD): ${pdfApoio}`);
    }

    const rightCol: string[] = [];
    if (pdfAux > 0) {
      rightCol.push(`• Auxiliares e Assistentes: ${pdfAux}`);
    }
    if (pdfMon > 0) {
      rightCol.push(`• Monitores Ativ. Complementar: ${pdfMon}`);
    }
    const vinculoItems: string[] = [];
    if (pdfEfetivos > 0) vinculoItems.push(`Efetivos: ${pdfEfetivos}`);
    if (pdfTemp > 0) vinculoItems.push(`Temporários: ${pdfTemp}`);
    if (pdfNaoInfSit > 0) vinculoItems.push(`A Definir: ${pdfNaoInfSit}`);
    if (vinculoItems.length > 0) {
      rightCol.push(`• Vínculo: ${vinculoItems.join(' | ')}`);
    }

    doc.setFillColor(241, 245, 249);
    doc.roundedRect(14, 36, 182, 36, 2, 2, 'F');

    doc.setFontSize(10);
    doc.setTextColor(30, 58, 138);
    doc.setFont(fontName, 'bold');
    doc.text('RESUMO EXECUTIVO E INDICADORES DE PESSOAL', 18, 43);

    doc.setFontSize(8.2);
    doc.setFont(fontName, 'normal');
    doc.setTextColor(51, 65, 85);

    let yLeft = 49;
    leftCol.forEach(line => {
      doc.text(line, 18, yLeft);
      yLeft += 4.5;
    });

    let yRight = 49;
    rightCol.forEach(line => {
      doc.text(line, 112, yRight);
      yRight += 4.5;
    });

    doc.text(qualifText, 18, Math.max(yLeft, yRight, 63));

    // Section 1.5: Quadro-Resumo por Etapa de Ensino
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.setFont(fontName, 'bold');
    doc.text('QUADRO-RESUMO DE PROFISSIONAIS POR ETAPA DE ENSINO', 14, 79);

    const stageExecBody = stagePdfTableModel.rows.map(r => r.cells);
    stageExecBody.push(stagePdfTableModel.footerCells);

    const execColStyles: Record<number, any> = {};
    const execExtraCount = Math.max(1, stagePdfTableModel.columns.length - 1);
    const execFirstColW = Math.max(58, 182 - execExtraCount * 19);
    const execOtherColW = (182 - execFirstColW) / execExtraCount;
    stagePdfTableModel.columns.forEach((col, idx) => {
      if (idx === 0) {
        execColStyles[idx] = { cellWidth: execFirstColW };
      } else {
        execColStyles[idx] = {
          cellWidth: execOtherColW,
          halign: 'center',
          fontStyle: col.key === 'total' ? 'bold' : 'normal'
        };
      }
    });

    autoTable(doc, {
      startY: 82.5,
      head: [stagePdfTableModel.columns.map(c => c.label)],
      body: stageExecBody,
      theme: 'grid',
      styles: { fontSize: 7.3, font: fontName, cellPadding: 1.6 },
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold', halign: 'center' },
      columnStyles: execColStyles,
      didParseCell: (data) => {
        if (data.section === 'body') {
          const rIdx = data.row.index;
          if (rIdx === stageExecBody.length - 1) {
            data.cell.styles.fillColor = [226, 232, 240];
            data.cell.styles.fontStyle = 'bold';
          } else if (stagePdfTableModel.rows[rIdx]?.meta.isGroupTotal) {
            data.cell.styles.fillColor = [239, 246, 255];
            data.cell.styles.fontStyle = 'bold';
          }
        }
      },
      margin: { left: 14, right: 14 }
    });

    const afterStageY = ((doc as any).lastAutoTable?.finalY || 120) + 8;

    // Section 2: Quadro - Disciplinas e Componentes por Docente
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.setFont(fontName, 'bold');
    doc.text('QUADRO DE DOCENTES E DISCIPLINAS MINISTRADAS', 14, afterStageY);

    const docentesOnly = sortedProfList.filter(p => p.funcaoNormalizada === 'Docente');
    const tableDataDocentes = docentesOnly.map((p, i) => [
      (i + 1).toString(),
      p.schoolName || schoolName,
      p.primary.nome,
      Array.from(p.componentesSet).join(', ') || 'Polivalente / Regência Geral',
      p.turmas.join('; ') || 'Sem turma',
      p.primary.escolaridadeMax || '-'
    ]);

    autoTable(doc, {
      startY: afterStageY + 4,
      head: [['#', 'Escola / Unidade', 'Nome do Professor(a)', 'Disciplinas / Componentes', 'Turmas Atendidas', 'Escolaridade']],
      body: tableDataDocentes.length > 0 ? tableDataDocentes : [['-', '-', 'Nenhum docente nos filtros atuais', '-', '-', '-']],
      theme: 'grid',
      styles: { fontSize: 7.5, font: fontName, cellPadding: 1.8, overflow: 'linebreak' },
      headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
      columnStyles: {
        0: { cellWidth: 8, halign: 'center' },
        1: { cellWidth: 36 },
        2: { cellWidth: 44, fontStyle: 'bold' },
        3: { cellWidth: 42 },
        4: { cellWidth: 30 },
        5: { cellWidth: 22 }
      },
      margin: { left: 14, right: 14 }
    });

    // Section 3: Quadro de Profissionais de Apoio e Auxiliares
    let nextY = (doc as any).lastAutoTable.finalY + 10;
    if (nextY > 240) {
      doc.addPage();
      nextY = 20;
    }

    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.setFont(fontName, 'bold');
    doc.text('QUADRO DE PROFISSIONAIS DE APOIO E AUXILIARES', 14, nextY);

    const apoioAuxOnly = sortedProfList.filter(p => p.funcaoNormalizada !== 'Docente');
    const tableDataApoio = apoioAuxOnly.map((p, i) => [
      (i + 1).toString(),
      p.schoolName || schoolName,
      p.primary.nome,
      p.funcaoNormalizada,
      p.turmas.join('; ') || 'Atendimento Geral / Escola',
      p.primary.situacaoFuncional || 'Não informada'
    ]);

    autoTable(doc, {
      startY: nextY + 4,
      head: [['#', 'Escola / Unidade', 'Nome do Profissional', 'Função / Atuação', 'Turmas de Acompanhamento', 'Situação Funcional']],
      body: tableDataApoio.length > 0 ? tableDataApoio : [['-', '-', 'Nenhum registrado nos filtros atuais', '-', '-', '-']],
      theme: 'grid',
      styles: { fontSize: 7.5, font: fontName, cellPadding: 1.8, overflow: 'linebreak' },
      headStyles: { fillColor: [109, 40, 217], textColor: 255, fontStyle: 'bold' }, // Purple
      columnStyles: {
        0: { cellWidth: 8, halign: 'center' },
        1: { cellWidth: 38 },
        2: { cellWidth: 46, fontStyle: 'bold' },
        3: { cellWidth: 32 },
        4: { cellWidth: 32 },
        5: { cellWidth: 26 }
      },
      margin: { left: 14, right: 14 }
    });

    // Page Numbers and Custom Footer
    const totalPages = (doc as any).internal.getNumberOfPages();
    const customFooter = (headerConfig?.footerText || '').trim();
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      doc.setFontSize(8);
      doc.setFont(fontName, 'normal');
      doc.setTextColor(148, 163, 184);
      doc.text(customFooter || `Relatório Gerencial - ${customSchoolTitle} (${year}) - ${modeLabelSuffix}`, 14, 287);
      doc.text(`Página ${i} de ${totalPages}`, 196, 287, { align: 'right' });
    }

    doc.save(`relatorio_gerencial_docentes_${listingMode}_${schoolName.toLowerCase().replace(/\s+/g, '_')}_${year}.pdf`);
    setShowExportMenu(false);
  };

  // Helper function to render a single teacher's profile sheet on a jsPDF instance
  const renderTeacherProfileOnDoc = (
    doc: jsPDF, 
    p: ProfessionalEntry,
    startOnNewPage: boolean = false
  ) => {
    if (startOnNewPage) {
      doc.addPage();
    }

    const fontName =
      headerConfig?.fontFamily === 'times'
        ? 'times'
        : headerConfig?.fontFamily === 'courier'
        ? 'courier'
        : 'helvetica';
    const t = p.primary;
    const profSchoolHeader = p.schoolName && !p.schoolName.toUpperCase().startsWith('REDE MUNICIPAL')
      ? p.schoolName
      : (headerConfig?.line5?.trim() || schoolName);

    // Header Banner
    doc.setFillColor(30, 58, 138);
    doc.rect(0, 0, 210, 28, 'F');

    doc.setFontSize(15);
    doc.setTextColor(255, 255, 255);
    doc.setFont(fontName, 'bold');
    doc.text('FICHA INDIVIDUAL DO PROFISSIONAL', 14, 14);

    doc.setFontSize(9);
    doc.setFont(fontName, 'normal');
    doc.text(`${profSchoolHeader}  |  Ano Letivo: ${year}`, 14, 21);

    // Personal Header Info (Name, CPF, ID Censo, Função)
    doc.setFontSize(13);
    doc.setTextColor(15, 23, 42);
    doc.setFont(fontName, 'bold');
    doc.text(t.nome, 14, 38);

    doc.setFontSize(9);
    doc.setFont(fontName, 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(`CPF: ${formatCPF(p.cpf)}   |   ID Censo: ${p.id}   |   Função: ${p.funcaoNormalizada}`, 14, 44);

    const posDegs = parsePosGraduacao(t.posGraduacao);

    // Table 1: Non-redundant essential details
    const bodyRows: [string, string][] = [
      ['Unidade Escolar de Atuação', p.schoolName || schoolName],
      ['Função/Cargo', t.funcao || p.funcaoNormalizada],
      ['Situação Funcional', t.situacaoFuncional || 'Não informada'],
      ['Escolaridade', t.escolaridadeMax || 'Não informada'],
    ];

    if (p.isMultiSchoolPerson) {
      bodyRows.push(['Escolas na Rede Municipal', `${p.schoolsList.length} unidades (${p.schoolsList.join(' • ')})`]);
    }

    if (posDegs.length > 0) {
      bodyRows.push(['Pós-Graduação / Titulação', posDegs.join(', ')]);
    }

    bodyRows.push(
      ['Total de Turmas', `${p.turmas.length} turma(s)`],
      ['Disciplinas / Componentes', formatTeacherComponentes(Array.from(p.componentesSet), t.funcao)]
    );

    autoTable(doc, {
      startY: 50,
      head: [['Dado Cadastral / Especificação', 'Informação Registrada']],
      body: bodyRows,
      theme: 'striped',
      styles: { fontSize: 8.5, font: fontName, cellPadding: 2.5, overflow: 'linebreak' },
      headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
      columnStyles: {
        0: { cellWidth: 62, fontStyle: 'bold' },
        1: { cellWidth: 120 }
      },
      margin: { left: 14, right: 14 }
    });

    const finalY1 = (doc as any).lastAutoTable.finalY + 8;
    doc.setFontSize(11);
    doc.setFont(fontName, 'bold');
    doc.setTextColor(30, 58, 138);
    doc.text('Alocações de Turmas e Disciplinas no Censo Escolar', 14, finalY1);

    // Sorted Turmas in Numerical PT-BR Order
    const sortedRecords = [...p.allRecords].sort((a, b) => 
      (a.nomeTurma || '').localeCompare(b.nomeTurma || '', 'pt-BR', { numeric: true, sensitivity: 'base' })
    );

    const turmasData = sortedRecords.map((r, i) => [
      (i + 1).toString(),
      r.schoolName || p.schoolName || schoolName,
      extractCleanTurmaList([r.nomeTurma]).join('; ') || 'Sem turma',
      (r.componentesCurriculares || []).join(', ') || '--',
      r.funcao || p.funcaoNormalizada
    ]);

    autoTable(doc, {
      startY: finalY1 + 4,
      head: [['#', 'Escola / Unidade', 'Turma / Ano', 'Disciplinas / Componentes', 'Função na Turma']],
      body: turmasData,
      theme: 'grid',
      styles: { fontSize: 8, font: fontName, cellPadding: 2, overflow: 'linebreak' },
      headStyles: { fillColor: [71, 85, 105], textColor: 255, fontStyle: 'bold' },
      columnStyles: {
        0: { cellWidth: 8, halign: 'center' },
        1: { cellWidth: 44 },
        2: { cellWidth: 34, fontStyle: 'bold' },
        3: { cellWidth: 58 },
        4: { cellWidth: 38 }
      },
      margin: { left: 14, right: 14 }
    });
  };

  // 3. Single Teacher Individual Profile PDF ("Ficha do Profissional")
  const handleExportTeacherProfilePDF = (p: ProfessionalEntry) => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    
    renderTeacherProfileOnDoc(doc, p, false);

    const profSchoolHeader = p.schoolName && !p.schoolName.toUpperCase().startsWith('REDE MUNICIPAL')
      ? p.schoolName
      : (headerConfig?.line5?.trim() || schoolName);

    const customFooter = (headerConfig?.footerText || '').trim();
    const totalPages = (doc as any).internal.getNumberOfPages();
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      doc.setFontSize(8);
      doc.setTextColor(148, 163, 184);
      doc.text(customFooter || `Ficha Individual do Profissional - ${profSchoolHeader} (${year})`, 14, 287);
      doc.text(`Página ${i} de ${totalPages}`, 196, 287, { align: 'right' });
    }

    doc.save(`ficha_profissional_${p.primary.nome.toLowerCase().replace(/\s+/g, '_')}_${year}.pdf`);
  };

  // 4. Bulk Export All Teachers Profiles PDF
  const handleExportAllTeacherProfilesPDF = () => {
    if (sortedProfList.length === 0) return;

    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

    sortedProfList.forEach((p, index) => {
      renderTeacherProfileOnDoc(doc, p, index > 0);
    });

    const customFooter = (headerConfig?.footerText || '').trim();
    const totalPages = (doc as any).internal.getNumberOfPages();
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      doc.setFontSize(8);
      doc.setTextColor(148, 163, 184);
      doc.text(customFooter || `Fichas de Profissionais - ${schoolName} (${year})`, 14, 287);
      doc.text(`Página ${i} de ${totalPages}`, 196, 287, { align: 'right' });
    }

    doc.save(`fichas_profissionais_todas_${listingMode}_${schoolName.toLowerCase().replace(/\s+/g, '_')}_${year}.pdf`);
    setShowExportMenu(false);
  };

  return (
    <div className="space-y-5">

      {/* CRITÉRIO DE VISUALIZAÇÃO E RELATÓRIOS BAR (236 POR ESCOLA vs 206 CPF ÚNICO) */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 text-white rounded-2xl p-4 shadow-md border border-slate-700/80 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center space-x-2">
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[10px] font-black uppercase tracking-wider">
              Modo de Contagem, Lista e Exportação
            </span>
            <span className="text-xs text-slate-300 font-semibold">
              Relação de Profissionais Escolares em Sala de Aula (Educacenso)
            </span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            {listingMode === 'por_escola' ? (
              <>
                Exibindo <strong className="text-white font-black">{bySchoolProfList.length} profissionais em sala (Por Escola)</strong>: cada profissional é listado uma vez em cada escola onde atua ({docentesCount} Docentes, {apoioCount} Apoio PCD, {auxiliaresCount} Auxiliares{monitoresCount > 0 ? `, ${monitoresCount} Monitores` : ''}).
              </>
            ) : listingMode === 'compartilhados' ? (
              <>
                Exibindo <strong className="text-amber-300 font-black">{sharedProfList.length} vínculos escolares ({sharedUniquePeopleCount} pessoas)</strong> que atuam em <strong>2 ou mais escolas da rede</strong> — é exatamente essa diferença ({bySchoolProfList.length} − {networkUniqueProfList.length} = {bySchoolProfList.length - networkUniqueProfList.length}) entre a soma por escola e os CPFs únicos.
              </>
            ) : (
              <>
                Exibindo <strong className="text-sky-300 font-black">{networkUniqueProfList.length} CPFs únicos na rede</strong>: cada pessoa aparece em uma única linha consolidando todas as escolas onde trabalha ({docentesCount} Docentes, {apoioCount} Apoio PCD, {auxiliaresCount} Auxiliares{monitoresCount > 0 ? `, ${monitoresCount} Monitores` : ''}).
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 w-full lg:w-auto">
          <button
            type="button"
            onClick={() => setListingMode('por_escola')}
            className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all flex items-center space-x-2 cursor-pointer border ${
              listingMode === 'por_escola'
                ? 'bg-emerald-500 text-slate-950 border-emerald-400 shadow-lg shadow-emerald-950/50'
                : 'bg-slate-800/90 text-slate-200 border-slate-600 hover:bg-slate-700'
            }`}
          >
            <Building className="w-4 h-4 shrink-0" />
            <div className="text-left">
              <div>Por Escola (Censo): {bySchoolProfList.length}</div>
              <div className={`text-[10px] font-semibold ${listingMode === 'por_escola' ? 'text-slate-900' : 'text-slate-400'}`}>
                Soma das escolas (com repetição entre unidades)
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setListingMode('cpf_unico')}
            className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all flex items-center space-x-2 cursor-pointer border ${
              listingMode === 'cpf_unico'
                ? 'bg-sky-400 text-slate-950 border-sky-300 shadow-lg shadow-sky-950/50'
                : 'bg-slate-800/90 text-slate-200 border-slate-600 hover:bg-slate-700'
            }`}
          >
            <Users className="w-4 h-4 shrink-0" />
            <div className="text-left">
              <div>CPF Único na Rede: {networkUniqueProfList.length}</div>
              <div className={`text-[10px] font-semibold ${listingMode === 'cpf_unico' ? 'text-slate-900' : 'text-slate-400'}`}>
                Sem repetir pessoa na rede
              </div>
            </div>
          </button>

          {hasMultipleSchoolsDifference && (
            <button
              type="button"
              onClick={() => setListingMode('compartilhados')}
              className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all flex items-center space-x-2 cursor-pointer border ${
                listingMode === 'compartilhados'
                  ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-lg shadow-amber-950/50'
                  : 'bg-slate-800/90 text-amber-200 border-amber-500/40 hover:bg-slate-700'
              }`}
              title="Ver apenas os profissionais que trabalham em 2 ou mais escolas da rede"
            >
              <Layers className="w-4 h-4 shrink-0" />
              <div className="text-left">
                <div>Em 2+ Escolas ({sharedProfList.length})</div>
                <div className={`text-[10px] font-semibold ${listingMode === 'compartilhados' ? 'text-slate-900' : 'text-amber-300/80'}`}>
                  {sharedUniquePeopleCount} pessoas (+{bySchoolProfList.length - networkUniqueProfList.length} vínculos)
                </div>
              </div>
            </button>
          )}
        </div>
      </div>
      
      {/* 2-ROW KPI CARDS GRID */}
      <div className="space-y-3">
        
        {/* ROW 1 */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          
          {/* Card 1: Unique Professionals */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 text-slate-800 shadow-xs flex items-center justify-between">
            <div>
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                Corpo Docente ({listingMode === 'por_escola' ? 'Por Escola' : listingMode === 'compartilhados' ? '2+ Escolas' : 'CPF Único'})
              </span>
              <div className="mt-1 flex items-baseline space-x-1.5">
                <span className="text-2.5xl font-black text-slate-900">{uniqueCount}</span>
                <span className="text-xs font-bold text-emerald-700">
                  {listingMode === 'por_escola' ? 'em sala (Por Escola)' : listingMode === 'compartilhados' ? 'vínculos em 2+ escolas' : 'CPFs Únicos'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                <button
                  type="button"
                  onClick={() => setListingMode('por_escola')}
                  className={`px-2 py-0.5 rounded text-[10px] font-extrabold border transition cursor-pointer ${
                    listingMode === 'por_escola'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                  }`}
                >
                  {bySchoolProfList.length} em sala (Por Escola)
                </button>
                <button
                  type="button"
                  onClick={() => setListingMode('cpf_unico')}
                  className={`px-2 py-0.5 rounded text-[10px] font-extrabold border transition cursor-pointer ${
                    listingMode === 'cpf_unico'
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                  }`}
                >
                  {networkUniqueProfList.length} CPFs Únicos
                </button>
              </div>
            </div>
            <div className="p-3 bg-emerald-50 text-emerald-600 rounded-2xl border border-emerald-100 shrink-0">
              <UserCheck className="w-6 h-6" />
            </div>
          </div>

          {/* Card 2: Qualification & Titulação */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 text-slate-800 shadow-xs flex items-center justify-between">
            <div className="space-y-1">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Escolaridade & Titulação</span>
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <span className="px-2.5 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 font-bold text-[11px]">
                  {superiorCount} Superior
                </span>
                <span className="px-2.5 py-0.5 rounded bg-purple-50 text-purple-800 border border-purple-200 font-bold text-[11px]">
                  {posGraduadosCount} Pós-Graduados
                </span>
                <span className="px-2.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 font-semibold text-[11px]">
                  {medioCount} Ens. Médio
                </span>
                {fundamentalCount > 0 && (
                  <span className="px-2.5 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-300 font-extrabold text-[11px] animate-pulse flex items-center space-x-1">
                    <AlertTriangle className="w-3 h-3 text-rose-600" />
                    <span>{fundamentalCount} Ens. Fundamental</span>
                  </span>
                )}
              </div>
            </div>
            <div className="p-3 bg-purple-50 text-purple-600 rounded-2xl border border-purple-100 shrink-0 ml-2">
              <Award className="w-6 h-6" />
            </div>
          </div>

          {/* Card 3: Atuação por Etapa de Ensino */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 text-slate-800 shadow-xs flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Profissionais por Etapa</span>
              <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl border border-indigo-100 shrink-0">
                <School className="w-5 h-5" />
              </div>
            </div>

            <div className="mt-2.5 flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pr-0.5">
              {stageCounts.length > 0 ? (
                stageCounts.map(({ stage, count }) => (
                  <span 
                    key={stage} 
                    className="px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200/90 text-slate-800 font-bold text-xs flex items-center space-x-1.5 shadow-2xs"
                  >
                    <span className="text-slate-600 font-medium">{stage}:</span>
                    <span className="text-indigo-700 font-black">{count}</span>
                  </span>
                ))
              ) : (
                <span className="text-xs text-slate-400 italic">Nenhuma etapa especificada</span>
              )}
            </div>
          </div>

        </div>

        {/* ROW 2 */}
        <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          
          {/* Card 3: Docentes / Professores */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 text-slate-800 shadow-xs flex items-center justify-between">
            <div>
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Docentes / Professores</span>
              <p className="text-2xl font-black text-slate-900 mt-1">{docentesCount}</p>
            </div>
            <div className="p-2.5 bg-blue-50 text-blue-600 rounded-xl border border-blue-100 shrink-0">
              <GraduationCap className="w-5 h-5" />
            </div>
          </div>

          {/* Card 4: Support Staff PCD */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 text-slate-800 shadow-xs flex items-center justify-between">
            <div>
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Profissionais de Apoio (PCD)</span>
              <p className="text-2xl font-black text-purple-700 mt-1">{apoioCount}</p>
            </div>
            <div className="p-2.5 bg-purple-50 text-purple-600 rounded-xl border border-purple-100 shrink-0">
              <HeartHandshake className="w-5 h-5" />
            </div>
          </div>

          {/* Card 5: Auxiliaries & Assistants */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 text-slate-800 shadow-xs flex items-center justify-between">
            <div>
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                Auxiliares / Assistentes{monitoresCount > 0 ? ' / Monit.' : ''}
              </span>
              <p className="text-2xl font-black text-sky-700 mt-1">
                {auxiliaresCount + monitoresCount}
                {monitoresCount > 0 && (
                  <span className="text-xs font-bold text-slate-500 ml-1.5">
                    ({auxiliaresCount} Aux. + {monitoresCount} Monit.)
                  </span>
                )}
              </p>
            </div>
            <div className="p-2.5 bg-sky-50 text-sky-600 rounded-xl border border-sky-100 shrink-0">
              <UserCheck className="w-5 h-5" />
            </div>
          </div>

          {/* Card 6: Efetivos vs Temporários vs Não Informados */}
          <div 
            onClick={() => naoInformadosUnique > 0 && setShowUnclassifiedModal(true)}
            className={`bg-white border border-slate-200 rounded-2xl p-4 text-slate-800 shadow-xs flex items-center justify-between transition-all ${
              naoInformadosUnique > 0 ? 'hover:border-purple-300 hover:bg-purple-50/30 cursor-pointer' : ''
            }`}
            title={naoInformadosUnique > 0 ? "Clique para revisar os profissionais sem situação funcional informada" : undefined}
          >
            <div>
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wide flex items-center gap-1">
                <span>Situação Funcional</span>
                {naoInformadosUnique > 0 && <span className="w-2 h-2 rounded-full bg-purple-500 animate-pulse"></span>}
              </span>
              <div className="mt-1 flex flex-wrap items-baseline gap-1.5 text-xs">
                <span className="font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">{efetivosUnique} Efet.</span>
                <span className="font-extrabold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">{temporariosUnique} Temp.</span>
                {naoInformadosUnique > 0 && (
                  <span className="font-extrabold text-purple-900 bg-purple-100 border border-purple-300 px-1.5 py-0.5 rounded flex items-center space-x-1">
                    <HelpCircle className="w-3 h-3 text-purple-600" />
                    <span>{naoInformadosUnique} A Definir</span>
                  </span>
                )}
              </div>
            </div>
            <div className="p-2.5 bg-amber-50 text-amber-600 rounded-xl border border-amber-100 shrink-0 ml-1">
              <Briefcase className="w-5 h-5" />
            </div>
          </div>

        </div>

      </div>

      {/* EXECUTIVE STAGE BREAKDOWN PANEL (Educação Infantil, Fundamental I, Fundamental II, EJA, etc.) */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
        <div className="px-4 py-3 bg-slate-50/90 border-b border-slate-200 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 bg-indigo-100 text-indigo-700 rounded-xl border border-indigo-200 shrink-0">
              <Layers className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-xs sm:text-sm font-black text-slate-900 flex flex-wrap items-center gap-2">
                <span>Quadro-Resumo: Profissionais por Etapa de Ensino</span>
                <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-extrabold">
                  {modeLabelSuffix}
                </span>
              </h3>
              <p className="text-[11px] text-slate-500 font-medium">
                Detalhamento quantitativo consolidado por etapa (Educação Infantil, Fundamental I e II, EJA, Educação Especial e Complementar).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto justify-end">
            <button
              type="button"
              onClick={() => setShowStagePreferences(!showStagePreferences)}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold transition flex items-center space-x-1.5 cursor-pointer border ${
                showStagePreferences
                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                  : 'bg-white text-indigo-800 border-indigo-200 hover:bg-indigo-50'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Personalizar Regras e Hierarquia</span>
            </button>

            <button
              type="button"
              onClick={handleExportStageSummaryXLSX}
              className="px-2.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-[11px] font-bold transition flex items-center space-x-1 cursor-pointer shadow-2xs"
              title="Exportar Quadro-Resumo por Etapa para Excel (.xlsx)"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Excel</span>
            </button>

            <button
              type="button"
              onClick={handleExportStageSummaryPDF}
              className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-[11px] font-bold transition flex items-center space-x-1 cursor-pointer shadow-2xs"
              title="Exportar Quadro-Resumo por Etapa em PDF"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>

            <button
              type="button"
              onClick={() => setShowStageMatrix(!showStageMatrix)}
              className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 rounded-lg transition cursor-pointer"
              title={showStageMatrix ? 'Recolher quadro' : 'Expandir quadro'}
            >
              {showStageMatrix ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {showStagePreferences && (
          <div className="p-4 border-b border-slate-200 bg-slate-50/60">
            <TeacherStagePreferencesPanel
              preferences={stagePrefs}
              onChange={updateStagePrefs}
              onReset={resetStagePrefs}
              onCriterionChange={(criterion) => {
                if (criterion === 'cpf_unico' || criterion === 'por_escola') {
                  setListingMode(criterion);
                }
              }}
            />
          </div>
        )}

        {showStageMatrix && (
          <div className="p-4">
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-900 text-white text-[11px] uppercase tracking-wider font-extrabold">
                    {stageTableModel.columns.map((col, cIdx) => (
                      <th
                        key={col.key}
                        className={cIdx === 0 ? 'py-2.5 px-3.5' : 'py-2.5 px-3 text-center'}
                      >
                        {col.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {stageTableModel.rows.map(({ meta: row, cells }) => (
                    <tr
                      key={row.id}
                      className={
                        row.isGroupTotal
                          ? 'bg-indigo-50/70 font-extrabold text-slate-900'
                          : row.isSubRow
                          ? 'bg-slate-50/40 text-slate-600'
                          : 'hover:bg-slate-50 text-slate-800'
                      }
                    >
                      {cells.map((cell, cIdx) => {
                        const colKey = stageTableModel.columns[cIdx].key;
                        if (cIdx === 0) {
                          return (
                            <td
                              key={colKey}
                              className={`py-2 px-3.5 ${row.isSubRow ? 'pl-7 text-[11px] font-semibold' : 'font-bold'}`}
                            >
                              {cell}
                            </td>
                          );
                        }
                        if (colKey === 'total') {
                          return (
                            <td key={colKey} className="py-2 px-3 text-center">
                              <span
                                className={`inline-flex items-center justify-center min-w-[2rem] px-2 py-0.5 rounded-md font-black ${
                                  row.total > 0
                                    ? row.isGroupTotal
                                      ? 'bg-indigo-600 text-white'
                                      : 'bg-slate-100 text-slate-900'
                                    : 'text-slate-400 font-semibold'
                                }`}
                              >
                                {cell}
                              </span>
                            </td>
                          );
                        }
                        return (
                          <td
                            key={colKey}
                            className={`py-2 px-3 text-center font-semibold ${
                              colKey === 'docentes'
                                ? 'text-blue-800'
                                : colKey === 'auxiliares'
                                ? 'text-sky-800'
                                : colKey === 'apoio'
                                ? 'text-purple-800'
                                : colKey === 'monitores'
                                ? 'text-amber-800'
                                : colKey === 'pct'
                                ? 'font-mono text-[11px] text-slate-600 font-bold'
                                : 'text-slate-700'
                            }`}
                          >
                            {cell}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                  <tr className="bg-slate-200/80 border-t-2 border-slate-300 font-black text-slate-900">
                    {stageTableModel.footerCells.map((cell, cIdx) => (
                      <td
                        key={stageTableModel.columns[cIdx].key}
                        className={
                          cIdx === 0
                            ? 'py-2.5 px-3.5 uppercase text-[11px]'
                            : 'py-2.5 px-3 text-center text-xs'
                        }
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* ALERT BANNER FOR UNCLASSIFIED PROFESSIONALS */}
      {naoInformadosUnique > 0 && (
        <div 
          onClick={() => setShowUnclassifiedModal(true)}
          className="bg-amber-50 hover:bg-amber-100/90 border border-amber-300/90 rounded-2xl p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 cursor-pointer transition-all shadow-2xs group"
        >
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-amber-500 text-white rounded-xl font-bold shrink-0 shadow-xs">
              <AlertTriangle className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <p className="text-xs font-black text-amber-950 flex items-center space-x-2">
                <span>{naoInformadosUnique} profissional(is) sem situação funcional ou cargo confirmado</span>
                <span className="bg-amber-200 text-amber-900 text-[10px] px-2 py-0.5 rounded-full font-extrabold border border-amber-300">Revisão Pendente</span>
              </p>
              <p className="text-[11px] text-amber-800 font-medium mt-0.5">
                Geralmente são Profissionais de Apoio ou Auxiliares do Censo. Clique para visualizar e definir se são Efetivos ou Contratados.
              </p>
            </div>
          </div>
          <button 
            onClick={(e) => {
              e.stopPropagation();
              setShowUnclassifiedModal(true);
            }}
            className="bg-amber-700 group-hover:bg-amber-800 text-white text-xs font-black px-3.5 py-2 rounded-xl shadow-xs transition-colors shrink-0 cursor-pointer flex items-center space-x-1.5"
          >
            <span>Revisar & Classificar</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* FILTERS & MULTI-SELECT BADGES BAR */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 text-slate-800 shadow-xs space-y-3.5">
        
        {/* Top Controls: Search + Mode Toggle + Export */}
        <div className="flex flex-col lg:flex-row items-center justify-between gap-3">
          
          <div className="relative w-full lg:w-80">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Buscar por nome, escola, CPF, ID Censo, matéria ou turma..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-blue-500 font-medium placeholder:text-slate-400"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 w-full lg:w-auto justify-end">
            {/* Botão rápido de modo também ao lado dos relatórios/exportação */}
            <div className="inline-flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => setListingMode('por_escola')}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold transition-all cursor-pointer ${
                  listingMode === 'por_escola'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-700 hover:bg-white'
                }`}
                title="Mostrar 1 registro por escola (236 em sala no Censo)"
              >
                Por Escola ({bySchoolProfList.length})
              </button>
              <button
                type="button"
                onClick={() => setListingMode('cpf_unico')}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold transition-all cursor-pointer ${
                  listingMode === 'cpf_unico'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-700 hover:bg-white'
                }`}
                title="Mostrar 1 registro por profissional (CPF Único)"
              >
                CPF Único ({networkUniqueProfList.length})
              </button>
              {hasMultipleSchoolsDifference && (
                <button
                  type="button"
                  onClick={() => setListingMode('compartilhados')}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold transition-all cursor-pointer ${
                    listingMode === 'compartilhados'
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                  title="Mostrar apenas vínculos compartilhados em 2 ou mais escolas"
                >
                  2+ Escolas ({sharedProfList.length})
                </button>
              )}
            </div>

            <button
              onClick={() => setShowReportModal(true)}
              className="flex-1 sm:flex-none flex items-center justify-center space-x-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all shadow-md cursor-pointer border border-blue-500"
            >
              <Briefcase className="w-4 h-4 text-blue-200" />
              <span>Gerar Relatório de Profissionais ({sortedProfList.length})</span>
            </button>

            <div className="relative shrink-0 flex-1 sm:flex-none">
              <button
                onClick={() => setShowExportMenu(!showExportMenu)}
                className="w-full sm:w-auto flex items-center justify-center space-x-1.5 px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-semibold transition-colors shadow-xs cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Exportar Lista Atual ({sortedProfList.length})</span>
              </button>

              {showExportMenu && (
                <div className="absolute right-0 mt-2 w-72 bg-white border border-slate-200 rounded-xl shadow-xl z-30 py-1.5 text-xs space-y-0.5">
                  <div className="px-3 py-1.5 bg-slate-100 text-[10px] font-extrabold text-slate-600 uppercase tracking-wider border-b border-slate-200">
                    Modo Ativo: {modeLabelSuffix} ({sortedProfList.length})
                  </div>
                  <button
                    onClick={() => {
                      setShowReportModal(true);
                      setShowExportMenu(false);
                    }}
                    className="w-full text-left px-3 py-2 hover:bg-blue-50 flex items-center space-x-2 text-blue-900 font-bold bg-blue-50/50 cursor-pointer"
                  >
                    <Briefcase className="w-4 h-4 text-blue-600 shrink-0" />
                    <div>
                      <div className="text-blue-950 font-bold">Relatório Personalizado ({bySchoolProfList.length} ou {networkUniqueProfList.length})</div>
                      <div className="text-[10px] font-normal text-blue-700">Escolha colunas, Por Escola (236) ou CPF Único (206)</div>
                    </div>
                  </button>
                <button
                  onClick={handleExportPortraitExecutivePDF}
                  className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center space-x-2 text-slate-800 font-bold cursor-pointer"
                >
                  <FileText className="w-4 h-4 text-indigo-600 shrink-0" />
                  <div>
                    <div className="text-slate-900 font-bold">Relatório Gerencial Analítico ({sortedProfList.length})</div>
                    <div className="text-[10px] font-normal text-slate-500">PDF Retrato (A4 Vertical - Completo)</div>
                  </div>
                </button>

                <button
                  onClick={handleExportLandscapePDF}
                  className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center space-x-2 text-slate-800 font-bold border-t border-slate-100 cursor-pointer"
                >
                  <Printer className="w-4 h-4 text-rose-600 shrink-0" />
                  <div>
                    <div className="text-slate-900 font-bold">Relatório em Tabela ({sortedProfList.length})</div>
                    <div className="text-[10px] font-normal text-slate-500">PDF Paisagem (A4 Horizontal com Escola)</div>
                  </div>
                </button>

                <button
                  onClick={handleExportAllTeacherProfilesPDF}
                  className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center space-x-2 text-slate-800 font-bold border-t border-slate-100 cursor-pointer"
                >
                  <Users className="w-4 h-4 text-purple-600 shrink-0" />
                  <div>
                    <div className="text-slate-900 font-bold">Fichas Individuais ({sortedProfList.length})</div>
                    <div className="text-[10px] font-normal text-slate-500">PDF com 1 ficha por registro listado</div>
                  </div>
                </button>

                <button
                  onClick={() => {
                    setShowGestoresModal(true);
                    setShowExportMenu(false);
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-purple-50 flex items-center space-x-2 text-purple-900 font-bold bg-purple-50/50 border-t border-slate-100 cursor-pointer"
                >
                  <Users className="w-4 h-4 text-purple-600 shrink-0" />
                  <div>
                    <div className="text-purple-950 font-bold">Exportar Lista de Gestores</div>
                    <div className="text-[10px] font-normal text-purple-700">Apenas nomes ou nomes e escolas vinculadas</div>
                  </div>
                </button>

                <button
                  onClick={handleExportXLSX}
                  className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center space-x-2 text-slate-800 font-bold border-t border-slate-100 cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
                  <div>
                    <div className="text-slate-900 font-bold">Planilha Excel ({sortedProfList.length} linhas .xlsx)</div>
                    <div className="text-[10px] font-normal text-slate-500">Dados formatados para Excel com Escola</div>
                  </div>
                </button>

                <button
                  onClick={handleExportCSV}
                  className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center space-x-2 text-slate-800 font-bold border-t border-slate-100 cursor-pointer"
                >
                  <FileCode className="w-4 h-4 text-blue-600 shrink-0" />
                  <div>
                    <div className="text-slate-900 font-bold">Texto Separado ({sortedProfList.length} linhas .csv)</div>
                    <div className="text-[10px] font-normal text-slate-500">Formato CSV delimitado</div>
                  </div>
                </button>
              </div>
            )}
          </div>

        </div>
      </div>

        {/* PERFECTLY ALIGNED MULTI-SELECT BADGES SECTIONS */}
        <div className="space-y-3 pt-3 border-t border-slate-100 text-xs">
          
          {/* Row 1: Função/Cargo */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-1.5">
            <div className="font-bold text-slate-700 text-[11px] w-32 shrink-0 flex items-center">
              Função / Cargo:
            </div>
            <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
              {availableFuncoes.map(funcName => {
                const active = selectedFuncoes.has(funcName);
                return (
                  <button
                    key={funcName}
                    onClick={() => toggleFuncaoFilter(funcName)}
                    className={`px-2.5 py-1 rounded-lg border font-bold text-[11px] transition-all flex items-center space-x-1 cursor-pointer ${
                      active 
                        ? 'bg-slate-900 text-white border-slate-900 shadow-2xs' 
                        : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {active && <Check className="w-3 h-3 text-emerald-400" />}
                    <span>{funcName}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Row 2: Vínculo / Regime */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-1.5">
            <div className="font-bold text-slate-700 text-[11px] w-32 shrink-0 flex items-center">
              Vínculo:
            </div>
            <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
              {[
                { id: 'EFETIVO', label: 'Efetivo / Concursado' },
                { id: 'TEMPORARIO', label: 'Contrato Temporário' },
                { id: 'NAO_INFORMADO', label: 'Não Informado / A Definir' }
              ].map(r => {
                const active = selectedRegimes.has(r.id);
                return (
                  <button
                    key={r.id}
                    onClick={() => toggleRegimeFilter(r.id)}
                    className={`px-2.5 py-1 rounded-lg border font-bold text-[11px] transition-all flex items-center space-x-1 cursor-pointer ${
                      active 
                        ? 'bg-blue-700 text-white border-blue-700 shadow-2xs' 
                        : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {active && <Check className="w-3 h-3 text-emerald-300" />}
                    <span>{r.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Row 3: Escolaridades Multi-select */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-1.5">
            <div className="font-bold text-slate-700 text-[11px] w-32 shrink-0 flex items-center">
              Escolaridade:
            </div>
            <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
              {[
                { id: 'POS', label: 'Com Pós-Graduação' },
                { id: 'SUPERIOR', label: 'Ensino Superior' },
                { id: 'MEDIO', label: 'Ensino Médio / Magistério' },
                { id: 'FUNDAMENTAL', label: 'Ensino Fundamental' },
                ...(naoInformadoEscCount > 0 ? [{ id: 'NAO_INFORMADO', label: `Não Informada (${naoInformadoEscCount})` }] : [])
              ].map(e => {
                const active = selectedEscolaridades.has(e.id);
                return (
                  <button
                    key={e.id}
                    onClick={() => toggleEscolaridadeFilter(e.id)}
                    className={`px-2.5 py-1 rounded-lg border font-bold text-[11px] transition-all flex items-center space-x-1 cursor-pointer ${
                      active 
                        ? 'bg-purple-800 text-white border-purple-800 shadow-2xs' 
                        : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {active && <Check className="w-3 h-3 text-emerald-300" />}
                    <span>{e.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Row 4: Turmas Multi-select Badges */}
          {availableTurmas.length > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-start gap-1.5">
              <div className="font-bold text-slate-700 text-[11px] w-32 shrink-0 pt-1 flex items-center space-x-1">
                <span>Turmas:</span>
                <span className="text-[10px] font-normal text-slate-400">({selectedTurmas.size}/{availableTurmas.length})</span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0 max-h-28 overflow-y-auto pr-1">
                <button
                  onClick={selectAllTurmas}
                  className={`px-2.5 py-1 rounded-lg border text-[10px] font-bold transition-all cursor-pointer ${
                    selectedTurmas.size === availableTurmas.length
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                  }`}
                >
                  Todas
                </button>

                {availableTurmas.map(tm => {
                  const active = selectedTurmas.has(tm);
                  return (
                    <button
                      key={tm}
                      onClick={() => toggleTurmaFilter(tm)}
                      className={`px-2 py-0.5 rounded-md border text-[10px] font-bold transition-colors cursor-pointer ${
                        active 
                          ? 'bg-indigo-600 text-white border-indigo-600' 
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {tm}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Row 5: Disciplinas / Matérias Multi-select Badges */}
          {availableComponentes.length > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-start gap-1.5">
              <div className="font-bold text-slate-700 text-[11px] w-32 shrink-0 pt-1 flex items-center space-x-1">
                <span>Matérias:</span>
                <span className="text-[10px] font-normal text-slate-400">({selectedComponentes.size}/{availableComponentes.length})</span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0 max-h-28 overflow-y-auto pr-1">
                <button
                  onClick={selectAllComponentes}
                  className={`px-2.5 py-1 rounded-lg border text-[10px] font-bold transition-all cursor-pointer ${
                    selectedComponentes.size === availableComponentes.length
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                  }`}
                >
                  Todas
                </button>

                {availableComponentes.map(comp => {
                  const active = selectedComponentes.has(comp);
                  return (
                    <button
                      key={comp}
                      onClick={() => toggleComponenteFilter(comp)}
                      className={`px-2 py-0.5 rounded-md border text-[10px] font-bold transition-colors cursor-pointer ${
                        active 
                          ? 'bg-sky-700 text-white border-sky-700' 
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {comp}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Row 6: Exibir/Ocultar Colunas da Tabela (Column Visibility Toggles) */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 pt-2 border-t border-slate-100">
            <div className="font-bold text-slate-700 text-[11px] w-32 shrink-0 flex items-center space-x-1 text-blue-900">
              <Columns className="w-3.5 h-3.5 text-blue-600" />
              <span>Exibir Colunas:</span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
              {[
                { key: 'id', label: 'ID Censo' },
                { key: 'nome', label: 'Nome do Profissional / CPF' },
                { key: 'escola', label: 'Escola / Unidade' },
                { key: 'funcao', label: 'Função / Cargo' },
                { key: 'turmas', label: 'Turmas Atendidas' },
                { key: 'componentes', label: 'Disciplinas / Componentes' },
                { key: 'escolaridade', label: 'Escolaridade' },
                { key: 'situacaoFuncional', label: 'Situação Funcional' },
              ].map(col => {
                const isVisible = visibleColumns[col.key];
                return (
                  <button
                    key={col.key}
                    onClick={() => toggleColumnVisibility(col.key)}
                    className={`px-2.5 py-0.5 rounded-full border text-[10px] font-bold transition-all flex items-center space-x-1 cursor-pointer ${
                      isVisible
                        ? 'bg-blue-50 text-blue-800 border-blue-300 hover:bg-blue-100 shadow-2xs'
                        : 'bg-slate-100 text-slate-400 border-slate-200 hover:bg-slate-200 line-through'
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${isVisible ? 'bg-blue-600' : 'bg-slate-300'}`} />
                    <span>{col.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

        </div>

      </div>

      {/* TEACHERS TABLE WITH MULTI-COLUMN SORTING & NO UNNECESSARY LINE WRAPS */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
        
        {/* Table Header Info Bar */}
        <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 font-medium">
          <span>
            Exibindo <strong>{sortedProfList.length}</strong> de <strong>{uniqueCount}</strong> registros ({modeLabelSuffix})
          </span>
          
          <div className="flex flex-wrap items-center gap-1 text-[11px] text-slate-500">
            <span className="font-semibold text-slate-700">Ordenação ativa:</span>
            {sortRules.map((rule, idx) => (
              <span key={rule.field} className="px-2 py-0.5 rounded bg-white border border-slate-300 font-bold text-slate-800 flex items-center space-x-1">
                <span>
                  {idx + 1}. {
                    rule.field === 'nome' ? 'Nome' : 
                    rule.field === 'escola' ? 'Escola' :
                    rule.field === 'situacaoFuncional' ? 'Situação' : 
                    rule.field === 'funcao' ? 'Função' : 
                    rule.field === 'componentes' ? 'Disciplinas' :
                    rule.field
                  } ({rule.dir.toUpperCase()})
                </span>
              </span>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto min-w-full">
          <table className="w-full text-left text-xs text-slate-700 border-collapse">
            <thead className="bg-slate-100/90 text-slate-700 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200 select-none">
              <tr>
                <th className="py-2.5 px-2 text-slate-400 text-center w-8">#</th>
                
                {/* ID Column */}
                {visibleColumns.id && (
                  <th 
                    onClick={() => handleSortClick('id')}
                    className="py-2.5 px-2 cursor-pointer hover:bg-slate-200/60 transition-colors whitespace-nowrap"
                  >
                    <div className="flex items-center space-x-1">
                      <span>ID / Censo</span>
                      <ArrowUpDown className="w-3 h-3 text-slate-400" />
                    </div>
                  </th>
                )}

                {/* Nome Column with CPF below */}
                {visibleColumns.nome && (
                  <th 
                    onClick={() => handleSortClick('nome')}
                    className="py-2.5 px-2.5 cursor-pointer hover:bg-slate-200/60 transition-colors whitespace-nowrap"
                  >
                    <div className="flex items-center space-x-1">
                      <span>Nome do Profissional / CPF</span>
                      {sortRules.find(r => r.field === 'nome')?.dir === 'asc' && <ArrowUp className="w-3.5 h-3.5 text-blue-600 font-bold" />}
                      {sortRules.find(r => r.field === 'nome')?.dir === 'desc' && <ArrowDown className="w-3.5 h-3.5 text-blue-600 font-bold" />}
                    </div>
                  </th>
                )}

                {/* Escola / Unidade Column */}
                {visibleColumns.escola && (
                  <th 
                    onClick={() => handleSortClick('escola')}
                    className="py-2.5 px-2.5 cursor-pointer hover:bg-slate-200/60 transition-colors whitespace-nowrap"
                  >
                    <div className="flex items-center space-x-1">
                      <span>Escola / Unidade</span>
                      <ArrowUpDown className="w-3 h-3 text-slate-400" />
                    </div>
                  </th>
                )}

                {/* Função Column */}
                {visibleColumns.funcao && (
                  <th 
                    onClick={() => handleSortClick('funcao')}
                    className="py-2.5 px-2 cursor-pointer hover:bg-slate-200/60 transition-colors whitespace-nowrap"
                  >
                    <div className="flex items-center space-x-1">
                      <span>Função / Cargo</span>
                      <ArrowUpDown className="w-3 h-3 text-slate-400" />
                    </div>
                  </th>
                )}

                {/* Turmas Column */}
                {visibleColumns.turmas && (
                  <th 
                    onClick={() => handleSortClick('turmasCount')}
                    className="py-2.5 px-2.5 cursor-pointer hover:bg-slate-200/60 transition-colors whitespace-nowrap"
                  >
                    <div className="flex items-center space-x-1">
                      <span>Turmas Atendidas</span>
                      <ArrowUpDown className="w-3 h-3 text-slate-400" />
                    </div>
                  </th>
                )}

                {/* Disciplinas / Componentes Column */}
                {visibleColumns.componentes && (
                  <th 
                    onClick={() => handleSortClick('componentes')}
                    className="py-2.5 px-2.5 cursor-pointer hover:bg-slate-200/60 transition-colors whitespace-nowrap"
                  >
                    <div className="flex items-center space-x-1">
                      <span>Disciplinas / Componentes</span>
                      <ArrowUpDown className="w-3 h-3 text-slate-400" />
                    </div>
                  </th>
                )}

                {/* Escolaridade Column */}
                {visibleColumns.escolaridade && (
                  <th 
                    onClick={() => handleSortClick('escolaridade')}
                    className="py-2.5 px-2 cursor-pointer hover:bg-slate-200/60 transition-colors whitespace-nowrap"
                  >
                    <div className="flex items-center space-x-1">
                      <span>Escolaridade & Titulação</span>
                      <ArrowUpDown className="w-3 h-3 text-slate-400" />
                    </div>
                  </th>
                )}

                {/* Situação Funcional Column */}
                {visibleColumns.situacaoFuncional && (
                  <th 
                    onClick={() => handleSortClick('situacaoFuncional')}
                    className="py-2.5 px-2.5 cursor-pointer hover:bg-slate-200/60 transition-colors whitespace-nowrap"
                  >
                    <div className="flex items-center space-x-1">
                      <span>Situação Funcional</span>
                      {sortRules.find(r => r.field === 'situacaoFuncional')?.dir === 'asc' && <ArrowUp className="w-3.5 h-3.5 text-blue-600 font-bold" />}
                      {sortRules.find(r => r.field === 'situacaoFuncional')?.dir === 'desc' && <ArrowDown className="w-3.5 h-3.5 text-blue-600 font-bold" />}
                    </div>
                  </th>
                )}

              </tr>
            </thead>
            
            <tbody className="divide-y divide-slate-200 font-medium text-xs">
              {sortedProfList.length > 0 ? (
                sortedProfList.map((p, idx) => {
                  const t = p.primary;
                  const isApoio = p.funcaoNormalizada === 'Profissional de Apoio';
                  const isAuxiliar = p.funcaoNormalizada === 'Auxiliar / Assistente';

                  const posDegrees = parsePosGraduacao(t.posGraduacao);
                  const componentesList = Array.from(p.componentesSet) as string[];

                  return (
                    <tr key={idx} className="hover:bg-blue-50/40 transition-colors group">
                      
                      <td className="py-2 px-2 text-slate-400 font-mono text-[11px] text-center">{idx + 1}</td>
                      
                      {/* ID Censo */}
                      {visibleColumns.id && (
                        <td className="py-2 px-2 font-mono text-[11px] text-slate-600 font-semibold whitespace-nowrap">
                          {p.id}
                        </td>
                      )}

                      {/* Nome do Profissional (Clickable to open Ficha) */}
                      {visibleColumns.nome && (
                        <td className="py-2 px-2.5 font-bold text-slate-900">
                          <button
                            onClick={() => setSelectedProfessional(p)}
                            className="text-left group-hover:text-blue-700 transition-colors cursor-pointer flex flex-col items-start"
                            title="Clique para ver a ficha completa do profissional"
                          >
                            <div className="text-slate-900 group-hover:text-blue-700 text-xs font-bold flex items-center space-x-1">
                              <span className="line-clamp-1">{t.nome}</span>
                              <Eye className="w-3 h-3 text-slate-400 group-hover:text-blue-600 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                            </div>
                            <div className="text-[10px] font-mono font-medium text-slate-500">
                              CPF: {formatCPF(p.cpf)}
                            </div>
                          </button>
                        </td>
                      )}

                      {/* Escola / Unidade */}
                      {visibleColumns.escola && (
                        <td className="py-2 px-2.5">
                          <div className="flex flex-col items-start gap-0.5 max-w-[230px]">
                            <span className="text-[11px] font-bold text-slate-800 leading-tight">
                              {p.schoolName || schoolName}
                            </span>
                            {p.isMultiSchoolPerson && (
                              <span
                                className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[9.5px] font-extrabold whitespace-nowrap"
                                title={`Atua nas escolas: ${p.schoolsList.join(' • ')}`}
                              >
                                {listingMode === 'cpf_unico'
                                  ? `Atua em ${p.schoolsList.length} escolas`
                                  : `Em ${p.schoolsList.length} escolas (${p.schoolOccurrenceLabel || 'multi'})`}
                              </span>
                            )}
                          </div>
                        </td>
                      )}

                      {/* Função Normalizada */}
                      {visibleColumns.funcao && (
                        <td className="py-2 px-2 whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded-md font-bold text-[10px] inline-block ${
                            isApoio 
                              ? 'bg-purple-100 text-purple-900 border border-purple-300' 
                              : isAuxiliar 
                              ? 'bg-sky-100 text-sky-900 border border-sky-300' 
                              : 'bg-slate-100 text-slate-800 border border-slate-200'
                          }`}>
                            {p.funcaoNormalizada}
                          </span>
                        </td>
                      )}

                      {/* Turmas */}
                      {visibleColumns.turmas && (
                        <td className="py-2 px-2.5">
                          <div className="flex flex-wrap gap-1 max-w-[180px]">
                            {p.turmas.map((tm, tIdx) => (
                              <span key={tIdx} className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-bold text-[10px] whitespace-nowrap">
                                {tm}
                              </span>
                            ))}
                          </div>
                        </td>
                      )}

                      {/* Disciplinas / Componentes Curriculares */}
                      {visibleColumns.componentes && (
                        <td className="py-2 px-2.5">
                          <div className="max-w-[200px]">
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200 font-semibold text-[10px] inline-block">
                              {formatTeacherComponentes(componentesList, t.funcao)}
                            </span>
                          </div>
                        </td>
                      )}

                      {/* Escolaridade & Titulação */}
                      {visibleColumns.escolaridade && (
                        <td className="py-2 px-2">
                          <span className={`font-semibold text-[11px] block whitespace-nowrap ${
                            (t.escolaridadeMax || '').toLowerCase().includes('fundamental') ? 'text-rose-600 font-extrabold' : 'text-slate-900'
                          }`}>
                            {t.escolaridadeMax || 'Não informada'}
                          </span>
                          
                          {posDegrees.length > 0 && (
                            <div className="mt-0.5 space-y-0.5">
                              {posDegrees.map((deg, dIdx) => (
                                <span 
                                  key={dIdx} 
                                  className="block text-[9px] text-purple-800 font-semibold bg-purple-50 border border-purple-200/80 px-1.5 py-0.5 rounded whitespace-nowrap"
                                >
                                  🎓 {deg}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                      )}

                      {/* Situação Funcional - Interactive Toggle */}
                      {visibleColumns.situacaoFuncional && (
                        <td className="py-2 px-2.5 whitespace-nowrap">
                          {(() => {
                            const cat = getTeacherSituacaoCategory(t, teacherOverrides);
                            if (cat === 'concursado') {
                              return (
                                <div className="inline-flex items-center space-x-1.5">
                                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-extrabold inline-block">
                                    Efetivo / Concursado
                                  </span>
                                  <button
                                    onClick={() => handleOverrideTeacher(t.nome, 'temporario')}
                                    className="text-[9px] text-slate-400 hover:text-amber-800 hover:bg-amber-100/70 border border-transparent hover:border-amber-200 px-1.5 py-0.5 rounded transition-colors cursor-pointer font-bold"
                                    title="Mudar vínculo para Contrato Temporário"
                                  >
                                    ⇄ Contratado
                                  </button>
                                </div>
                              );
                            }
                            if (cat === 'temporario') {
                              return (
                                <div className="inline-flex items-center space-x-1.5">
                                  <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-900 border border-amber-200 text-[10px] font-extrabold inline-block">
                                    Contrato Temporário
                                  </span>
                                  <button
                                    onClick={() => handleOverrideTeacher(t.nome, 'concursado')}
                                    className="text-[9px] text-slate-400 hover:text-emerald-800 hover:bg-emerald-100/70 border border-transparent hover:border-emerald-200 px-1.5 py-0.5 rounded transition-colors cursor-pointer font-bold"
                                    title="Mudar vínculo para Concursado / Efetivo"
                                  >
                                    ⇄ Efetivo
                                  </button>
                                </div>
                              );
                            }
                            return (
                              <div className="inline-flex items-center gap-1 bg-purple-50 p-0.5 rounded-lg border border-purple-200">
                                <span className="text-[10px] font-bold text-purple-900 px-1">Não Informado</span>
                                <button
                                  onClick={() => handleOverrideTeacher(t.nome, 'concursado')}
                                  className="text-[9px] bg-emerald-600 hover:bg-emerald-700 text-white px-2 py-0.5 rounded font-extrabold cursor-pointer transition-colors shadow-2xs"
                                  title="Definir como Concursado / Efetivo"
                                >
                                  + Efetivo
                                </button>
                                <button
                                  onClick={() => handleOverrideTeacher(t.nome, 'temporario')}
                                  className="text-[9px] bg-amber-600 hover:bg-amber-700 text-white px-2 py-0.5 rounded font-extrabold cursor-pointer transition-colors shadow-2xs"
                                  title="Definir como Contrato Temporário"
                                >
                                  + Contratado
                                </button>
                              </div>
                            );
                          })()}
                        </td>
                      )}

                    </tr>
                  );
                }) ) : (
                  <tr>
                  <td colSpan={10} className="py-10 text-center text-slate-500 text-xs font-medium">
                    Nenhum profissional atende aos filtros selecionados.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* FICHA INDIVIDUAL DO PROFISSIONAL MODAL */}
      {selectedProfessional && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-3xl overflow-hidden animate-in fade-in zoom-in-95 duration-150 my-8">
            
            {/* Modal Header */}
            <div className="bg-slate-900 text-white p-5 flex items-start justify-between">
              <div className="space-y-1">
                <div className="flex items-center space-x-2">
                  <span className="px-2.5 py-0.5 rounded-md bg-blue-600 text-white text-[10px] font-bold uppercase tracking-wider">
                    Ficha do Profissional
                  </span>
                  <span className="text-slate-400 text-xs font-mono">
                    ID Censo: {selectedProfessional.id}
                  </span>
                </div>
                <h2 className="text-xl font-black text-white">{selectedProfessional.primary.nome}</h2>
                <p className="text-xs text-slate-300 font-mono">
                  CPF: {formatCPF(selectedProfessional.cpf)}   |   Função: <strong className="text-emerald-400">{selectedProfessional.funcaoNormalizada}</strong>
                </p>
                <p className="text-xs text-blue-300 font-bold">
                  Unidade Escolar: {selectedProfessional.schoolName || schoolName}
                </p>
              </div>

              <div className="flex items-center space-x-2">
                <button
                  onClick={() => handleExportTeacherProfilePDF(selectedProfessional)}
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors flex items-center space-x-1.5 cursor-pointer shadow-xs"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Baixar Ficha PDF</span>
                </button>

                <button
                  onClick={() => setSelectedProfessional(null)}
                  className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Modal Content */}
            <div className="p-6 space-y-6 max-h-[80vh] overflow-y-auto text-xs text-slate-800">
              
              {/* Profile Details Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                
                {/* General Info Card */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2.5">
                  <h3 className="font-bold text-slate-900 text-xs uppercase tracking-wide flex items-center space-x-1.5 text-blue-900">
                    <User className="w-4 h-4 text-blue-600" />
                    <span>Dados Funcionais e Vínculo</span>
                  </h3>
                  
                  <div className="space-y-1.5 divide-y divide-slate-200/60 text-slate-700">
                    <div className="pt-1 flex justify-between gap-2">
                      <span className="font-semibold text-slate-500">Unidade Escolar:</span>
                      <span className="font-bold text-slate-900 text-right">{selectedProfessional.schoolName || schoolName}</span>
                    </div>
                    {selectedProfessional.isMultiSchoolPerson && (
                      <div className="pt-1.5 flex justify-between gap-2">
                        <span className="font-semibold text-amber-700">Escolas na Rede ({selectedProfessional.schoolsList.length}):</span>
                        <span className="font-bold text-amber-900 text-right">{selectedProfessional.schoolsList.join(' • ')}</span>
                      </div>
                    )}
                    <div className="pt-1.5 flex justify-between">
                      <span className="font-semibold text-slate-500">Função Censo:</span>
                      <span className="font-bold text-slate-900">{selectedProfessional.primary.funcao || 'Não informada'}</span>
                    </div>
                    <div className="pt-1.5 flex justify-between">
                      <span className="font-semibold text-slate-500">Sexo / Gênero:</span>
                      <span className="font-bold text-slate-900">{selectedProfessional.primary.sexo || 'Não informado'}</span>
                    </div>
                    <div className="pt-1.5 flex justify-between">
                      <span className="font-semibold text-slate-500">Situação Funcional:</span>
                      <span className="font-bold text-slate-900">{selectedProfessional.primary.situacaoFuncional || 'Não informada'}</span>
                    </div>
                    <div className="pt-1.5 flex justify-between">
                      <span className="font-semibold text-slate-500">Escolaridade Máxima:</span>
                      <span className="font-bold text-slate-900">{selectedProfessional.primary.escolaridadeMax || 'Não informada'}</span>
                    </div>
                    <div className="pt-1.5 flex justify-between">
                      <span className="font-semibold text-slate-500">Total de Turmas:</span>
                      <span className="font-black text-blue-700">{selectedProfessional.turmas.length} turma(s)</span>
                    </div>
                  </div>
                </div>

                {/* Qualification & Titulação Card */}
                <div className="bg-purple-50/50 border border-purple-200/80 rounded-xl p-4 space-y-2.5">
                  <h3 className="font-bold text-purple-900 text-xs uppercase tracking-wide flex items-center space-x-1.5">
                    <Award className="w-4 h-4 text-purple-600" />
                    <span>Titulação e Pós-Graduações</span>
                  </h3>

                  {parsePosGraduacao(selectedProfessional.primary.posGraduacao).length > 0 ? (
                    <div className="space-y-1.5 pt-1">
                      {parsePosGraduacao(selectedProfessional.primary.posGraduacao).map((deg, dIdx) => (
                        <div key={dIdx} className="bg-white border border-purple-200 rounded-lg p-2 font-bold text-purple-900 flex items-center space-x-2">
                          <GraduationCap className="w-4 h-4 text-purple-600 shrink-0" />
                          <span>{deg}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-slate-500 italic py-2">Nenhuma pós-graduação ou especialização declarada no Censo.</p>
                  )}
                </div>

              </div>

              {/* Turmas Atendidas Badges */}
              <div className="space-y-2">
                <h3 className="font-bold text-slate-900 text-xs uppercase tracking-wide flex items-center space-x-1.5">
                  <Building className="w-4 h-4 text-indigo-600" />
                  <span>Turmas Atendidas ({selectedProfessional.turmas.length})</span>
                </h3>
                
                <div className="flex flex-wrap gap-1.5">
                  {selectedProfessional.turmas.length > 0 ? (
                    selectedProfessional.turmas.map((tm, idx) => (
                      <span key={idx} className="px-3 py-1 rounded-lg bg-indigo-50 text-indigo-900 border border-indigo-200 font-bold text-xs">
                        {tm}
                      </span>
                    ))
                  ) : (
                    <span className="text-slate-500 italic">Sem turmas diretas associadas</span>
                  )}
                </div>
              </div>

              {/* Disciplinas / Componentes Ministrados */}
              <div className="space-y-2">
                <h3 className="font-bold text-slate-900 text-xs uppercase tracking-wide flex items-center space-x-1.5">
                  <BookOpen className="w-4 h-4 text-sky-600" />
                  <span>Disciplinas e Componentes Curriculares</span>
                </h3>
                
                <div className="flex flex-wrap gap-1.5">
                  {selectedProfessional.componentesSet.size > 0 ? (
                    Array.from(selectedProfessional.componentesSet).map((comp, idx) => (
                      <span key={idx} className="px-3 py-1 rounded-lg bg-sky-50 text-sky-900 border border-sky-200 font-bold text-xs">
                        {comp}
                      </span>
                    ))
                  ) : (
                    <span className="px-3 py-1 rounded-lg bg-slate-100 text-slate-700 font-semibold text-xs italic">
                      --
                    </span>
                  )}
                </div>
              </div>

              {/* Historic Records in Censo */}
              <div className="space-y-2 pt-2 border-t border-slate-200">
                <h3 className="font-bold text-slate-900 text-xs uppercase tracking-wide flex items-center space-x-1.5">
                  <Layers className="w-4 h-4 text-emerald-600" />
                  <span>Registros de Alocação no Censo ({selectedProfessional.allRecords.length})</span>
                </h3>

                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px]">
                      <tr>
                        <th className="p-2.5">Escola / Unidade</th>
                        <th className="p-2.5">Turma</th>
                        <th className="p-2.5">Disciplinas Declaradas</th>
                        <th className="p-2.5">Função Declarada</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {selectedProfessional.allRecords.map((r, rIdx) => (
                        <tr key={rIdx} className="hover:bg-slate-50">
                          <td className="p-2.5 font-semibold text-slate-700">{r.schoolName || selectedProfessional.schoolName || schoolName}</td>
                          <td className="p-2.5 font-bold text-slate-900">{r.nomeTurma || 'Sem turma'}</td>
                          <td className="p-2.5 text-slate-700">
                            {(r.componentesCurriculares || []).join(', ') || '--'}
                          </td>
                          <td className="p-2.5 font-semibold text-slate-600">{r.funcao || selectedProfessional.funcaoNormalizada}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

            </div>

            {/* Modal Footer */}
            <div className="bg-slate-50 px-6 py-3 border-t border-slate-200 flex items-center justify-between">
              <span className="text-[11px] text-slate-500 font-medium">
                {selectedProfessional.schoolName || schoolName} • Ano Letivo {year}
              </span>
              <button
                onClick={() => setSelectedProfessional(null)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                Fechar Ficha
              </button>
            </div>

          </div>
        </div>
      )}

      {/* UNCLASSIFIED PROFESSIONALS MODAL */}
      {showUnclassifiedModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[85vh] animate-in fade-in zoom-in-95 duration-150">
            
            {/* Header */}
            <div className="bg-amber-600 text-white p-4 flex items-center justify-between shrink-0">
              <div className="flex items-center space-x-2.5">
                <div className="p-2 bg-amber-500 rounded-xl text-white">
                  <AlertTriangle className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h3 className="font-extrabold text-sm text-white">Profissionais sem Função/Cargo ou Vínculo Confirmado</h3>
                  <p className="text-xs text-amber-100 font-medium">Classifique cada profissional como Concursado/Efetivo ou Contrato Temporário</p>
                </div>
              </div>
              <button
                onClick={() => setShowUnclassifiedModal(false)}
                className="text-amber-100 hover:text-white hover:bg-amber-700/60 p-1.5 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body List */}
            <div className="p-4 overflow-y-auto space-y-3 flex-1 bg-slate-50/50">
              {uniqueProfList.filter(p => getTeacherSituacaoCategory(p.primary, teacherOverrides) === 'nao_informado').length > 0 ? (
                uniqueProfList
                  .filter(p => getTeacherSituacaoCategory(p.primary, teacherOverrides) === 'nao_informado')
                  .map((p, idx) => {
                    const componentesList = Array.from(p.componentesSet) as string[];
                    return (
                      <div key={idx} className="bg-white border border-slate-200 rounded-xl p-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-2xs hover:border-amber-300 transition-colors">
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center space-x-2 flex-wrap gap-1">
                            <span className="font-extrabold text-slate-900 text-xs">{p.primary.nome}</span>
                            <span className="text-[10px] bg-slate-100 text-slate-700 px-2 py-0.5 rounded font-bold border border-slate-200">
                              {p.funcaoNormalizada}
                            </span>
                            <span className="text-[10px] bg-blue-50 text-blue-800 px-2 py-0.5 rounded font-bold border border-blue-200">
                              {p.schoolName}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500">
                            <span className="font-semibold text-slate-700">Turmas:</span> {p.turmas.join(', ') || 'Nenhuma'} | <span className="font-semibold text-slate-700">Disciplinas:</span> {formatTeacherComponentes(componentesList, p.primary.funcao)}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            onClick={() => handleOverrideTeacher(p.primary.nome, 'concursado')}
                            className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded-xl font-black transition-colors shadow-2xs cursor-pointer flex items-center space-x-1"
                          >
                            <span>+ Efetivo</span>
                          </button>
                          <button
                            onClick={() => handleOverrideTeacher(p.primary.nome, 'temporario')}
                            className="text-xs bg-amber-600 hover:bg-amber-700 text-white px-3 py-1.5 rounded-xl font-black transition-colors shadow-2xs cursor-pointer flex items-center space-x-1"
                          >
                            <span>+ Contratado</span>
                          </button>
                        </div>
                      </div>
                    );
                  })
              ) : (
                <div className="py-12 text-center text-slate-600">
                  <CheckCircle className="w-10 h-10 text-emerald-500 mx-auto mb-2" />
                  <p className="font-bold text-sm text-slate-800">Todos os profissionais estão classificados!</p>
                  <p className="text-xs text-slate-500 mt-1">Não restam funcionários com situação funcional pendente.</p>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="p-3 bg-white border-t border-slate-200 flex items-center justify-between shrink-0">
              <span className="text-[11px] text-slate-500 font-medium">
                Respostas salvas e mantidas no navegador
              </span>
              <button
                onClick={() => setShowUnclassifiedModal(false)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white text-xs font-extrabold rounded-xl transition-colors cursor-pointer"
              >
                Concluir / Fechar
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Teacher Report Customization Modal */}
      <TeacherReportModal
        isOpen={showReportModal}
        onClose={() => setShowReportModal(false)}
        teachers={teachers}
        teachersBySchool={teachersBySchool}
        initialListingMode={listingMode === 'cpf_unico' ? 'cpf_unico' : 'por_escola'}
        schoolName={schoolName}
        year={year}
        headerConfig={headerConfig}
      />

      {/* Gestores Report Modal */}
      <GestoresReportModal
        isOpen={showGestoresModal}
        onClose={() => setShowGestoresModal(false)}
        schools={schools}
        teachers={teachersBySchool}
        year={year}
        headerConfig={headerConfig}
      />

    </div>
  );
};
