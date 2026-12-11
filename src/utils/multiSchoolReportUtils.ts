import { ClassRecord, SchoolDataset, SchoolInfo, StudentRecord, TeacherRecord } from '../types';
import { fixMojibake, fixMojibakeDeep } from './csvParser';
import { getPcdBreakdown } from './pcdUtils';
import { getDeduplicatedTeachers } from './teacherSubjectUtils';
import { buildStageModalitiesSummary, StageModalitySummary } from './stageModalitiesSummaryUtils';
import { analyzeIntegralAndComplementar } from './integralComplementarUtils';
import { getSchoolDisplayName, getSchoolStatusCategory } from './schoolUtils';
import {
  buildTeacherStageSummaryFromTeachers,
  loadTeacherStagePreferences,
  TeacherStagePreferences,
  TeacherStageSummary
} from './teacherStageSummaryUtils';

export interface MultiSchoolRow {
  schoolId: string;
  schoolName: string;
  apelido?: string;
  codigoInep: string;
  situacao: string;
  statusCategory: 'em_atividade' | 'paralisada' | 'extinta';
  localizacao: string;
  loadedYears: string[];
  hasActiveYearData: boolean;
  studentsCount: number;
  enrollmentsCount: number;
  classesCount: number;
  teachersCount: number;
  integralCount: number;
  complementarCount: number;
  eeCount: number;
  transtornosCount: number;
  aeeCount: number;
  inclusionCount: number;
  transportCount: number;
  ruralCount: number;
  urbanCount: number;
}

export interface YearlyNetworkSnapshot {
  year: string;
  schoolsLoadedCount: number;
  studentsCount: number;
  enrollmentsCount: number;
  classesCount: number;
  teachersUniqueCount: number;
  teachersBySchoolCount: number;
  integralCount: number;
  complementarCount: number;
  inclusionCount: number;
  eeCount: number;
  aeeCount: number;
  transportCount: number;
  ruralCount: number;
  crecheCount: number;
  preEscolaCount: number;
  anosIniciaisCount: number;
  anosFinaisCount: number;
  ejaCount: number;
}

export interface StageChartPoint {
  name: string;
  fullName: string;
  parcial: number;
  integral: number;
  total: number;
  turmas: number;
}

export interface TopSchoolChartPoint {
  name: string;
  shortName: string;
  alunos: number;
  integral: number;
  inclusao: number;
}

export interface ProfileRatioItem {
  group: string;
  primaryLabel: string;
  primaryValue: number;
  primaryColor: string;
  secondaryLabel: string;
  secondaryValue: number;
  secondaryColor: string;
  total: number;
}

export interface MultiSchoolNetworkReport {
  activeYear: string;
  totalSchools: number;
  schoolsWithDataCount: number;
  schoolsWithoutDataCount: number;
  schoolsWithAnyDatasetCount: number;
  activeSchoolsCount: number;
  paralisadasCount: number;
  extintasCount: number;
  totalUniqueStudents: number;
  totalEnrollments: number;
  totalClasses: number;
  totalTeachersUnique: number;
  totalTeachersBySchool: number;
  integralCount: number;
  directIntegralCount: number;
  composedIntegralCount: number;
  complementarCount: number;
  eeCount: number;
  transtornosCount: number;
  aeeCount: number;
  uniqueInclusionCount: number;
  soPcdSemTranstornoCount: number;
  transportCount: number;
  ruralCount: number;
  urbanCount: number;
  stageSummary: StageModalitySummary;
  teacherStageSummaryUnique: TeacherStageSummary;
  teacherStageSummaryBySchool: TeacherStageSummary;
  schoolRows: MultiSchoolRow[];
  yearlySnapshots: YearlyNetworkSnapshot[];
  stageChartData: StageChartPoint[];
  topSchoolsChartData: TopSchoolChartPoint[];
  profileChartData: ProfileRatioItem[];
}

function normalizeText(val?: string): string {
  return (val || '').trim().toLowerCase();
}

function dedupeClassesFromSchools(
  schoolDatasetPairs: Array<{ school: SchoolInfo; dataset: SchoolDataset }>
): ClassRecord[] {
  const dedupedClassesMap = new Map<string, ClassRecord>();
  schoolDatasetPairs.forEach(({ school, dataset }) => {
    const sName = fixMojibake(school.nome || '');
    const sInep = school.codigoInep || '';
    (dataset.classes || []).forEach(c => {
      const enriched: ClassRecord = {
        ...c,
        schoolName: c.schoolName || sName,
        schoolInep: c.schoolInep || sInep
      };
      const code = (enriched.codigoTurma || '').trim();
      const schKey = normalizeText(enriched.schoolName);
      const key = code
        ? code.length > 4
          ? `code:${code}`
          : `code:${schKey}|${code}`
        : `name:${schKey}|${normalizeText(enriched.nomeTurma)}`;
      if (!dedupedClassesMap.has(key)) {
        dedupedClassesMap.set(key, enriched);
      }
    });
  });
  return Array.from(dedupedClassesMap.values());
}

function consolidateYearDatasetFromSchools(
  schools: SchoolInfo[],
  year: string
): {
  schoolsLoadedCount: number;
  students: StudentRecord[];
  enrollmentsCount: number;
  classes: ClassRecord[];
  teachersUnique: TeacherRecord[];
  teachersBySchoolList: TeacherRecord[];
  teachersBySchoolCount: number;
} {
  const pairs = schools
    .map(school => ({ school, dataset: school.datasets?.[year] }))
    .filter((item): item is { school: SchoolInfo; dataset: SchoolDataset } => {
      if (!item.dataset) return false;
      const ds = item.dataset;
      return (
        (ds.students?.length || 0) > 0 ||
        (ds.classes?.length || 0) > 0 ||
        (ds.teachers?.length || 0) > 0
      );
    });

  const students = pairs.flatMap(({ school, dataset }) =>
    (dataset.students || []).map(st => ({
      ...st,
      schoolName: st.schoolName || fixMojibake(school.nome),
      schoolInep: st.schoolInep || school.codigoInep
    }))
  );

  const enrollmentsCount = pairs.reduce(
    (sum, { dataset }) => sum + (dataset.studentEnrollmentsCount || dataset.students?.length || 0),
    0
  );

  const classes = dedupeClassesFromSchools(pairs);

  const teachersBySchoolList = pairs.flatMap(({ school, dataset }) =>
    getDeduplicatedTeachers(dataset.teachers || []).map(t => ({
      ...t,
      schoolName: t.schoolName || fixMojibake(school.nome),
      schoolInep: t.schoolInep || school.codigoInep,
      turmaCompPairs: t.turmaCompPairs?.map(p => ({
        ...p,
        schoolName: p.schoolName || t.schoolName || fixMojibake(school.nome),
        schoolInep: p.schoolInep || t.schoolInep || school.codigoInep
      }))
    }))
  );

  const teachersUnique = getDeduplicatedTeachers(teachersBySchoolList);

  return {
    schoolsLoadedCount: pairs.length,
    students,
    enrollmentsCount,
    classes,
    teachersUnique,
    teachersBySchoolList,
    teachersBySchoolCount: teachersBySchoolList.length
  };
}

function shortenSchoolLabel(name: string, maxChars = 26): string {
  const cleaned = fixMojibake(name || 'Escola')
    .replace(/^ESCOLA\s+MUNICIPAL\s+(DE\s+EDUCA[ÇC][ÃA]O\s+B[ÁA]SICA\s+)?/i, 'E.M. ')
    .replace(/^CENTRO\s+DE\s+EDUCA[ÇC][ÃA]O\s+INFANTIL\s+/i, 'CEI ')
    .replace(/^CRECHE\s+MUNICIPAL\s+/i, 'Creche ')
    .trim();
  if (cleaned.length <= maxChars) return cleaned;
  return `${cleaned.slice(0, maxChars - 1).trimEnd()}…`;
}

export function buildMultiSchoolNetworkReport(
  rawSchools: SchoolInfo[],
  activeYear: string,
  activeConsolidatedDataset?: SchoolDataset,
  teacherStagePrefs?: Partial<TeacherStagePreferences>
): MultiSchoolNetworkReport {
  const resolvedTeacherPrefs = teacherStagePrefs || loadTeacherStagePreferences();
  const schools = fixMojibakeDeep(rawSchools || []);

  // Build active-year consolidated records from the schools (fallback to passed consolidatedDataset if empty)
  const activeFromSchools = consolidateYearDatasetFromSchools(schools, activeYear);
  const usePassedDataset =
    activeConsolidatedDataset &&
    (activeConsolidatedDataset.students?.length || 0) >= activeFromSchools.students.length &&
    (activeConsolidatedDataset.classes?.length || 0) >= activeFromSchools.classes.length;

  const activeStudents = usePassedDataset
    ? fixMojibakeDeep(activeConsolidatedDataset!.students || [])
    : activeFromSchools.students;
  const activeClasses = usePassedDataset
    ? fixMojibakeDeep(activeConsolidatedDataset!.classes || [])
    : activeFromSchools.classes;
  const activeTeachers = usePassedDataset
    ? getDeduplicatedTeachers(fixMojibakeDeep(activeConsolidatedDataset!.teachers || []))
    : activeFromSchools.teachersUnique;
  const activeTeachersBySchoolList = usePassedDataset && activeConsolidatedDataset?.teachersBySchool?.length
    ? fixMojibakeDeep(activeConsolidatedDataset.teachersBySchool)
    : activeFromSchools.teachersBySchoolList.length > 0
    ? activeFromSchools.teachersBySchoolList
    : activeTeachers;
  const activeTeachersBySchool = usePassedDataset
    ? activeConsolidatedDataset!.teachersSchoolEnrollmentsCount ||
      activeConsolidatedDataset!.teachersBySchool?.length ||
      activeTeachers.length
    : activeFromSchools.teachersBySchoolCount;
  const activeEnrollments = usePassedDataset
    ? activeConsolidatedDataset!.studentEnrollmentsCount || activeStudents.length
    : activeFromSchools.enrollmentsCount;

  const stageSummary = buildStageModalitiesSummary(activeClasses, activeStudents, activeTeachers);
  const teacherStageSummaryUnique = buildTeacherStageSummaryFromTeachers(activeTeachers, {
    mode: 'cpf_unico',
    fallbackSchoolName: 'Rede Municipal',
    preferences: resolvedTeacherPrefs
  });
  const teacherStageSummaryBySchool = buildTeacherStageSummaryFromTeachers(activeTeachersBySchoolList, {
    mode: 'por_escola',
    fallbackSchoolName: 'Rede Municipal',
    preferences: resolvedTeacherPrefs
  });
  const pcdInfo = getPcdBreakdown(activeStudents);

  const integralCount =
    stageSummary.crecheIntegral.students.length +
    stageSummary.preEscolaIntegral.students.length +
    stageSummary.anosIniciaisIntegral.students.length +
    stageSummary.anosFinaisIntegral.students.length;

  const directIntegralCount =
    (stageSummary.crecheIntegral.directIntegralStudentsCount || 0) +
    (stageSummary.preEscolaIntegral.directIntegralStudentsCount || 0) +
    (stageSummary.anosIniciaisIntegral.directIntegralStudentsCount || 0) +
    (stageSummary.anosFinaisIntegral.directIntegralStudentsCount || 0);

  const composedIntegralCount =
    (stageSummary.crecheIntegral.composedIntegralStudentsCount || 0) +
    (stageSummary.preEscolaIntegral.composedIntegralStudentsCount || 0) +
    (stageSummary.anosIniciaisIntegral.composedIntegralStudentsCount || 0) +
    (stageSummary.anosFinaisIntegral.composedIntegralStudentsCount || 0);

  const transportCount = activeStudents.filter(s => s.transporteEscolar).length;
  const ruralCount = activeStudents.filter(s => normalizeText(s.zonaResidencia).includes('rural')).length;
  const urbanCount = Math.max(0, activeStudents.length - ruralCount);

  // Build School-by-School Rows for ALL selected/loaded schools
  const schoolRows: MultiSchoolRow[] = schools.map(school => {
    const statusCategory = getSchoolStatusCategory(school);
    const loadedYears = Object.entries(school.datasets || {})
      .filter(([, ds]) => ds && ((ds.students?.length || 0) > 0 || (ds.classes?.length || 0) > 0 || (ds.teachers?.length || 0) > 0))
      .map(([yr]) => yr)
      .sort();

    const ds = school.datasets?.[activeYear];
    const dsStudents = ds?.students || [];
    const dsClasses = ds?.classes || [];
    const dsTeachers = getDeduplicatedTeachers(ds?.teachers || []);
    const hasActiveYearData = Boolean(
      ds && (dsStudents.length > 0 || dsClasses.length > 0 || dsTeachers.length > 0)
    );

    const dsPcd = getPcdBreakdown(dsStudents);
    const dsIntegralComp = analyzeIntegralAndComplementar(dsStudents, dsClasses, dsTeachers);
    const dsRural = dsStudents.filter(s => normalizeText(s.zonaResidencia).includes('rural')).length;

    return {
      schoolId: school.id,
      schoolName: fixMojibake(school.nome || 'Escola'),
      apelido: school.apelido ? fixMojibake(school.apelido) : undefined,
      codigoInep: school.codigoInep || '-',
      situacao:
        school.situacaoFuncionamento ||
        (statusCategory === 'em_atividade' ? 'Em atividade' : statusCategory === 'paralisada' ? 'Paralisada' : 'Extinta'),
      statusCategory,
      localizacao: school.localizacao || (dsRural > dsStudents.length / 2 && dsStudents.length > 0 ? 'Rural' : 'Urbana'),
      loadedYears,
      hasActiveYearData,
      studentsCount: dsStudents.length,
      enrollmentsCount: ds?.studentEnrollmentsCount || dsStudents.length,
      classesCount: dsClasses.length,
      teachersCount: dsTeachers.length,
      integralCount: dsIntegralComp.totalIntegralStudents.length,
      complementarCount: dsIntegralComp.complementarUniqueStudents.length,
      eeCount: dsPcd.educacaoEspecialCount,
      transtornosCount: dsPcd.transtornosCount,
      aeeCount: dsPcd.aeeCount,
      inclusionCount: dsPcd.uniqueInclusionCount,
      transportCount: dsStudents.filter(s => s.transporteEscolar).length,
      ruralCount: dsRural,
      urbanCount: Math.max(0, dsStudents.length - dsRural)
    };
  });

  // Sort: loaded in active year descending by students, then active schools without data, then paralisada/extinta
  schoolRows.sort((a, b) => {
    if (a.hasActiveYearData !== b.hasActiveYearData) return a.hasActiveYearData ? -1 : 1;
    if (a.studentsCount !== b.studentsCount) return b.studentsCount - a.studentsCount;
    const catWeight = { em_atividade: 0, paralisada: 1, extinta: 2 };
    if (catWeight[a.statusCategory] !== catWeight[b.statusCategory]) {
      return catWeight[a.statusCategory] - catWeight[b.statusCategory];
    }
    return (a.apelido || a.schoolName).localeCompare(b.apelido || b.schoolName, 'pt-BR');
  });

  // Build Yearly Snapshots across ALL loaded datasets (every year across all schools)
  const allLoadedYears = Array.from(
    new Set(
      schools.flatMap(s =>
        Object.entries(s.datasets || {})
          .filter(([, ds]) => ds && ((ds.students?.length || 0) > 0 || (ds.classes?.length || 0) > 0 || (ds.teachers?.length || 0) > 0))
          .map(([yr]) => yr)
      )
    )
  ).sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));

  const yearlySnapshots: YearlyNetworkSnapshot[] = allLoadedYears.map(yr => {
    const agg = consolidateYearDatasetFromSchools(schools, yr);
    const yrStage = buildStageModalitiesSummary(agg.classes, agg.students, agg.teachersUnique);
    const yrPcd = getPcdBreakdown(agg.students);

    const yrIntegral =
      yrStage.crecheIntegral.students.length +
      yrStage.preEscolaIntegral.students.length +
      yrStage.anosIniciaisIntegral.students.length +
      yrStage.anosFinaisIntegral.students.length;

    return {
      year: yr,
      schoolsLoadedCount: agg.schoolsLoadedCount,
      studentsCount: agg.students.length,
      enrollmentsCount: agg.enrollmentsCount,
      classesCount: agg.classes.length,
      teachersUniqueCount: agg.teachersUnique.length,
      teachersBySchoolCount: agg.teachersBySchoolCount,
      integralCount: yrIntegral,
      complementarCount: yrStage.atividadeComplementarTotal.students.length,
      inclusionCount: yrPcd.uniqueInclusionCount,
      eeCount: yrPcd.educacaoEspecialCount,
      aeeCount: yrPcd.aeeCount,
      transportCount: agg.students.filter(s => s.transporteEscolar).length,
      ruralCount: agg.students.filter(s => normalizeText(s.zonaResidencia).includes('rural')).length,
      crecheCount: yrStage.crecheTotal.students.length,
      preEscolaCount: yrStage.preEscolaTotal.students.length,
      anosIniciaisCount: yrStage.anosIniciaisTotal.students.length,
      anosFinaisCount: yrStage.anosFinaisTotal.students.length,
      ejaCount: yrStage.ejaTotal.students.length
    };
  });

  // Chart 1: Stage & Modality Distribution
  const stageChartData: StageChartPoint[] = [
    {
      name: 'Creche',
      fullName: 'Educação Infantil — Creche',
      parcial: stageSummary.crecheParcial.students.length,
      integral: stageSummary.crecheIntegral.students.length,
      total: stageSummary.crecheTotal.students.length,
      turmas: stageSummary.crecheTotal.classes.length
    },
    {
      name: 'Pré-Escola',
      fullName: 'Educação Infantil — Pré-escola',
      parcial: stageSummary.preEscolaParcial.students.length,
      integral: stageSummary.preEscolaIntegral.students.length,
      total: stageSummary.preEscolaTotal.students.length,
      turmas: stageSummary.preEscolaTotal.classes.length
    },
    {
      name: 'Fund. I (1º-5º)',
      fullName: 'Ensino Fundamental — Anos Iniciais',
      parcial: stageSummary.anosIniciaisRegular.students.length,
      integral: stageSummary.anosIniciaisIntegral.students.length,
      total: stageSummary.anosIniciaisTotal.students.length,
      turmas: stageSummary.anosIniciaisTotal.classes.length
    },
    {
      name: 'Fund. II (6º-9º)',
      fullName: 'Ensino Fundamental — Anos Finais',
      parcial: stageSummary.anosFinaisRegular.students.length,
      integral: stageSummary.anosFinaisIntegral.students.length,
      total: stageSummary.anosFinaisTotal.students.length,
      turmas: stageSummary.anosFinaisTotal.classes.length
    },
    {
      name: 'EJA',
      fullName: 'Educação de Jovens e Adultos',
      parcial: stageSummary.ejaTotal.students.length,
      integral: 0,
      total: stageSummary.ejaTotal.students.length,
      turmas: stageSummary.ejaTotal.classes.length
    },
    {
      name: 'Ativ. Compl.',
      fullName: 'Atividade Complementar (Contraturno)',
      parcial: stageSummary.atividadeComplementarParcialUnder35h.students.length,
      integral: stageSummary.atividadeComplementarIntegral35h.students.length,
      total: stageSummary.atividadeComplementarTotal.students.length,
      turmas: stageSummary.atividadeComplementarTotal.classes.length
    },
    {
      name: 'AEE',
      fullName: 'Atendimento Educacional Especializado',
      parcial: stageSummary.aeeAtendimento.students.length,
      integral: 0,
      total: stageSummary.aeeAtendimento.students.length,
      turmas: stageSummary.aeeAtendimento.classes.length
    }
  ];

  // Chart 2: Top Schools in Active Year (up to 12 schools with students)
  const topSchoolsChartData: TopSchoolChartPoint[] = schoolRows
    .filter(r => r.studentsCount > 0)
    .slice(0, 12)
    .map(r => {
      const displayName = getSchoolDisplayName({
        id: r.schoolId,
        nome: r.schoolName,
        apelido: r.apelido,
        municipio: '',
        uf: '',
        datasets: {}
      });
      return {
        name: displayName,
        shortName: shortenSchoolLabel(displayName, 24),
        alunos: r.studentsCount,
        integral: r.integralCount,
        inclusao: r.inclusionCount
      };
    });

  // Chart 3: Network Profile Ratios
  const partialCount = Math.max(0, activeStudents.length - integralCount);
  const nonTransportCount = Math.max(0, activeStudents.length - transportCount);
  const profileChartData: ProfileRatioItem[] = [
    {
      group: 'Jornada Escolar',
      primaryLabel: 'Tempo Integral (35h+)',
      primaryValue: integralCount,
      primaryColor: '#059669',
      secondaryLabel: 'Jornada Parcial',
      secondaryValue: partialCount,
      secondaryColor: '#94a3b8',
      total: activeStudents.length
    },
    {
      group: 'Zona de Residência',
      primaryLabel: 'Zona Rural',
      primaryValue: ruralCount,
      primaryColor: '#d97706',
      secondaryLabel: 'Zona Urbana',
      secondaryValue: urbanCount,
      secondaryColor: '#2563eb',
      total: activeStudents.length
    },
    {
      group: 'Transporte Escolar',
      primaryLabel: 'Usa Transporte',
      primaryValue: transportCount,
      primaryColor: '#0284c7',
      secondaryLabel: 'Não Utiliza',
      secondaryValue: nonTransportCount,
      secondaryColor: '#cbd5e1',
      total: activeStudents.length
    },
    {
      group: 'Educação Inclusiva',
      primaryLabel: 'Ed. Especial (PCD/TEA)',
      primaryValue: pcdInfo.educacaoEspecialCount,
      primaryColor: '#7c3aed',
      secondaryLabel: 'Transtornos (TDAH/Etc)',
      secondaryValue: pcdInfo.transtornosCount,
      secondaryColor: '#ec4899',
      total: Math.max(pcdInfo.uniqueInclusionCount, pcdInfo.educacaoEspecialCount + pcdInfo.transtornosCount)
    }
  ];

  const schoolsWithDataCount = schoolRows.filter(r => r.hasActiveYearData).length;

  return {
    activeYear,
    totalSchools: schools.length,
    schoolsWithDataCount,
    schoolsWithoutDataCount: schools.length - schoolsWithDataCount,
    schoolsWithAnyDatasetCount: schoolRows.filter(r => r.loadedYears.length > 0).length,
    activeSchoolsCount: schoolRows.filter(r => r.statusCategory === 'em_atividade').length,
    paralisadasCount: schoolRows.filter(r => r.statusCategory === 'paralisada').length,
    extintasCount: schoolRows.filter(r => r.statusCategory === 'extinta').length,
    totalUniqueStudents: activeStudents.length,
    totalEnrollments: activeEnrollments,
    totalClasses: stageSummary.totalAllActiveClasses.length,
    totalTeachersUnique: activeTeachers.length,
    totalTeachersBySchool: activeTeachersBySchool,
    integralCount,
    directIntegralCount,
    composedIntegralCount,
    complementarCount: stageSummary.atividadeComplementarTotal.students.length,
    eeCount: pcdInfo.educacaoEspecialCount,
    transtornosCount: pcdInfo.transtornosCount,
    aeeCount: pcdInfo.aeeCount,
    uniqueInclusionCount: pcdInfo.uniqueInclusionCount,
    soPcdSemTranstornoCount: stageSummary.alunosSoPcdSemTranstorno.students.length,
    transportCount,
    ruralCount,
    urbanCount,
    stageSummary,
    teacherStageSummaryUnique,
    teacherStageSummaryBySchool,
    schoolRows,
    yearlySnapshots,
    stageChartData,
    topSchoolsChartData,
    profileChartData
  };
}

// ============================================================================
// HIGH-DPI CANVAS CHART RENDERERS FOR PDF EXPORT
// ============================================================================

function createHiDpiCanvas(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  const scale = 2.5;
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(scale, scale);
  // White paper background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  return { canvas, ctx };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  if (w <= 0 || h <= 0) return;
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawHorizontalRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  if (w <= 0 || h <= 0) return;
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x, y + h);
  ctx.closePath();
}

function truncateCanvasText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let result = text;
  while (result.length > 3 && ctx.measureText(`${result}…`).width > maxWidth) {
    result = result.slice(0, -1);
  }
  return `${result.trimEnd()}…`;
}

export function renderStageDistributionChartPng(data: StageChartPoint[]): string | null {
  const width = 560;
  const height = 250;
  const setup = createHiDpiCanvas(width, height);
  if (!setup) return null;
  const { canvas, ctx } = setup;

  // Frame border
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, width - 1, height - 1);

  // Header & Legend
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 12px Helvetica, Arial, sans-serif';
  ctx.fillText('MATRÍCULAS POR ETAPA E MODALIDADE', 16, 22);

  // Legend
  ctx.font = '10px Helvetica, Arial, sans-serif';
  ctx.fillStyle = '#2563eb';
  ctx.fillRect(365, 13, 10, 10);
  ctx.fillStyle = '#334155';
  ctx.fillText('Parcial', 379, 22);

  ctx.fillStyle = '#059669';
  ctx.fillRect(425, 13, 10, 10);
  ctx.fillStyle = '#334155';
  ctx.fillText('Integral (35h+)', 439, 22);

  const padLeft = 46;
  const padRight = 16;
  const padTop = 44;
  const padBottom = 46;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxVal = Math.max(10, ...data.map(d => d.total));
  const niceMax = Math.ceil(maxVal / 5) * 5;

  // Gridlines
  const steps = 4;
  ctx.font = '9px Helvetica, Arial, sans-serif';
  for (let i = 0; i <= steps; i++) {
    const val = Math.round((niceMax / steps) * i);
    const y = padTop + plotH - (plotH * val) / niceMax;
    ctx.strokeStyle = i === 0 ? '#94a3b8' : '#e2e8f0';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(padLeft, y);
    ctx.lineTo(width - padRight, y);
    ctx.stroke();

    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'right';
    ctx.fillText(String(val), padLeft - 6, y + 3);
  }

  const slotW = plotW / Math.max(1, data.length);
  const barW = Math.min(36, slotW * 0.56);

  data.forEach((pt, idx) => {
    const centerX = padLeft + slotW * idx + slotW / 2;
    const x = centerX - barW / 2;
    const totalH = (pt.total / niceMax) * plotH;
    const parcialH = (pt.parcial / niceMax) * plotH;
    const integralH = (pt.integral / niceMax) * plotH;

    // Parcial (bottom)
    if (parcialH > 0) {
      ctx.fillStyle = '#2563eb';
      if (integralH <= 0) {
        drawRoundedRect(ctx, x, padTop + plotH - parcialH, barW, parcialH, 3);
        ctx.fill();
      } else {
        ctx.fillRect(x, padTop + plotH - parcialH, barW, parcialH);
      }
    }

    // Integral (top)
    if (integralH > 0) {
      ctx.fillStyle = '#059669';
      drawRoundedRect(ctx, x, padTop + plotH - parcialH - integralH, barW, integralH, 3);
      ctx.fill();
    }

    // Value label on top
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 10px Helvetica, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(pt.total), centerX, padTop + plotH - totalH - 5);

    // X-axis label
    ctx.fillStyle = '#334155';
    ctx.font = 'bold 9.5px Helvetica, Arial, sans-serif';
    ctx.fillText(pt.name, centerX, height - 24);
    ctx.fillStyle = '#64748b';
    ctx.font = '8.5px Helvetica, Arial, sans-serif';
    ctx.fillText(`${pt.turmas}t`, centerX, height - 12);
  });

  ctx.textAlign = 'left';
  return canvas.toDataURL('image/png');
}

export function renderTopSchoolsChartPng(data: TopSchoolChartPoint[]): string | null {
  const width = 560;
  const height = 270;
  const setup = createHiDpiCanvas(width, height);
  if (!setup) return null;
  const { canvas, ctx } = setup;

  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, width - 1, height - 1);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 12px Helvetica, Arial, sans-serif';
  ctx.fillText('DISTRIBUIÇÃO DE ALUNOS POR UNIDADE ESCOLAR (TOP 12)', 16, 22);

  ctx.font = '9.5px Helvetica, Arial, sans-serif';
  ctx.fillStyle = '#1e3a8a';
  ctx.fillRect(425, 13, 9, 9);
  ctx.fillStyle = '#334155';
  ctx.fillText('Alunos', 437, 21);

  ctx.fillStyle = '#7c3aed';
  ctx.fillRect(482, 13, 9, 9);
  ctx.fillStyle = '#334155';
  ctx.fillText('Inclusão', 494, 21);

  if (data.length === 0) {
    ctx.fillStyle = '#64748b';
    ctx.font = '11px Helvetica, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Nenhuma escola possui matrículas importadas no ano selecionado.', width / 2, height / 2);
    return canvas.toDataURL('image/png');
  }

  const padLeft = 178;
  const padRight = 66;
  const padTop = 36;
  const padBottom = 14;
  const plotW = width - padLeft - padRight;
  const rowH = Math.min(20, (height - padTop - padBottom) / Math.max(1, data.length));
  const barH = Math.max(10, rowH - 6);
  const maxVal = Math.max(10, ...data.map(d => d.alunos));

  data.forEach((row, idx) => {
    const y = padTop + idx * rowH;
    // School Name
    ctx.fillStyle = '#1e293b';
    ctx.font = '9.5px Helvetica, Arial, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(truncateCanvasText(ctx, row.shortName, padLeft - 14), padLeft - 8, y + barH * 0.8);

    // Track bg
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(padLeft, y, plotW, barH);

    // Students bar
    const wAlunos = Math.max(2, (row.alunos / maxVal) * plotW);
    ctx.fillStyle = '#1e3a8a';
    drawHorizontalRoundedRect(ctx, padLeft, y, wAlunos, barH, 3);
    ctx.fill();

    // Inclusion overlay bar
    if (row.inclusao > 0) {
      const wInc = Math.max(2, (row.inclusao / maxVal) * plotW);
      ctx.fillStyle = '#7c3aed';
      drawHorizontalRoundedRect(ctx, padLeft, y + barH - 4, wInc, 4, 1.5);
      ctx.fill();
    }

    // Numbers
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 9.5px Helvetica, Arial, sans-serif';
    ctx.textAlign = 'left';
    const suffix = row.inclusao > 0 ? ` (${row.inclusao} incl.)` : '';
    ctx.fillText(`${row.alunos}${suffix}`, padLeft + wAlunos + 5, y + barH * 0.8);
  });

  return canvas.toDataURL('image/png');
}

export function renderNetworkProfileChartPng(items: ProfileRatioItem[]): string | null {
  const width = 560;
  const height = 215;
  const setup = createHiDpiCanvas(width, height);
  if (!setup) return null;
  const { canvas, ctx } = setup;

  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, width - 1, height - 1);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 12px Helvetica, Arial, sans-serif';
  ctx.fillText('PERFIL DA REDE: JORNADA, ZONA, TRANSPORTE E INCLUSÃO', 16, 22);

  const colW = (width - 44) / 2;
  const rowH = 82;

  items.slice(0, 4).forEach((item, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = 16 + col * (colW + 12);
    const y = 36 + row * rowH;

    // Card bg
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(x, y, colW, rowH - 8);
    ctx.strokeStyle = '#e2e8f0';
    ctx.strokeRect(x, y, colW, rowH - 8);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 10.5px Helvetica, Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(item.group.toUpperCase(), x + 10, y + 16);

    const total = Math.max(1, item.total);
    const pPct = item.total > 0 ? Math.round((item.primaryValue / total) * 100) : 0;
    const sPct = item.total > 0 ? Math.max(0, 100 - pPct) : 0;

    // Stacked progress bar
    const barX = x + 10;
    const barY = y + 25;
    const barW = colW - 20;
    const barH = 12;

    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(barX, barY, barW, barH);

    const w1 = item.total > 0 ? (item.primaryValue / total) * barW : 0;
    const w2 = item.total > 0 ? (item.secondaryValue / total) * barW : 0;

    if (w1 > 0) {
      ctx.fillStyle = item.primaryColor;
      ctx.fillRect(barX, barY, w1, barH);
    }
    if (w2 > 0) {
      ctx.fillStyle = item.secondaryColor;
      ctx.fillRect(barX + w1, barY, Math.min(w2, barW - w1), barH);
    }

    // Labels below bar
    ctx.font = 'bold 9.5px Helvetica, Arial, sans-serif';
    ctx.fillStyle = item.primaryColor;
    ctx.fillText(`● ${item.primaryLabel}: ${item.primaryValue} (${pPct}%)`, x + 10, y + 51);

    ctx.fillStyle = '#475569';
    ctx.font = '9.5px Helvetica, Arial, sans-serif';
    ctx.fillText(`● ${item.secondaryLabel}: ${item.secondaryValue} (${sPct}%)`, x + 10, y + 64);
  });

  return canvas.toDataURL('image/png');
}

export function renderYearlyEvolutionChartPng(snapshots: YearlyNetworkSnapshot[]): string | null {
  const width = 560;
  const height = 225;
  const setup = createHiDpiCanvas(width, height);
  if (!setup) return null;
  const { canvas, ctx } = setup;

  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, width - 1, height - 1);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 12px Helvetica, Arial, sans-serif';
  ctx.fillText('CONSOLIDAÇÃO DOS DATASETS CARREGADOS POR ANO', 16, 22);

  // Legend
  const legendItems = [
    { label: 'Alunos', color: '#1e3a8a' },
    { label: 'Integral 35h+', color: '#059669' },
    { label: 'Inclusão', color: '#7c3aed' },
    { label: 'Turmas', color: '#d97706' }
  ];
  let lx = 316;
  ctx.font = '9.5px Helvetica, Arial, sans-serif';
  legendItems.forEach(item => {
    ctx.fillStyle = item.color;
    ctx.fillRect(lx, 13, 8, 8);
    ctx.fillStyle = '#334155';
    ctx.fillText(item.label, lx + 11, 20.5);
    lx += ctx.measureText(item.label).width + 20;
  });

  if (snapshots.length === 0) {
    ctx.fillStyle = '#64748b';
    ctx.font = '11px Helvetica, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Nenhum ano com dados importados.', width / 2, height / 2);
    return canvas.toDataURL('image/png');
  }

  const padLeft = 48;
  const padRight = 16;
  const padTop = 44;
  const padBottom = 38;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxVal = Math.max(
    10,
    ...snapshots.flatMap(s => [s.studentsCount, s.integralCount, s.inclusionCount, s.classesCount])
  );
  const niceMax = Math.ceil(maxVal / 5) * 5;

  const steps = 4;
  ctx.font = '9px Helvetica, Arial, sans-serif';
  for (let i = 0; i <= steps; i++) {
    const val = Math.round((niceMax / steps) * i);
    const y = padTop + plotH - (plotH * val) / niceMax;
    ctx.strokeStyle = i === 0 ? '#94a3b8' : '#e2e8f0';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(padLeft, y);
    ctx.lineTo(width - padRight, y);
    ctx.stroke();

    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'right';
    ctx.fillText(String(val), padLeft - 6, y + 3);
  }

  const groupW = plotW / snapshots.length;
  const barW = Math.min(24, (groupW * 0.68) / 4);
  const gap = 3;

  snapshots.forEach((snap, idx) => {
    const groupCenterX = padLeft + idx * groupW + groupW / 2;
    const vals = [
      { v: snap.studentsCount, c: '#1e3a8a' },
      { v: snap.integralCount, c: '#059669' },
      { v: snap.inclusionCount, c: '#7c3aed' },
      { v: snap.classesCount, c: '#d97706' }
    ];
    const totalSeriesW = vals.length * barW + (vals.length - 1) * gap;
    let startX = groupCenterX - totalSeriesW / 2;

    vals.forEach(item => {
      const h = (item.v / niceMax) * plotH;
      ctx.fillStyle = item.c;
      drawRoundedRect(ctx, startX, padTop + plotH - h, barW, h, 2);
      ctx.fill();

      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 8.5px Helvetica, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(item.v), startX + barW / 2, padTop + plotH - h - 4);
      startX += barW + gap;
    });

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 10px Helvetica, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`Censo ${snap.year} (${snap.schoolsLoadedCount} esc.)`, groupCenterX, height - 15);
  });

  ctx.textAlign = 'left';
  return canvas.toDataURL('image/png');
}
