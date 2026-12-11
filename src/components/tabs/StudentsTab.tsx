import React, { useState, useMemo, useEffect } from 'react';
import { StudentRecord, ClassRecord, ReportHeaderConfig } from '../../types';
import { fixMojibake, fixMojibakeDeep } from '../../utils/csvParser';
import { getSaebApplicantsCount } from '../../utils/saebUtils';
import { getPcdBreakdown, hasAEE, hasDeficienciaOuAutismo, hasTranstornoAprendizagem, isInclusaoGeral } from '../../utils/pcdUtils';
import { analyzeIntegralAndComplementar, isClassAEE, isClassComplementar } from '../../utils/integralComplementarUtils';
import { classifyStudentExactYearSeries, resolveContextSchoolHeader } from '../../utils/stageModalitiesSummaryUtils';
import { cleanTurmaNameForMatch } from '../../utils/teacherSubjectUtils';
import { StudentReportsModal } from '../StudentReportsModal';
import { 
  Users, 
  Search, 
  Download, 
  UserCheck, 
  Bus, 
  Clock, 
  HeartHandshake, 
  MapPin, 
  Sparkles, 
  Filter, 
  X, 
  ArrowUpDown, 
  ArrowUp, 
  ArrowDown, 
  FileSpreadsheet, 
  FileText, 
  FileCode,
  ChevronDown,
  Layers,
  Printer as PrinterIcon
} from 'lucide-react';
import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

interface StudentsTabProps {
  students: StudentRecord[];
  classes?: ClassRecord[];
  schoolName?: string;
  year?: string;
  headerConfig?: ReportHeaderConfig;
  onSelectStudent: (student: StudentRecord) => void;
}

function cleanMeaningfulText(raw?: string): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  const l = trimmed.toLowerCase();
  if (
    !trimmed ||
    trimmed === '-' ||
    trimmed === '--' ||
    l === 'não informado' ||
    l === 'nao informado' ||
    l === 'nenhum' ||
    l === 'nenhuma' ||
    l === 'não' ||
    l === 'nao'
  ) {
    return '';
  }
  return trimmed;
}

function getStudentTurmasList(s: StudentRecord): string[] {
  const validAll = (s.allTurmas || [])
    .map(t => (t.nomeTurma || '').trim())
    .filter(n => n && n !== 'Turma não informada' && n.toLowerCase() !== 'não informada' && n !== '-' && n !== '--');
  const unique = Array.from(new Set(validAll));
  if (unique.length > 0) return unique;
  const fallback = (s.nomeTurma || '').trim();
  return fallback && fallback !== '-' && fallback !== '--' ? [fallback] : ['não informada'];
}

// Format CPF helper (123.456.789-00)
function formatCPF(cpfRaw?: string): string {
  if (!cpfRaw || cpfRaw === 'Não informado' || cpfRaw === 'ND' || cpfRaw === '-' || cpfRaw === '--') return 'Não informado';
  const clean = cpfRaw.replace(/\D/g, '');
  if (clean.length === 11) {
    return `${clean.slice(0, 3)}.${clean.slice(3, 6)}.${clean.slice(6, 9)}-${clean.slice(9, 11)}`;
  }
  return cpfRaw;
}

type SortField = 'ordem' | 'id' | 'nome' | 'cpf' | 'sexo' | 'zona' | 'transporte' | 'necessidades' | 'turma' | 'jornada';

export const StudentsTab: React.FC<StudentsTabProps> = ({ 
  students: rawStudents, 
  classes: rawClasses = [],
  schoolName: rawSchoolName = 'Escola Municipal', 
  year = '2026', 
  headerConfig,
  onSelectStudent 
}) => {
  const students = useMemo(() => fixMojibakeDeep(rawStudents), [rawStudents]);
  const classes = useMemo(() => fixMojibakeDeep(rawClasses), [rawClasses]);
  const schoolName = useMemo(() => fixMojibake(rawSchoolName), [rawSchoolName]);
  const [search, setSearch] = useState('');

  // Strict 35h+ Integral and Exclusive AEE analysis
  const integralCompAnalysis = useMemo(
    () => analyzeIntegralAndComplementar(students, classes, []),
    [students, classes]
  );
  const integralStudentsSet = useMemo(
    () => new Set(integralCompAnalysis.totalIntegralStudents),
    [integralCompAnalysis]
  );
  const exclusiveAeeSet = useMemo(
    () => new Set(integralCompAnalysis.exclusiveAeeStudents),
    [integralCompAnalysis]
  );

  // Exact Series/Year classification per student (ZERO age guessing; Multi extracted by vínculo)
  const studentSeriesMeta = useMemo(() => {
    const byStudent = new Map<
      StudentRecord,
      {
        seriesKey: string;
        shortLabel: string;
        seriesLabel: string;
        groupOrder: number;
        isFromMulti: boolean;
        regularTurmaNames: string[];
      }
    >();

    interface TurmaSeriesEntry {
      turmaName: string;
      count: number;
      isFromMulti: boolean;
    }

    interface SeriesGroupEntry {
      seriesKey: string;
      shortLabel: string;
      seriesLabel: string;
      groupOrder: number;
      totalCount: number;
      fromMultiCount: number;
      turmas: Map<string, TurmaSeriesEntry>;
    }

    const catalogMap = new Map<string, SeriesGroupEntry>();

    students.forEach(st => {
      const isExclAee = exclusiveAeeSet.has(st);
      const rawInfo = classifyStudentExactYearSeries(st, classes);
      const seriesKey = isExclAee ? 'exclusivos_aee' : rawInfo.seriesKey;
      const shortLabel = isExclAee
        ? 'Excl. AEE'
        : rawInfo.seriesKey === 'eja_2'
        ? 'EJA 2º'
        : rawInfo.shortLabel;
      const seriesLabel = isExclAee
        ? 'Exclusivos AEE (Sem matrícula regular)'
        : rawInfo.seriesKey === 'eja_2'
        ? 'EJA 2º Segmento — Anos Finais'
        : rawInfo.seriesLabel;
      const groupOrder = isExclAee ? 950 : rawInfo.seriesKey === 'eja_2' ? 310 : rawInfo.groupOrder;
      const isFromMulti = isExclAee ? false : rawInfo.isFromMulti;

      // Determine regular/display turma names for series-turma drilldown
      const nonSecondaryTurmas = (st.allTurmas || [])
        .filter(
          t =>
            t.nomeTurma &&
            !isClassAEE(undefined, `${t.nomeTurma} ${t.etapaEnsino || ''}`) &&
            !isClassComplementar(undefined, `${t.nomeTurma} ${t.etapaEnsino || ''}`)
        )
        .map(t => t.nomeTurma.trim());

      const regularTurmaNames: string[] = Array.from(
        new Set<string>(
          nonSecondaryTurmas.length > 0
            ? nonSecondaryTurmas
            : [st.nomeTurma?.trim() || 'Turma não informada']
        )
      );

      byStudent.set(st, {
        seriesKey,
        shortLabel,
        seriesLabel,
        groupOrder,
        isFromMulti,
        regularTurmaNames
      });

      if (!catalogMap.has(seriesKey)) {
        catalogMap.set(seriesKey, {
          seriesKey,
          shortLabel,
          seriesLabel,
          groupOrder,
          totalCount: 0,
          fromMultiCount: 0,
          turmas: new Map()
        });
      }

      const entry = catalogMap.get(seriesKey)!;
      entry.totalCount += 1;
      if (isFromMulti) entry.fromMultiCount += 1;

      regularTurmaNames.forEach(tName => {
        if (!entry.turmas.has(tName)) {
          entry.turmas.set(tName, {
            turmaName: tName,
            count: 0,
            isFromMulti
          });
        }
        const tEntry = entry.turmas.get(tName)!;
        tEntry.count += 1;
        if (isFromMulti) tEntry.isFromMulti = true;
      });
    });

    const catalog = Array.from(catalogMap.values())
      .map(item => ({
        ...item,
        turmasList: Array.from(item.turmas.values()).sort((a, b) =>
          a.turmaName.localeCompare(b.turmaName, 'pt-BR', { numeric: true })
        )
      }))
      .sort((a, b) => {
        if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
        return a.shortLabel.localeCompare(b.shortLabel, 'pt-BR', { numeric: true });
      });

    return { byStudent, catalog };
  }, [students, classes, exclusiveAeeSet]);

  // Unique list of classes
  const turmaOptions = useMemo(() => {
    const set = new Set<string>();
    students.forEach(s => {
      if (s.nomeTurma && s.nomeTurma.trim()) set.add(s.nomeTurma.trim());
      s.allTurmas?.forEach(t => {
        if (t.nomeTurma && t.nomeTurma.trim()) set.add(t.nomeTurma.trim());
      });
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
  }, [students]);

  const STAGE_OPTIONS = [
    { id: 'creche', label: 'Creche' },
    { id: 'pre', label: 'Pré-escola' },
    { id: 'fund1', label: 'Anos Iniciais (1º ao 5º)' },
    { id: 'fund2', label: 'Anos Finais (6º ao 9º)' },
    { id: 'eja', label: 'EJA' },
    { id: 'comp', label: 'Atividade Complementar' },
    { id: 'aee', label: 'AEE / Ed. Especial' }
  ];

  // Series/Year Filter + "Detalhar Turmas por Série" Toggle
  const [detailTurmasBySeries, setDetailTurmasBySeries] = useState<boolean>(false);
  const [selectedSeriesKeys, setSelectedSeriesKeys] = useState<Set<string>>(() => new Set());
  const [selectedSeriesTurmaKeys, setSelectedSeriesTurmaKeys] = useState<Set<string>>(() => new Set());

  // Multi-select state sets
  const [selectedStages, setSelectedStages] = useState<Set<string>>(() => new Set(STAGE_OPTIONS.map(s => s.id)));
  const [selectedTurmas, setSelectedTurmas] = useState<Set<string>>(() => new Set(turmaOptions));
  const [selectedSexos, setSelectedSexos] = useState<Set<string>>(() => new Set(['FEMININO', 'MASCULINO']));
  const [selectedZonas, setSelectedZonas] = useState<Set<string>>(() => new Set(['RURAL', 'URBANA']));
  const [selectedTransportes, setSelectedTransportes] = useState<Set<string>>(() => new Set(['SIM', 'NAO']));
  const [selectedNecessidades, setSelectedNecessidades] = useState<Set<string>>(() => new Set(['SIM', 'NAO']));
  const [selectedSaebs, setSelectedSaebs] = useState<Set<string>>(() => new Set(['SIM', 'NAO']));
  const [selectedJornadas, setSelectedJornadas] = useState<Set<string>>(() => new Set(['INTEGRAL', 'PARCIAL']));

  // Sync turmas & reset stale series selections when students change
  useEffect(() => {
    setSelectedTurmas(new Set(turmaOptions));
  }, [turmaOptions]);

  useEffect(() => {
    setSelectedSeriesKeys(new Set());
    setSelectedSeriesTurmaKeys(new Set());
  }, [students]);

  // Sort state
  const [sortField, setSortField] = useState<SortField>('nome');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  // Export dropdown state
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);

  // --- Statistics Cards Calculation ---
  const stats = useMemo(() => {
    const total = students.length;
    let masc = 0;
    let fem = 0;
    let rural = 0;
    let urbana = 0;
    let transporte = 0;
    let comRecursosAcc = 0;
    let integral = 0;

    const pcdBreakdown = getPcdBreakdown(students);
    const saebInfo = getSaebApplicantsCount(students, year);

    students.forEach(st => {
      const sx = (st.sexo || '').toLowerCase();
      if (sx.includes('masc')) masc++;
      else if (sx.includes('fem')) fem++;

      const zn = (st.zonaResidencia || '').toLowerCase();
      if (zn.includes('rural')) rural++;
      else if (zn.includes('urban')) urbana++;

      if (st.transporteEscolar) transporte++;

      if (st.recursosSaeb && st.recursosSaeb.length > 0) comRecursosAcc++;

      if (integralStudentsSet.has(st)) integral++;
    });

    return {
      total,
      masc,
      fem,
      mascPct: total > 0 ? Math.round((masc / total) * 100) : 0,
      femPct: total > 0 ? Math.round((fem / total) * 100) : 0,
      rural,
      urbana,
      ruralPct: total > 0 ? Math.round((rural / total) * 100) : 0,
      urbanaPct: total > 0 ? Math.round((urbana / total) * 100) : 0,
      transporte,
      transportePct: total > 0 ? Math.round((transporte / total) * 100) : 0,
      deficienciasCount: pcdBreakdown.educacaoEspecialCount,
      transtornosCount: pcdBreakdown.transtornosCount,
      aeeCount: pcdBreakdown.aeeCount,
      uniqueInclusionCount: pcdBreakdown.uniqueInclusionCount,
      comRecursosAcc,
      saebCount: saebInfo.isSaebYear ? saebInfo.count : 0,
      isSaebYear: saebInfo.isSaebYear,
      integral,
      integralPct: total > 0 ? Math.round((integral / total) * 100) : 0
    };
  }, [students, year, integralStudentsSet]);

  // Active filters count
  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (search.trim()) count++;
    if (selectedStages.size < STAGE_OPTIONS.length) count++;
    if (selectedSeriesKeys.size > 0 || selectedSeriesTurmaKeys.size > 0) count++;
    if (selectedTurmas.size < turmaOptions.length) count++;
    if (selectedSexos.size < 2) count++;
    if (selectedZonas.size < 2) count++;
    if (selectedTransportes.size < 2) count++;
    if (selectedNecessidades.size < 2) count++;
    if (selectedSaebs.size < 2) count++;
    if (selectedJornadas.size < 2) count++;
    return count;
  }, [
    search,
    selectedStages.size,
    STAGE_OPTIONS.length,
    selectedSeriesKeys.size,
    selectedSeriesTurmaKeys.size,
    selectedTurmas.size,
    turmaOptions.length,
    selectedSexos.size,
    selectedZonas.size,
    selectedTransportes.size,
    selectedNecessidades.size,
    selectedSaebs.size,
    selectedJornadas.size
  ]);

  const clearAllFilters = () => {
    setSearch('');
    setSelectedStages(new Set(STAGE_OPTIONS.map(s => s.id)));
    setSelectedSeriesKeys(new Set());
    setSelectedSeriesTurmaKeys(new Set());
    setSelectedTurmas(new Set(turmaOptions));
    setSelectedSexos(new Set(['FEMININO', 'MASCULINO']));
    setSelectedZonas(new Set(['RURAL', 'URBANA']));
    setSelectedTransportes(new Set(['SIM', 'NAO']));
    setSelectedNecessidades(new Set(['SIM', 'NAO']));
    setSelectedSaebs(new Set(['SIM', 'NAO']));
    setSelectedJornadas(new Set(['INTEGRAL', 'PARCIAL']));
  };

  // Filter & Sort logic
  const filteredStudents = useMemo(() => {
    const complementaresSet = new Set(integralCompAnalysis.complementarUniqueStudents);
    const aeeSet = new Set(getPcdBreakdown(students).aeeStudents);
    const classesByCode = new Map<string, ClassRecord>();
    const classesBySchoolAndName = new Map<string, ClassRecord>();
    classes.forEach(cls => {
      const code = (cls.codigoTurma || '').trim();
      if (code) classesByCode.set(code, cls);
      const cName = cleanTurmaNameForMatch(cls.nomeTurma);
      const sch = (cls.schoolName || '').trim().toLowerCase();
      if (cName) classesBySchoolAndName.set(`${sch}::${cName}`, cls);
    });

    const filtered = students.filter(st => {
      // Search
      if (search.trim()) {
        const q = search.toLowerCase().trim();
        const matchesName = (st.nome || '').toLowerCase().includes(q);
        const matchesCpf = (st.cpf || '').toLowerCase().includes(q);
        const matchesId = (st.identificacaoUnica || st.id || '').toLowerCase().includes(q);
        const matchesSchool = (st.schoolName || '').toLowerCase().includes(q);
        const matchesTurma = (st.nomeTurma || '').toLowerCase().includes(q) ||
          st.allTurmas?.some(t => (t.nomeTurma || '').toLowerCase().includes(q));
        if (!matchesName && !matchesCpf && !matchesId && !matchesSchool && !matchesTurma) return false;
      }

      // Exact Series/Year + Turma-within-Series filter (Zero age guessing; isolates Multi students to their real series)
      if (selectedSeriesKeys.size > 0 || selectedSeriesTurmaKeys.size > 0) {
        const meta = studentSeriesMeta.byStudent.get(st);
        if (!meta) return false;
        const matchesWholeSeries = selectedSeriesKeys.has(meta.seriesKey);
        const matchesSeriesTurma = meta.regularTurmaNames.some(tn =>
          selectedSeriesTurmaKeys.has(`${meta.seriesKey}:::${tn}`)
        );
        if (!matchesWholeSeries && !matchesSeriesTurma) return false;
      }

      // Stage filter (uses exact curricular series classification + secondary links; never misclassifies Multi students)
      if (selectedStages.size < STAGE_OPTIONS.length) {
        if (selectedStages.size === 0) return false;
        const meta = studentSeriesMeta.byStudent.get(st);
        const exactInfo = classifyStudentExactYearSeries(st, classes);
        const sKey = meta?.seriesKey || exactInfo.seriesKey;
        const matchedStages = new Set<string>();

        if (sKey === 'creche') matchedStages.add('creche');
        else if (sKey === 'pre_1' || sKey === 'pre_2' || sKey === 'pre_geral') matchedStages.add('pre');
        else if (
          sKey === 'ano_1' ||
          sKey === 'ano_2' ||
          sKey === 'ano_3' ||
          sKey === 'ano_4' ||
          sKey === 'ano_5' ||
          sKey === 'fund_iniciais_sem_serie' ||
          (sKey === 'fund_multi_sem_serie' && !exactInfo.stageGroupLabel.includes('Anos Finais'))
        ) {
          matchedStages.add('fund1');
        } else if (
          sKey === 'ano_6' ||
          sKey === 'ano_7' ||
          sKey === 'ano_8' ||
          sKey === 'ano_9' ||
          sKey === 'fund_finais_sem_serie' ||
          (sKey === 'fund_multi_sem_serie' && exactInfo.stageGroupLabel.includes('Anos Finais'))
        ) {
          matchedStages.add('fund2');
        } else if (sKey === 'eja_1' || sKey === 'eja_2') {
          matchedStages.add('eja');
        }

        const stSchoolNorm = (st.schoolName || '').trim().toLowerCase();
        const stLinks = st.allTurmas && st.allTurmas.length > 0
          ? st.allTurmas
          : [{ codigoTurma: st.codigoTurma, nomeTurma: st.nomeTurma, etapaEnsino: st.etapaEnsino, tipoAEE: st.tipoAEE }];

        const hasCompLink =
          complementaresSet.has(st) ||
          stLinks.some(t => {
            const cls =
              (t.codigoTurma && classesByCode.get(t.codigoTurma.trim())) ||
              classesBySchoolAndName.get(`${stSchoolNorm}::${cleanTurmaNameForMatch(t.nomeTurma)}`);
            return isClassComplementar(cls, `${t.nomeTurma || ''} ${t.etapaEnsino || ''}`);
          });
        if (hasCompLink) matchedStages.add('comp');

        const hasAeeLink =
          aeeSet.has(st) ||
          hasAEE(st) ||
          exclusiveAeeSet.has(st) ||
          stLinks.some(t => {
            const cls =
              (t.codigoTurma && classesByCode.get(t.codigoTurma.trim())) ||
              classesBySchoolAndName.get(`${stSchoolNorm}::${cleanTurmaNameForMatch(t.nomeTurma)}`);
            return isClassAEE(cls, `${t.nomeTurma || ''} ${t.etapaEnsino || ''} ${t.tipoAEE || ''}`);
          });
        if (hasAeeLink) matchedStages.add('aee');

        const matchesAnySelected = Array.from<string>(selectedStages).some(id => matchedStages.has(id));
        if (!matchesAnySelected) return false;
      }

      // Class filter (multi-select)
      if (selectedTurmas.size < turmaOptions.length) {
        if (selectedTurmas.size === 0) return false;
        const stTurmas = (
          st.allTurmas && st.allTurmas.length > 0
            ? st.allTurmas.map(t => (t.nomeTurma || '').trim())
            : [(st.nomeTurma || '').trim()]
        ).filter(Boolean);
        const hasMatch = stTurmas.some(t => selectedTurmas.has(t));
        if (!hasMatch) return false;
      }

      // Sex filter (multi-select; handles empty/unrecognized safely)
      if (selectedSexos.size < 2) {
        if (selectedSexos.size === 0) return false;
        const sx = (st.sexo || '').toUpperCase();
        const isFem = sx.includes('FEM');
        const isMasc = sx.includes('MASC');
        const matchesSexo = (isFem && selectedSexos.has('FEMININO')) || (isMasc && selectedSexos.has('MASCULINO'));
        if (!matchesSexo) return false;
      }

      // Zona (multi-select; handles URBANO/URBANA and empty/unrecognized safely)
      if (selectedZonas.size < 2) {
        if (selectedZonas.size === 0) return false;
        const zn = (st.zonaResidencia || '').toUpperCase();
        const isRural = zn.includes('RURAL');
        const isUrbana = zn.includes('URBAN');
        const matchesZona = (isRural && selectedZonas.has('RURAL')) || (isUrbana && selectedZonas.has('URBANA'));
        if (!matchesZona) return false;
      }

      // Transporte (multi-select)
      if (selectedTransportes.size < 2) {
        if (st.transporteEscolar && !selectedTransportes.has('SIM')) return false;
        if (!st.transporteEscolar && !selectedTransportes.has('NAO')) return false;
      }

      // Deficiência / Transtorno / AEE (multi-select — ignores '--' placeholders consistently)
      if (selectedNecessidades.size < 2) {
        const hasDef = hasDeficienciaOuAutismo(st) || hasTranstornoAprendizagem(st) || hasAEE(st) || !!st.hasEE;
        if (hasDef && !selectedNecessidades.has('SIM')) return false;
        if (!hasDef && !selectedNecessidades.has('NAO')) return false;
      }

      // SAEB (multi-select)
      if (selectedSaebs.size < 2) {
        const hasSaeb = st.recursosSaeb && st.recursosSaeb.length > 0;
        if (hasSaeb && !selectedSaebs.has('SIM')) return false;
        if (!hasSaeb && !selectedSaebs.has('NAO')) return false;
      }

      // Jornada / Integral (multi-select — strict 35h+ rule matching entire system)
      if (selectedJornadas.size < 2) {
        const isIntegral = integralStudentsSet.has(st);
        if (isIntegral && !selectedJornadas.has('INTEGRAL')) return false;
        if (!isIntegral && !selectedJornadas.has('PARCIAL')) return false;
      }

      return true;
    });

    const getNeedsScore = (st: StudentRecord): number => {
      const defScore = hasDeficienciaOuAutismo(st) ? Math.max(1, st.deficiencias?.length || 0) : 0;
      const transScore = hasTranstornoAprendizagem(st) ? Math.max(1, st.transtornos?.length || 0) : 0;
      const aeeScore = hasAEE(st) ? 1 : 0;
      const eeScore = st.hasEE && defScore === 0 ? 1 : 0;
      return defScore + transScore + aeeScore + eeScore + (st.recursosSaeb?.length || 0);
    };

    // Sorting: when sorting by 'nome' or 'turma', group by Escola > Turma > Nome when ascending
    return filtered.sort((a, b) => {
      let valA: string | number = '';
      let valB: string | number = '';

      if (sortField === 'ordem') {
        valA = a.ordem || 0;
        valB = b.ordem || 0;
        return sortDir === 'asc' ? Number(valA) - Number(valB) : Number(valB) - Number(valA);
      } else if (sortField === 'id') {
        valA = a.identificacaoUnica || a.id || '';
        valB = b.identificacaoUnica || b.id || '';
      } else if (sortField === 'nome') {
        const sA = (a.schoolName || '').trim();
        const sB = (b.schoolName || '').trim();
        if (sA !== sB) {
          const cmpSchool = sA.localeCompare(sB, 'pt-BR');
          return sortDir === 'asc' ? cmpSchool : -cmpSchool;
        }
        const tA = (a.nomeTurma || '').trim();
        const tB = (b.nomeTurma || '').trim();
        if (tA !== tB) {
          const cmpTurma = tA.localeCompare(tB, 'pt-BR', { numeric: true });
          return sortDir === 'asc' ? cmpTurma : -cmpTurma;
        }
        valA = a.nome || '';
        valB = b.nome || '';
      } else if (sortField === 'cpf') {
        valA = (a.cpf || '').replace(/\D/g, '');
        valB = (b.cpf || '').replace(/\D/g, '');
      } else if (sortField === 'sexo') {
        valA = a.sexo || '';
        valB = b.sexo || '';
      } else if (sortField === 'zona') {
        valA = a.zonaResidencia || '';
        valB = b.zonaResidencia || '';
      } else if (sortField === 'transporte') {
        valA = a.transporteEscolar ? 'Sim' : 'Não';
        valB = b.transporteEscolar ? 'Sim' : 'Não';
      } else if (sortField === 'necessidades') {
        return sortDir === 'asc' ? getNeedsScore(a) - getNeedsScore(b) : getNeedsScore(b) - getNeedsScore(a);
      } else if (sortField === 'turma') {
        const sA = (a.schoolName || '').trim();
        const sB = (b.schoolName || '').trim();
        if (sA !== sB) {
          const cmpSchool = sA.localeCompare(sB, 'pt-BR');
          return sortDir === 'asc' ? cmpSchool : -cmpSchool;
        }
        const tA = a.allTurmas?.map(t => t.nomeTurma).join(', ') || a.nomeTurma || '';
        const tB = b.allTurmas?.map(t => t.nomeTurma).join(', ') || b.nomeTurma || '';
        if (tA !== tB) {
          const cmpTurma = tA.localeCompare(tB, 'pt-BR', { numeric: true });
          return sortDir === 'asc' ? cmpTurma : -cmpTurma;
        }
        valA = a.nome || '';
        valB = b.nome || '';
      } else if (sortField === 'jornada') {
        valA = integralStudentsSet.has(a) ? 'Integral' : 'Parcial';
        valB = integralStudentsSet.has(b) ? 'Integral' : 'Parcial';
      }

      const cmp = String(valA).localeCompare(String(valB), 'pt-BR');
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [
    students,
    classes,
    search,
    selectedStages,
    selectedSeriesKeys,
    selectedSeriesTurmaKeys,
    studentSeriesMeta,
    integralCompAnalysis,
    exclusiveAeeSet,
    selectedTurmas,
    selectedSexos,
    selectedZonas,
    selectedTransportes,
    selectedNecessidades,
    selectedSaebs,
    selectedJornadas,
    turmaOptions.length,
    integralStudentsSet,
    sortField,
    sortDir
  ]);

  const contextHeader = useMemo(
    () => resolveContextSchoolHeader(filteredStudents, schoolName),
    [filteredStudents, schoolName]
  );

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  // --- Export Helpers ---
  const renderQuickPdfBanner = (
    doc: jsPDF,
    reportTitle: string,
    subtitle: string,
    ctx: ReturnType<typeof resolveContextSchoolHeader>
  ): { startY: number; fontName: string } => {
    const fontName = headerConfig?.fontFamily === 'times' ? 'times' : headerConfig?.fontFamily === 'courier' ? 'courier' : 'helvetica';
    const pageWidth = 297;
    const centerX = pageWidth / 2;
    const rightMargin = pageWidth - 14;
    const topY = 10;

    const addLogo = (url: string | undefined, x: number) => {
      if (!url) return;
      try {
        const fmt = url.includes('image/jpeg') || url.includes('image/jpg') ? 'JPEG' : 'PNG';
        doc.addImage(url, fmt, x, topY, 14, 14);
      } catch (e) {
        console.warn('Erro ao inserir logo no PDF:', e);
      }
    };

    addLogo(headerConfig?.leftLogoUrl, 14);
    addLogo(headerConfig?.rightLogoUrl, rightMargin - 14);

    const line1 = headerConfig?.line1 || 'ESTADO DE ALAGOAS';
    const line2 = headerConfig?.line2 || 'PREFEITURA MUNICIPAL DE PORTO DE PEDRAS';
    const line3 = headerConfig?.line3 || 'SECRETARIA MUNICIPAL DE EDUCAÇÃO';
    const line4 = headerConfig?.line4 || `CENSO ESCOLAR - ${year}`;
    const line5 =
      ctx.isSingleSchoolContext && headerConfig?.line5?.includes('REDE')
        ? ctx.displayHeaderLine
        : headerConfig?.line5 || ctx.displayHeaderLine;

    doc.setFont(fontName, 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(line1, centerX, topY + 2, { align: 'center' });
    doc.text(line2, centerX, topY + 6, { align: 'center' });
    doc.setFontSize(8.5);
    doc.text(line3, centerX, topY + 10, { align: 'center' });
    doc.setTextColor(30, 58, 138);
    doc.text(line4, centerX, topY + 14, { align: 'center' });
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(8);
    doc.text(line5, centerX, topY + 18, { align: 'center' });

    doc.setDrawColor(30, 58, 138);
    doc.setLineWidth(0.5);
    doc.line(14, topY + 20.5, rightMargin, topY + 20.5);

    doc.setFont(fontName, 'bold');
    doc.setFontSize(11);
    doc.text(reportTitle, 14, topY + 26);
    doc.setFont(fontName, 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(subtitle, 14, topY + 31);

    return { startY: topY + 35, fontName };
  };

  const applyQuickPdfFooter = (
    doc: jsPDF,
    fontName: string,
    ctx: ReturnType<typeof resolveContextSchoolHeader>
  ) => {
    const totalPages = (doc as any).internal.getNumberOfPages();
    const customFooter = (headerConfig?.footerText || '').trim();
    const defaultFooter = `Censo Escolar ${year} - ${ctx.displayHeaderLine}`;
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      const pw = doc.internal.pageSize.getWidth();
      const ph = doc.internal.pageSize.getHeight();
      doc.setFont(fontName, 'normal');
      doc.setFontSize(7);
      doc.setTextColor(148, 163, 184);
      doc.line(14, ph - 10, pw - 14, ph - 10);
      doc.text(customFooter || defaultFooter, 14, ph - 6);
      doc.text(`Página ${i} de ${totalPages}`, pw - 14, ph - 6, { align: 'right' });
    }
  };

  // Export to CSV
  const handleExportCSV = () => {
    const csvData = filteredStudents.map(s => ({
      Escola: s.schoolName || schoolName,
      INEP_Escola: s.codigoInep || s.schoolInep || '',
      ID_INEP: s.identificacaoUnica || s.id || '',
      Nome: s.nome,
      CPF: formatCPF(s.cpf),
      DataNascimento: s.dataNascimento || '',
      Idade: s.idade !== undefined ? s.idade : '',
      Sexo: s.sexo || '',
      CorRaca: s.corRaca || '',
      TurmaPrincipal: s.nomeTurma,
      TodasTurmas: getStudentTurmasList(s).join(' | '),
      Etapa: s.etapaEnsino,
      TempoIntegral: integralStudentsSet.has(s) ? 'SIM' : 'NÃO',
      CargaHorariaSemanal: s.totalHorasVinculo ? `${s.totalHorasVinculo}h` : '',
      PossuiAEE: hasAEE(s) ? 'SIM' : 'NÃO',
      Deficiencias: s.deficiencias?.join(', ') || cleanMeaningfulText(s.deficienciasRaw),
      Transtornos: s.transtornos?.join(', ') || cleanMeaningfulText(s.transtornosRaw),
      RecursosSAEB: s.recursosSaeb?.join(', ') || '',
      TransporteEscolar: s.transporteEscolar ? 'SIM' : 'NÃO',
      PoderPublico: cleanMeaningfulText(s.poderPublicoResponsavel),
      TipoVeiculo: cleanMeaningfulText(s.tipoVeiculoTransporte),
      ZonaResidencia: s.zonaResidencia || ''
    }));

    const csvStr = Papa.unparse(csvData, { delimiter: ';' });
    const blob = new Blob(['\ufeff' + csvStr], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `relatorio_alunos_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setIsExportMenuOpen(false);
  };

  // Export to Excel (.xlsx)
  const handleExportExcel = () => {
    const data = filteredStudents.map(s => ({
      'Escola': s.schoolName || schoolName,
      'INEP Escola': s.codigoInep || s.schoolInep || '',
      'ID INEP': s.identificacaoUnica || s.id || '',
      'Nome Aluno': s.nome,
      'CPF': formatCPF(s.cpf),
      'Data Nasc.': s.dataNascimento || '',
      'Idade': s.idade !== undefined ? s.idade : '',
      'Sexo': s.sexo || '',
      'Cor/Raça': s.corRaca || '',
      'Turmas Matriculadas': getStudentTurmasList(s).join(', '),
      'Etapa': s.etapaEnsino,
      'AEE': hasAEE(s) ? 'Sim' : 'Não',
      'Deficiência/TEA': s.deficiencias?.join(', ') || cleanMeaningfulText(s.deficienciasRaw),
      'Transtornos': s.transtornos?.join(', ') || cleanMeaningfulText(s.transtornosRaw),
      'Recursos SAEB': s.recursosSaeb?.join(', ') || '',
      'Transp. Escolar': s.transporteEscolar ? 'Sim' : 'Não',
      'Poder Público': cleanMeaningfulText(s.poderPublicoResponsavel),
      'Veículo': cleanMeaningfulText(s.tipoVeiculoTransporte),
      'Zona Residência': s.zonaResidencia || ''
    }));

    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Alunos');
    XLSX.writeFile(wb, `relatorio_alunos_${new Date().toISOString().slice(0, 10)}.xlsx`);
    setIsExportMenuOpen(false);
  };

  // Export PDF: Geral
  const handleExportPDFGeral = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const ctx = resolveContextSchoolHeader(filteredStudents, schoolName);
    const { startY, fontName } = renderQuickPdfBanner(
      doc,
      `Relatório Geral de Alunos — ${ctx.displayHeaderLine}`,
      `Ano Letivo: ${year} | Total de Alunos Listados: ${filteredStudents.length} | Data de Emissão: ${new Date().toLocaleDateString('pt-BR')}`,
      ctx
    );

    const headRow = ctx.isMultiSchool
      ? ['#', 'Escola', 'ID INEP', 'Nome do Aluno', 'CPF', 'Nascimento', 'Sexo', 'Turmas', 'Zona', 'Transp.', 'PNE/AEE']
      : ['#', 'ID INEP', 'Nome do Aluno', 'CPF', 'Nascimento', 'Sexo', 'Turmas', 'Zona', 'Transp.', 'PNE/AEE'];

    const tableData = filteredStudents.map((s, idx) => {
      const hasInclusao = hasDeficienciaOuAutismo(s) || hasTranstornoAprendizagem(s) || hasAEE(s) || !!s.hasEE;
      const base = [
        (s.identificacaoUnica && s.identificacaoUnica !== s.nome) ? s.identificacaoUnica : '-',
        s.nome,
        formatCPF(s.cpf),
        s.dataNascimento || '-',
        s.sexo || '-',
        getStudentTurmasList(s).join(', '),
        s.zonaResidencia || '-',
        s.transporteEscolar ? 'Sim' : 'Não',
        hasInclusao ? 'Sim' : 'Não'
      ];
      return ctx.isMultiSchool
        ? [idx + 1, s.schoolName || '-', ...base]
        : [idx + 1, ...base];
    });

    autoTable(doc, {
      startY,
      head: [headRow],
      body: tableData,
      styles: { fontSize: 7, font: fontName, cellPadding: 2 },
      headStyles: { fillColor: [2, 132, 199], textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [248, 250, 252] },
    });

    applyQuickPdfFooter(doc, fontName, ctx);
    doc.save(`relatorio_geral_alunos_${ctx.schoolName.toLowerCase().replace(/\s+/g, '_')}_${year}.pdf`);
    setIsExportMenuOpen(false);
  };

  // Export PDF: Educação Especial & SAEB
  const handleExportPDFEspecial = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const pneStudents = filteredStudents.filter(s => isInclusaoGeral(s) || !!s.hasEE);
    const ctx = resolveContextSchoolHeader(pneStudents, schoolName);
    const { startY, fontName } = renderQuickPdfBanner(
      doc,
      `Relatório de Educação Especial, AEE & Recursos SAEB — ${ctx.displayHeaderLine}`,
      `Ano Letivo: ${year} | Alunos em AEE / PNE / SAEB: ${pneStudents.length} | Data: ${new Date().toLocaleDateString('pt-BR')}`,
      ctx
    );

    const headRow = ctx.isMultiSchool
      ? ['#', 'Escola', 'ID INEP', 'Nome do Aluno', 'Turmas', 'Deficiências / TEA', 'Transtornos', 'Vínculo AEE', 'Recursos SAEB']
      : ['#', 'ID INEP', 'Nome do Aluno', 'Turmas', 'Deficiências / TEA', 'Transtornos', 'Vínculo AEE', 'Recursos SAEB (Acessibilidade)'];

    const tableData = pneStudents.map((s, idx) => {
      const defDisplay = s.deficiencias?.join(', ') || cleanMeaningfulText(s.deficienciasRaw) || 'Nenhuma';
      const transDisplay = s.transtornos?.join(', ') || cleanMeaningfulText(s.transtornosRaw) || 'Nenhum';
      const aeeDisplay = cleanMeaningfulText(s.tipoAEE) || (hasAEE(s) ? 'AEE Ativo' : 'Não');
      const base = [
        (s.identificacaoUnica && s.identificacaoUnica !== s.nome) ? s.identificacaoUnica : '-',
        s.nome,
        getStudentTurmasList(s).join(', '),
        defDisplay,
        transDisplay,
        aeeDisplay,
        s.recursosSaeb?.join(', ') || 'Nenhum'
      ];
      return ctx.isMultiSchool
        ? [idx + 1, s.schoolName || '-', ...base]
        : [idx + 1, ...base];
    });

    autoTable(doc, {
      startY,
      head: [headRow],
      body: tableData,
      styles: { fontSize: 7, font: fontName, cellPadding: 2 },
      headStyles: { fillColor: [147, 51, 234], textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [250, 245, 255] },
    });

    applyQuickPdfFooter(doc, fontName, ctx);
    doc.save(`relatorio_educacao_especial_saeb_${ctx.schoolName.toLowerCase().replace(/\s+/g, '_')}_${year}.pdf`);
    setIsExportMenuOpen(false);
  };

  // Export PDF: Transporte Escolar
  const handleExportPDFTransporte = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const transpStudents = filteredStudents.filter(s => s.transporteEscolar);
    const ctx = resolveContextSchoolHeader(transpStudents, schoolName);
    const { startY, fontName } = renderQuickPdfBanner(
      doc,
      `Relatório de Alunos que Utilizam Transporte Escolar — ${ctx.displayHeaderLine}`,
      `Ano Letivo: ${year} | Total de Usuários de Transporte: ${transpStudents.length} | Data: ${new Date().toLocaleDateString('pt-BR')}`,
      ctx
    );

    const headRow = ctx.isMultiSchool
      ? ['#', 'Escola', 'ID INEP', 'Nome do Aluno', 'CPF', 'Turma Principal', 'Zona Residência', 'Poder Público', 'Tipo de Veículo']
      : ['#', 'ID INEP', 'Nome do Aluno', 'CPF', 'Turma Principal', 'Zona Residência', 'Poder Público', 'Tipo de Veículo'];

    const tableData = transpStudents.map((s, idx) => {
      const base = [
        (s.identificacaoUnica && s.identificacaoUnica !== s.nome) ? s.identificacaoUnica : '-',
        s.nome,
        formatCPF(s.cpf),
        getStudentTurmasList(s).join(', '),
        s.zonaResidencia || '-',
        cleanMeaningfulText(s.poderPublicoResponsavel) || 'Municipal',
        cleanMeaningfulText(s.tipoVeiculoTransporte) || 'Rodoviário'
      ];
      return ctx.isMultiSchool
        ? [idx + 1, s.schoolName || '-', ...base]
        : [idx + 1, ...base];
    });

    autoTable(doc, {
      startY,
      head: [headRow],
      body: tableData,
      styles: { fontSize: 7, font: fontName, cellPadding: 2 },
      headStyles: { fillColor: [217, 119, 6], textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [254, 243, 199] },
    });

    applyQuickPdfFooter(doc, fontName, ctx);
    doc.save(`relatorio_transporte_escolar_${ctx.schoolName.toLowerCase().replace(/\s+/g, '_')}_${year}.pdf`);
    setIsExportMenuOpen(false);
  };

  return (
    <div className="space-y-6">
      
      {/* 1. INFORMATIVE METRIC CARDS (CARD CAROUSEL / GRID) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        
        {/* Total Students Card */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Total de Alunos</span>
            <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-slate-900 leading-none">{stats.total}</div>
            <div className="flex items-center space-x-2 mt-2 text-[11px] text-slate-600">
              <span className="text-blue-700 font-bold">{stats.masc} Masc ({stats.mascPct}%)</span>
              <span>•</span>
              <span className="text-pink-700 font-bold">{stats.fem} Fem ({stats.femPct}%)</span>
            </div>
          </div>
        </div>

        {/* Special Education EE & AEE Card */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Inclusão & Acessibilidade</span>
            <div className="w-8 h-8 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center font-bold">
              <HeartHandshake className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="flex items-baseline justify-between">
              <div>
                <span className="text-2xl font-black text-purple-900 leading-none">{stats.uniqueInclusionCount}</span>
                <span className="text-[10px] font-bold text-purple-700 ml-1 uppercase">Alunos Únicos</span>
              </div>
              <span className="text-[10px] text-slate-500 font-medium">({stats.total > 0 ? Math.round((stats.uniqueInclusionCount / stats.total) * 100) : 0}%)</span>
            </div>
            <div className="flex items-center space-x-1.5 mt-2 text-[10px] text-slate-600 font-semibold flex-wrap">
              <span className="text-blue-700 font-bold" title="Deficiências e Autismo/TEA">{stats.deficienciasCount} PCD/TEA</span>
              <span>•</span>
              <span className="text-indigo-700 font-bold" title="Transtornos Específicos">{stats.transtornosCount} Transt.</span>
              <span>•</span>
              <span className="text-purple-700 font-bold" title="Atendimento AEE">{stats.aeeCount} AEE</span>
            </div>
          </div>
        </div>

        {/* School Transport Card */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Transporte Escolar</span>
            <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold">
              <Bus className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-slate-900 leading-none">{stats.transporte}</div>
            <div className="flex items-center space-x-1.5 mt-2 text-[11px] text-amber-800 font-semibold">
              <span>{stats.transportePct}% utilizam</span>
            </div>
          </div>
        </div>

        {/* Residence Zone Card */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Zona de Residência</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
              <MapPin className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="flex items-baseline space-x-2">
              <span className="text-xl font-bold text-emerald-800">{stats.rural} Rural</span>
              <span className="text-xs text-slate-400">/</span>
              <span className="text-sm font-semibold text-slate-700">{stats.urbana} Urbana</span>
            </div>
            <div className="text-[11px] text-slate-500 font-medium mt-1">
              {stats.ruralPct}% Z. Rural | {stats.urbanaPct}% Z. Urbana
            </div>
          </div>
        </div>

        {/* Full-Time Schedule Card */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Tempo Integral</span>
            <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-black text-slate-900 leading-none">{stats.integral}</div>
            <div className="text-[11px] text-indigo-700 font-semibold mt-2">
              {stats.integralPct}% matriculados
            </div>
          </div>
        </div>

      </div>

      {/* 2. RICH FILTER BAR (Estilo Corpo Docente) */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 text-slate-800 shadow-xs space-y-3">
        
        {/* Upper control row */}
        <div className="flex flex-col md:flex-row items-center justify-between gap-3">
          
          {/* Search Input */}
          <div className="relative w-full md:w-96">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              type="text"
              placeholder="Buscar aluno por Nome, CPF, ID INEP ou Turma..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-blue-500 placeholder:text-slate-400 font-medium"
            />
            {search && (
              <button 
                onClick={() => setSearch('')}
                className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Quick Counter (Simple clean label as requested) */}
          <div className="flex items-center space-x-2 text-xs">
            <span className="px-3 py-1.5 rounded-xl bg-blue-50 text-blue-700 font-black border border-blue-200 flex items-center space-x-1.5 shadow-2xs">
              <UserCheck className="w-4 h-4 text-blue-600" />
              <span>{filteredStudents.length} Alunos</span>
            </span>
            {activeFiltersCount > 0 && (
              <button
                onClick={clearAllFilters}
                className="flex items-center space-x-1 px-2.5 py-1 bg-red-50 text-red-600 hover:bg-red-100 rounded-lg font-semibold text-[11px] border border-red-200 transition-colors cursor-pointer"
              >
                <X className="w-3 h-3" />
                <span>Limpar Filtros ({activeFiltersCount})</span>
              </button>
            )}
          </div>

          {/* Export Dropdown Menu */}
          <div className="relative shrink-0 w-full md:w-auto">
            <button
              onClick={() => setIsExportMenuOpen(prev => !prev)}
              className="w-full md:w-auto flex items-center justify-between md:justify-start space-x-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Exportar Relatórios</span>
              <ChevronDown className="w-3.5 h-3.5 ml-1 opacity-80" />
            </button>

            {isExportMenuOpen && (
              <div className="absolute right-0 mt-2 w-72 bg-white border border-slate-200 rounded-2xl shadow-xl z-20 overflow-hidden py-1.5 text-xs text-slate-700">
                <div className="px-3 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  Relatórios em PDF Oficial
                </div>

                <button
                  onClick={() => {
                    setIsReportModalOpen(true);
                    setIsExportMenuOpen(false);
                  }}
                  className="w-full text-left px-3.5 py-2.5 bg-blue-50/80 hover:bg-blue-100/90 text-blue-900 font-extrabold flex items-center space-x-2.5 border-y border-blue-100 transition-colors cursor-pointer"
                >
                  <PrinterIcon className="w-4.5 h-4.5 text-blue-600 shrink-0" />
                  <div>
                    <p className="text-xs font-bold text-blue-950">Central de Relatórios PDF</p>
                    <p className="text-[10px] text-blue-700 font-medium">Opções Modo Retrato e Paisagem</p>
                  </div>
                </button>

                <button
                  onClick={handleExportPDFGeral}
                  className="w-full text-left px-3.5 py-2 hover:bg-slate-100 flex items-center space-x-2 transition-colors cursor-pointer"
                >
                  <FileText className="w-4 h-4 text-blue-600 shrink-0" />
                  <div>
                    <p className="font-semibold text-slate-800">Relatório Geral (PDF)</p>
                    <p className="text-[10px] text-slate-500">Lista completa dos alunos</p>
                  </div>
                </button>

                <button
                  onClick={handleExportPDFEspecial}
                  className="w-full text-left px-3.5 py-2 hover:bg-slate-100 flex items-center space-x-2 transition-colors cursor-pointer"
                >
                  <HeartHandshake className="w-4 h-4 text-purple-600 shrink-0" />
                  <div>
                    <p className="font-semibold text-slate-800">Ed. Especial & SAEB (PDF)</p>
                    <p className="text-[10px] text-slate-500">Alunos PNE, AEE e Acessibilidade</p>
                  </div>
                </button>

                <button
                  onClick={handleExportPDFTransporte}
                  className="w-full text-left px-3.5 py-2 hover:bg-slate-100 flex items-center space-x-2 transition-colors cursor-pointer"
                >
                  <Bus className="w-4 h-4 text-amber-600 shrink-0" />
                  <div>
                    <p className="font-semibold text-slate-800">Transporte Escolar (PDF)</p>
                    <p className="text-[10px] text-slate-500">Usuários de transporte público</p>
                  </div>
                </button>

                <div className="my-1 border-t border-slate-100" />
                <div className="px-3 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  Formatos Planilha
                </div>

                <button
                  onClick={handleExportExcel}
                  className="w-full text-left px-3.5 py-2 hover:bg-slate-100 flex items-center space-x-2 transition-colors cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="font-semibold text-slate-800">Planilha Excel (.xlsx)</span>
                </button>

                <button
                  onClick={handleExportCSV}
                  className="w-full text-left px-3.5 py-2 hover:bg-slate-100 flex items-center space-x-2 transition-colors cursor-pointer"
                >
                  <FileCode className="w-4 h-4 text-slate-600 shrink-0" />
                  <span className="font-semibold text-slate-800">Arquivo CSV (.csv)</span>
                </button>
              </div>
            )}
          </div>

        </div>

        {/* Multi-Select Pills Section (Estilo Corpo Docente) */}
        <div className="pt-3 border-t border-slate-200 space-y-3">

          {/* Filter Group: Etapa de Ensino */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1">
                <Filter className="w-3 h-3 text-indigo-600" />
                Filtrar por Etapa de Ensino ({selectedStages.size}/{STAGE_OPTIONS.length})
              </span>
              <div className="flex items-center space-x-2 text-[10px]">
                <button 
                  onClick={() => setSelectedStages(new Set(STAGE_OPTIONS.map(s => s.id)))}
                  className="text-indigo-600 font-bold hover:underline cursor-pointer"
                >
                  Marcar Todas
                </button>
                <span className="text-slate-300">•</span>
                <button 
                  onClick={() => setSelectedStages(new Set())}
                  className="text-slate-500 font-bold hover:underline cursor-pointer"
                >
                  Desmarcar Todas
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {STAGE_OPTIONS.map(opt => {
                const active = selectedStages.has(opt.id);
                return (
                  <button
                    key={opt.id}
                    onClick={() => {
                      setSelectedStages(prev => {
                        const next = new Set(prev);
                        if (next.has(opt.id)) next.delete(opt.id);
                        else next.add(opt.id);
                        return next;
                      });
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer border ${
                      active 
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs' 
                        : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Filter Group: Série / Ano Escolar (inclui alunos Multi em sua série real + Toggle Detalhar Turmas por Série) */}
          {studentSeriesMeta.catalog.length > 0 && (
            <div className="space-y-2 bg-indigo-50/50 border border-indigo-200/80 rounded-xl p-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-extrabold text-indigo-950 uppercase tracking-wider flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-indigo-600" />
                    Filtrar por Série / Ano Escolar (Inclui alunos de turmas Multi)
                  </span>
                  {(selectedSeriesKeys.size > 0 || selectedSeriesTurmaKeys.size > 0) && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSeriesKeys(new Set());
                        setSelectedSeriesTurmaKeys(new Set());
                      }}
                      className="text-[10px] font-extrabold text-red-600 hover:underline cursor-pointer"
                    >
                      Mostrar Todas
                    </button>
                  )}
                </div>

                {/* Toggle Detalhar Turmas por Série */}
                <button
                  type="button"
                  onClick={() => setDetailTurmasBySeries(prev => !prev)}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-[11px] font-extrabold border transition-all cursor-pointer self-start sm:self-auto ${
                    detailTurmasBySeries
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                      : 'bg-white text-indigo-900 border-indigo-200 hover:bg-indigo-100/70'
                  }`}
                  title="Quando ativo, exibe as turmas dentro de cada série (inclusive turmas Multi, contando apenas os alunos daquela série)"
                >
                  <span
                    className={`w-7 h-4 rounded-full relative transition-colors flex items-center px-0.5 ${
                      detailTurmasBySeries ? 'bg-indigo-400' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`w-3 h-3 rounded-full bg-white shadow transition-transform ${
                        detailTurmasBySeries ? 'translate-x-3' : 'translate-x-0'
                      }`}
                    />
                  </span>
                  <span>Detalhar Turmas por Série</span>
                </button>
              </div>

              {!detailTurmasBySeries ? (
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSeriesKeys(new Set());
                      setSelectedSeriesTurmaKeys(new Set());
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-extrabold border transition-all cursor-pointer ${
                      selectedSeriesKeys.size === 0 && selectedSeriesTurmaKeys.size === 0
                        ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    Todas ({students.length})
                  </button>
                  {studentSeriesMeta.catalog.map(item => {
                    const isActive = selectedSeriesKeys.has(item.seriesKey);
                    return (
                      <button
                        key={item.seriesKey}
                        type="button"
                        onClick={() => {
                          setSelectedSeriesTurmaKeys(new Set());
                          setSelectedSeriesKeys(prev => {
                            const next = new Set(prev);
                            if (next.has(item.seriesKey)) next.delete(item.seriesKey);
                            else next.add(item.seriesKey);
                            return next;
                          });
                        }}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-all cursor-pointer flex items-center gap-1 ${
                          isActive
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                            : 'bg-white text-slate-800 border-indigo-200 hover:bg-indigo-100/60'
                        }`}
                        title={`${item.seriesLabel}: ${item.totalCount} alunos${item.fromMultiCount > 0 ? ` (inclui ${item.fromMultiCount} vindos de Multi)` : ''}`}
                      >
                        <span>{item.shortLabel}</span>
                        <span
                          className={`px-1.5 py-0.2 rounded text-[10px] font-black ${
                            isActive ? 'bg-indigo-500 text-white' : 'bg-indigo-100 text-indigo-800'
                          }`}
                        >
                          {item.totalCount}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {studentSeriesMeta.catalog.map(item => {
                    const wholeSeriesActive = selectedSeriesKeys.has(item.seriesKey);
                    return (
                      <div
                        key={item.seriesKey}
                        className="bg-white border border-indigo-100 rounded-xl p-2 flex flex-wrap items-center gap-1.5"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            // Clear individual turma picks of this series when toggling whole series
                            setSelectedSeriesTurmaKeys(prev => {
                              const next = new Set(prev);
                              item.turmasList.forEach(tl => next.delete(`${item.seriesKey}:::${tl.turmaName}`));
                              return next;
                            });
                            setSelectedSeriesKeys(prev => {
                              const next = new Set(prev);
                              if (next.has(item.seriesKey)) next.delete(item.seriesKey);
                              else next.add(item.seriesKey);
                              return next;
                            });
                          }}
                          className={`px-2.5 py-1 rounded-lg text-xs font-extrabold border transition-all cursor-pointer flex items-center gap-1 ${
                            wholeSeriesActive
                              ? 'bg-indigo-700 text-white border-indigo-700 shadow-2xs'
                              : 'bg-indigo-50 text-indigo-950 border-indigo-200 hover:bg-indigo-100'
                          }`}
                        >
                          <span>{item.shortLabel} (Total)</span>
                          <span
                            className={`px-1.5 rounded text-[10px] font-black ${
                              wholeSeriesActive ? 'bg-indigo-500 text-white' : 'bg-white text-indigo-800'
                            }`}
                          >
                            {item.totalCount}
                          </span>
                        </button>

                        <span className="text-slate-300 text-xs">|</span>

                        {item.turmasList.map(tl => {
                          const compositeKey = `${item.seriesKey}:::${tl.turmaName}`;
                          const turmaActive = selectedSeriesTurmaKeys.has(compositeKey);
                          return (
                            <button
                              key={compositeKey}
                              type="button"
                              onClick={() => {
                                setSelectedSeriesKeys(prev => {
                                  const next = new Set(prev);
                                  next.delete(item.seriesKey);
                                  return next;
                                });
                                setSelectedSeriesTurmaKeys(prev => {
                                  const next = new Set(prev);
                                  if (next.has(compositeKey)) next.delete(compositeKey);
                                  else next.add(compositeKey);
                                  return next;
                                });
                              }}
                              className={`px-2 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer flex items-center gap-1 ${
                                turmaActive
                                  ? 'bg-violet-600 text-white border-violet-600 shadow-2xs'
                                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-violet-50 hover:border-violet-200'
                              }`}
                              title={`Mostrar apenas os ${tl.count} alunos do ${item.shortLabel} que estudam na turma "${tl.turmaName}"`}
                            >
                              <span>{tl.turmaName}</span>
                              {tl.isFromMulti && (
                                <span
                                  className={`px-1 rounded text-[9px] font-extrabold ${
                                    turmaActive ? 'bg-violet-500 text-white' : 'bg-violet-100 text-violet-800'
                                  }`}
                                >
                                  só {item.shortLabel}
                                </span>
                              )}
                              <span
                                className={`px-1.5 rounded text-[10px] font-black ${
                                  turmaActive ? 'bg-violet-800 text-white' : 'bg-slate-200 text-slate-800'
                                }`}
                              >
                                {tl.count}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          
          {/* Filter Group: Turmas */}
          {turmaOptions.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1">
                  <Filter className="w-3 h-3 text-blue-600" />
                  Filtrar por Turmas ({selectedTurmas.size}/{turmaOptions.length})
                </span>
                <div className="flex items-center space-x-2 text-[10px]">
                  <button 
                    onClick={() => setSelectedTurmas(new Set(turmaOptions))}
                    className="text-blue-600 font-bold hover:underline cursor-pointer"
                  >
                    Marcar Todas
                  </button>
                  <span className="text-slate-300">•</span>
                  <button 
                    onClick={() => setSelectedTurmas(new Set())}
                    className="text-slate-500 font-bold hover:underline cursor-pointer"
                  >
                    Desmarcar Todas
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pr-1">
                {turmaOptions.map(t => {
                  const active = selectedTurmas.has(t);
                  return (
                    <button
                      key={t}
                      onClick={() => {
                        setSelectedTurmas(prev => {
                          const next = new Set(prev);
                          if (next.has(t)) next.delete(t);
                          else next.add(t);
                          return next;
                        });
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer border ${
                        active 
                          ? 'bg-blue-600 text-white border-blue-600 shadow-2xs' 
                          : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                      }`}
                    >
                      {t}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Other Filters Row (Pills for Sexo, Zona, Transporte, Deficiências, SAEB, Jornada) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 pt-2 border-t border-slate-100">
            
            {/* Sexo */}
            <div>
              <span className="block text-[11px] font-bold text-slate-600 mb-1">Sexo:</span>
              <div className="flex items-center gap-1">
                {[
                  { key: 'FEMININO', label: 'Feminino' },
                  { key: 'MASCULINO', label: 'Masculino' }
                ].map(item => {
                  const active = selectedSexos.has(item.key);
                  return (
                    <button
                      key={item.key}
                      onClick={() => {
                        setSelectedSexos(prev => {
                          const next = new Set(prev);
                          if (next.has(item.key)) next.delete(item.key);
                          else next.add(item.key);
                          return next;
                        });
                      }}
                      className={`flex-1 py-1 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer text-center border ${
                        active 
                          ? 'bg-pink-600 text-white border-pink-600 shadow-2xs' 
                          : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Zona */}
            <div>
              <span className="block text-[11px] font-bold text-slate-600 mb-1">Zona Residência:</span>
              <div className="flex items-center gap-1">
                {[
                  { key: 'RURAL', label: 'Rural' },
                  { key: 'URBANA', label: 'Urbana' }
                ].map(item => {
                  const active = selectedZonas.has(item.key);
                  return (
                    <button
                      key={item.key}
                      onClick={() => {
                        setSelectedZonas(prev => {
                          const next = new Set(prev);
                          if (next.has(item.key)) next.delete(item.key);
                          else next.add(item.key);
                          return next;
                        });
                      }}
                      className={`flex-1 py-1 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer text-center border ${
                        active 
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs' 
                          : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Transporte */}
            <div>
              <span className="block text-[11px] font-bold text-slate-600 mb-1">Transporte Escolar:</span>
              <div className="flex items-center gap-1">
                {[
                  { key: 'SIM', label: 'Utiliza' },
                  { key: 'NAO', label: 'Não Utiliza' }
                ].map(item => {
                  const active = selectedTransportes.has(item.key);
                  return (
                    <button
                      key={item.key}
                      onClick={() => {
                        setSelectedTransportes(prev => {
                          const next = new Set(prev);
                          if (next.has(item.key)) next.delete(item.key);
                          else next.add(item.key);
                          return next;
                        });
                      }}
                      className={`flex-1 py-1 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer text-center border ${
                        active 
                          ? 'bg-amber-600 text-white border-amber-600 shadow-2xs' 
                          : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Deficiência / TEA / AEE */}
            <div>
              <span className="block text-[11px] font-bold text-slate-600 mb-1">Deficiência / TEA:</span>
              <div className="flex items-center gap-1">
                {[
                  { key: 'SIM', label: 'Com PNE/TEA' },
                  { key: 'NAO', label: 'Sem PNE' }
                ].map(item => {
                  const active = selectedNecessidades.has(item.key);
                  return (
                    <button
                      key={item.key}
                      onClick={() => {
                        setSelectedNecessidades(prev => {
                          const next = new Set(prev);
                          if (next.has(item.key)) next.delete(item.key);
                          else next.add(item.key);
                          return next;
                        });
                      }}
                      className={`flex-1 py-1 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer text-center border ${
                        active 
                          ? 'bg-purple-600 text-white border-purple-600 shadow-2xs' 
                          : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* SAEB */}
            <div>
              <span className="block text-[11px] font-bold text-slate-600 mb-1">Recursos SAEB:</span>
              <div className="flex items-center gap-1">
                {[
                  { key: 'SIM', label: 'Com Recursos' },
                  { key: 'NAO', label: 'Sem Recursos' }
                ].map(item => {
                  const active = selectedSaebs.has(item.key);
                  return (
                    <button
                      key={item.key}
                      onClick={() => {
                        setSelectedSaebs(prev => {
                          const next = new Set(prev);
                          if (next.has(item.key)) next.delete(item.key);
                          else next.add(item.key);
                          return next;
                        });
                      }}
                      className={`flex-1 py-1 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer text-center border ${
                        active 
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs' 
                          : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Jornada */}
            <div>
              <span className="block text-[11px] font-bold text-slate-600 mb-1">Jornada Escolar:</span>
              <div className="flex items-center gap-1">
                {[
                  { key: 'INTEGRAL', label: 'Integral' },
                  { key: 'PARCIAL', label: 'Parcial' }
                ].map(item => {
                  const active = selectedJornadas.has(item.key);
                  return (
                    <button
                      key={item.key}
                      onClick={() => {
                        setSelectedJornadas(prev => {
                          const next = new Set(prev);
                          if (next.has(item.key)) next.delete(item.key);
                          else next.add(item.key);
                          return next;
                        });
                      }}
                      className={`flex-1 py-1 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer text-center border ${
                        active 
                          ? 'bg-blue-600 text-white border-blue-600 shadow-2xs' 
                          : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

          </div>

        </div>

      </div>

      {/* 3. STUDENTS TABLE */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            
            {/* Table Header */}
            <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200 uppercase tracking-wider text-[10px] select-none">
              <tr>
                <th 
                  onClick={() => handleSort('ordem')} 
                  className="py-3 px-3 w-12 text-center cursor-pointer hover:bg-slate-200 transition-colors"
                >
                  <div className="flex items-center justify-center space-x-1">
                    <span>#</span>
                    {sortField === 'ordem' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <ArrowUpDown className="w-3 h-3 opacity-40" />}
                  </div>
                </th>
                
                {/* Column ID INEP */}
                <th 
                  onClick={() => handleSort('id')} 
                  className="py-3 px-3 cursor-pointer hover:bg-slate-200 transition-colors"
                >
                  <div className="flex items-center space-x-1">
                    <span>ID INEP</span>
                    {sortField === 'id' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <ArrowUpDown className="w-3 h-3 opacity-40" />}
                  </div>
                </th>

                {/* Column Name + CPF */}
                <th 
                  onClick={() => handleSort('nome')} 
                  className="py-3 px-4 cursor-pointer hover:bg-slate-200 transition-colors"
                >
                  <div className="flex items-center space-x-1">
                    <span>Nome do Aluno & CPF</span>
                    {sortField === 'nome' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <ArrowUpDown className="w-3 h-3 opacity-40" />}
                  </div>
                </th>

                {/* Column Sexo */}
                <th 
                  onClick={() => handleSort('sexo')} 
                  className="py-3 px-3 text-center cursor-pointer hover:bg-slate-200 transition-colors"
                >
                  <div className="flex items-center justify-center space-x-1">
                    <span>Sexo</span>
                    {sortField === 'sexo' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <ArrowUpDown className="w-3 h-3 opacity-40" />}
                  </div>
                </th>

                {/* Column Zona */}
                <th 
                  onClick={() => handleSort('zona')} 
                  className="py-3 px-3 cursor-pointer hover:bg-slate-200 transition-colors"
                >
                  <div className="flex items-center space-x-1">
                    <span>Zona</span>
                    {sortField === 'zona' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <ArrowUpDown className="w-3 h-3 opacity-40" />}
                  </div>
                </th>

                {/* Column Transporte */}
                <th 
                  onClick={() => handleSort('transporte')} 
                  className="py-3 px-3 cursor-pointer hover:bg-slate-200 transition-colors"
                >
                  <div className="flex items-center space-x-1">
                    <span>Transporte</span>
                    {sortField === 'transporte' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <ArrowUpDown className="w-3 h-3 opacity-40" />}
                  </div>
                </th>

                {/* Column Deficiências / Transtornos / SAEB */}
                <th 
                  onClick={() => handleSort('necessidades')} 
                  className="py-3 px-4 cursor-pointer hover:bg-slate-200 transition-colors"
                >
                  <div className="flex items-center space-x-1">
                    <span>Necessidades / SAEB</span>
                    {sortField === 'necessidades' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <ArrowUpDown className="w-3 h-3 opacity-40" />}
                  </div>
                </th>

                {/* Column Turmas */}
                <th 
                  onClick={() => handleSort('turma')} 
                  className="py-3 px-4 cursor-pointer hover:bg-slate-200 transition-colors"
                >
                  <div className="flex items-center space-x-1">
                    <span>Turmas / Matrículas</span>
                    {sortField === 'turma' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <ArrowUpDown className="w-3 h-3 opacity-40" />}
                  </div>
                </th>

                {/* Column Jornada */}
                <th 
                  onClick={() => handleSort('jornada')} 
                  className="py-3 px-3 cursor-pointer hover:bg-slate-200 transition-colors"
                >
                  <div className="flex items-center space-x-1">
                    <span>Jornada</span>
                    {sortField === 'jornada' ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <ArrowUpDown className="w-3 h-3 opacity-40" />}
                  </div>
                </th>
              </tr>
            </thead>

            {/* Table Body */}
            <tbody className="divide-y divide-slate-100 text-slate-800 font-medium">
              {filteredStudents.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-400">
                    <div className="flex flex-col items-center justify-center space-y-2">
                      <Search className="w-8 h-8 text-slate-300" />
                      <p className="text-sm font-semibold text-slate-600">Nenhum aluno encontrado para os filtros selecionados.</p>
                      <button
                        onClick={clearAllFilters}
                        className="text-xs text-blue-600 hover:underline font-bold cursor-pointer"
                      >
                        Limpar todos os filtros
                      </button>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredStudents.map((st, index) => {
                  const formattedCpfStr = formatCPF(st.cpf);
                  const studentId = (st.identificacaoUnica && st.identificacaoUnica !== st.nome)
                    ? st.identificacaoUnica 
                    : 'Não informado';
                  const hasDef = hasDeficienciaOuAutismo(st) || hasTranstornoAprendizagem(st);
                  const studentHasAee = hasAEE(st);
                  const eeLabel =
                    st.deficiencias?.join(', ') ||
                    st.transtornos?.join(', ') ||
                    cleanMeaningfulText(st.deficienciasRaw) ||
                    cleanMeaningfulText(st.transtornosRaw) ||
                    'Sim';
                  const hasSaeb = st.recursosSaeb && st.recursosSaeb.length > 0;

                  const isIntegral = integralStudentsSet.has(st);

                  return (
                    <tr 
                      key={st.id || index}
                      className="hover:bg-slate-50 transition-colors group cursor-pointer"
                      onClick={() => onSelectStudent(st)}
                    >
                      <td className="py-3 px-3 text-center text-[11px] text-slate-400 font-bold">
                        {index + 1}
                      </td>

                      {/* ID INEP Column */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className="font-mono text-[11px] font-bold text-slate-700 bg-slate-100 group-hover:bg-blue-50 group-hover:text-blue-700 px-2 py-0.5 rounded border border-slate-200 transition-colors">
                          {studentId}
                        </span>
                      </td>

                      {/* Name + CPF Column */}
                      <td className="py-3 px-4">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-bold text-slate-900 group-hover:text-blue-600 transition-colors text-xs leading-tight">
                              {st.nome}
                            </p>
                            {contextHeader.isMultiSchool && st.schoolName && (
                              <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[9px] font-bold">
                                {st.schoolName}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-[11px] text-slate-500 font-normal">
                            <span>CPF: <strong className="text-slate-700 font-semibold">{formattedCpfStr}</strong></span>
                            {st.dataNascimento && (
                              <>
                                <span>•</span>
                                <span>Nasc: <strong className="text-slate-700 font-semibold">{st.dataNascimento}</strong></span>
                              </>
                            )}
                            {st.idade !== undefined && (
                              <span>({st.idade} anos)</span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Sexo */}
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                          (st.sexo || '').toLowerCase().includes('fem')
                            ? 'bg-pink-50 text-pink-700 border border-pink-200'
                            : 'bg-blue-50 text-blue-700 border border-blue-200'
                        }`}>
                          {st.sexo || 'N/A'}
                        </span>
                      </td>

                      {/* Zona */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded font-semibold text-[10px] ${
                          (st.zonaResidencia || '').toLowerCase().includes('rural')
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : 'bg-slate-100 text-slate-700 border border-slate-200'
                        }`}>
                          {st.zonaResidencia || 'N/I'}
                        </span>
                      </td>

                      {/* Transporte */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        {st.transporteEscolar ? (
                          <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-semibold flex items-center w-max space-x-1">
                            <Bus className="w-3 h-3 shrink-0" />
                            <span>
                              {st.tipoVeiculoTransporte || 'Rodoviário'}
                              {st.poderPublicoResponsavel && st.poderPublicoResponsavel !== '--' && st.poderPublicoResponsavel !== '-'
                                ? ` (${st.poderPublicoResponsavel})`
                                : ''}
                            </span>
                          </span>
                        ) : (
                          <span className="text-slate-400 font-normal">Não</span>
                        )}
                      </td>

                      {/* Necessidades / EE / AEE / SAEB */}
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-1 max-w-xs">
                          {/* EE Badge (Educação Especial) */}
                          {(st.hasEE || hasDef) && (
                            <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-900 border border-blue-200 text-[10px] font-bold flex items-center gap-1" title="Educação Especial (EE)">
                              <HeartHandshake className="w-3 h-3 text-blue-700 shrink-0" />
                              <span>EE: {eeLabel}</span>
                            </span>
                          )}

                          {/* AEE Badge (Atendimento Educacional Especializado) */}
                          {studentHasAee && (
                            <span className="px-2 py-0.5 rounded bg-purple-100 text-purple-900 border border-purple-200 text-[10px] font-bold flex items-center gap-1" title="Atendimento Educacional Especializado (AEE)">
                              <Sparkles className="w-3 h-3 text-purple-700 shrink-0" />
                              <span>AEE</span>
                            </span>
                          )}

                          {/* SAEB Badge */}
                          {hasSaeb && (
                            <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-900 border border-indigo-200 text-[10px] font-bold flex items-center gap-1">
                              <span>SAEB ({st.recursosSaeb?.length})</span>
                            </span>
                          )}

                          {!st.hasEE && !hasDef && !studentHasAee && !hasSaeb && (
                            <span className="text-slate-400 text-[11px] font-normal">-</span>
                          )}
                        </div>
                      </td>

                      {/* Turmas / Matrículas */}
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-1 max-w-xs">
                          {getStudentTurmasList(st).map((tName, idx) => {
                            const linkObj = st.allTurmas?.find(t => (t.nomeTurma || '').trim() === tName);
                            const extra = `${tName} ${linkObj?.etapaEnsino || ''} ${linkObj?.tipoAEE || ''}`;
                            const isAeeTag = isClassAEE(undefined, extra);
                            const isCompTag = !isAeeTag && isClassComplementar(undefined, extra);
                            return (
                              <span 
                                key={idx}
                                className={`px-2 py-0.5 rounded font-bold text-[10px] border ${
                                  isAeeTag
                                    ? 'bg-purple-50 text-purple-800 border-purple-200'
                                    : isCompTag
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : tName.toLowerCase().includes('não informada')
                                    ? 'bg-red-50 text-red-700 border-red-200 font-semibold'
                                    : 'bg-slate-100 text-slate-800 border-slate-200'
                                }`}
                              >
                                {tName}
                              </span>
                            );
                          })}
                        </div>
                      </td>

                      {/* Jornada Column */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded font-bold text-[10px] border ${
                          isIntegral 
                            ? 'bg-emerald-100 text-emerald-900 border-emerald-300' 
                            : 'bg-slate-100 text-slate-700 border-slate-200'
                        }`}>
                          {isIntegral ? 'Integral (35h+)' : 'Parcial'}
                        </span>
                      </td>

                    </tr>
                  );
                })
              )}
            </tbody>

          </table>
        </div>

        {/* Table Footer */}
        <div className="bg-slate-50 border-t border-slate-200 px-4 py-3 flex items-center justify-between text-xs text-slate-500 font-medium">
          <span>Exibindo <strong>{filteredStudents.length}</strong> de <strong>{students.length}</strong> alunos</span>
          <span>Ano Letivo: <strong>{year}</strong></span>
        </div>
      </div>

      {/* PDF Reports Generator Modal */}
      <StudentReportsModal
        isOpen={isReportModalOpen}
        onClose={() => setIsReportModalOpen(false)}
        students={filteredStudents}
        classes={classes}
        schoolName={contextHeader.schoolName}
        schoolInep={contextHeader.schoolInep}
        year={year}
        headerConfig={headerConfig}
      />

    </div>
  );
};
