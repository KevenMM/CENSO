import { SchoolDataset, SchoolInfo, TeacherRecord } from '../types';
import { fixMojibakeDeep } from './csvParser';
import { hasAEE, isInclusaoGeral } from './pcdUtils';
import { getDeduplicatedTeachers } from './teacherSubjectUtils';
import { buildStageModalitiesSummary } from './stageModalitiesSummaryUtils';

export interface YearMetricsSnapshot {
  year: string;
  totalStudents: number;
  curricularStudents: number;
  exclusiveAeeStudents: number;
  aeeStudents: number;
  inclusionStudents: number;
  transportStudents: number;
  ruralStudents: number;
  integralStudents: number;
  complementarStudents: number;
  teachersUnique: number;
  teachersBySchool: number;
  activeClasses: number;
  creche: number;
  preEscola: number;
  anosIniciais: number;
  anosFinais: number;
  eja: number;
}

export interface ComparisonMetricRow {
  key: string;
  category: 'Matrículas & Etapas' | 'Programas & Inclusão' | 'Infraestrutura & Equipe';
  label: string;
  countA: number;
  countB: number;
  diff: number;
  pctChange: number | null; // null when countA === 0 && countB > 0
  pctLabel: string;
}

export interface YearComparisonResult {
  yearA: string;
  yearB: string;
  snapshotA: YearMetricsSnapshot;
  snapshotB: YearMetricsSnapshot;
  rows: ComparisonMetricRow[];
}

function normalizeSimple(text?: string): string {
  return (text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function countTeachersBySchool(ds: SchoolDataset): number {
  if (ds.teachersBySchool && ds.teachersBySchool.length > 0) {
    const bySchool = new Map<string, TeacherRecord[]>();
    ds.teachersBySchool.forEach(t => {
      const sKey = normalizeSimple(t.schoolName || 'UNIDADE ESCOLAR');
      const arr = bySchool.get(sKey) || [];
      arr.push(t);
      bySchool.set(sKey, arr);
    });
    return Array.from(bySchool.values()).reduce(
      (sum, grp) => sum + getDeduplicatedTeachers(grp).length,
      0
    );
  }
  const bySchool = new Map<string, TeacherRecord[]>();
  ds.teachers.forEach(t => {
    const sKey = normalizeSimple(t.schoolName || 'UNIDADE ESCOLAR');
    const arr = bySchool.get(sKey) || [];
    arr.push(t);
    bySchool.set(sKey, arr);
  });
  return Array.from(bySchool.values()).reduce(
    (sum, grp) => sum + getDeduplicatedTeachers(grp).length,
    0
  );
}

/**
 * Returns sorted chronological year keys that actually hold imported/saved records.
 */
export function getAvailableComparisonYears(school: SchoolInfo): string[] {
  if (!school?.datasets) return [];
  return Object.entries(school.datasets)
    .filter(([, ds]) =>
      Boolean(
        ds &&
          ((ds.students && ds.students.length > 0) ||
            (ds.classes && ds.classes.length > 0) ||
            (ds.teachers && ds.teachers.length > 0))
      )
    )
    .map(([yr]) => yr)
    .sort((a, b) => {
      const nA = Number(a);
      const nB = Number(b);
      if (!Number.isNaN(nA) && !Number.isNaN(nB)) return nA - nB;
      return a.localeCompare(b, 'pt-BR', { numeric: true });
    });
}

export function buildYearMetricsSnapshot(year: string, rawDs?: SchoolDataset): YearMetricsSnapshot {
  if (!rawDs) {
    return {
      year,
      totalStudents: 0,
      curricularStudents: 0,
      exclusiveAeeStudents: 0,
      aeeStudents: 0,
      inclusionStudents: 0,
      transportStudents: 0,
      ruralStudents: 0,
      integralStudents: 0,
      complementarStudents: 0,
      teachersUnique: 0,
      teachersBySchool: 0,
      activeClasses: 0,
      creche: 0,
      preEscola: 0,
      anosIniciais: 0,
      anosFinais: 0,
      eja: 0
    };
  }

  const ds = fixMojibakeDeep(rawDs);
  const students = ds.students || [];
  const classes = ds.classes || [];
  const teachersUniqueList = getDeduplicatedTeachers(ds.teachers || []);

  const stageSummary = buildStageModalitiesSummary(classes, students, teachersUniqueList);

  const aeeStudents = students.filter(s => hasAEE(s)).length;
  const inclusionStudents = students.filter(s => isInclusaoGeral(s)).length;
  const transportStudents = students.filter(s => s.transporteEscolar).length;
  const ruralStudents = students.filter(s => normalizeSimple(s.zonaResidencia).includes('rural')).length;

  const integralStudents =
    stageSummary.crecheIntegral.students.length +
    stageSummary.preEscolaIntegral.students.length +
    stageSummary.anosIniciaisIntegral.students.length +
    stageSummary.anosFinaisIntegral.students.length;

  return {
    year,
    totalStudents: students.length,
    curricularStudents: stageSummary.totalCurricularStudents.length,
    exclusiveAeeStudents: stageSummary.exclusiveAeeCount,
    aeeStudents,
    inclusionStudents,
    transportStudents,
    ruralStudents,
    integralStudents,
    complementarStudents: stageSummary.atividadeComplementarTotal.students.length,
    teachersUnique: teachersUniqueList.length,
    teachersBySchool: countTeachersBySchool(ds),
    activeClasses: stageSummary.totalAllActiveClasses.length,
    creche: stageSummary.crecheTotal.students.length,
    preEscola: stageSummary.preEscolaTotal.students.length,
    anosIniciais: stageSummary.anosIniciaisTotal.students.length,
    anosFinais: stageSummary.anosFinaisTotal.students.length,
    eja: stageSummary.ejaTotal.students.length
  };
}

function makeMetricRow(
  key: string,
  category: ComparisonMetricRow['category'],
  label: string,
  countA: number,
  countB: number
): ComparisonMetricRow {
  const diff = countB - countA;
  let pctChange: number | null = 0;
  let pctLabel = '0,0%';

  if (countA === 0) {
    if (countB === 0) {
      pctChange = 0;
      pctLabel = '0,0%';
    } else {
      pctChange = null;
      pctLabel = 'Novo';
    }
  } else {
    pctChange = Number((((countB - countA) / countA) * 100).toFixed(1));
    const sign = pctChange > 0 ? '+' : '';
    pctLabel = `${sign}${pctChange.toFixed(1).replace('.', ',')}%`;
  }

  return { key, category, label, countA, countB, diff, pctChange, pctLabel };
}

export function buildYearComparisonSummary(
  school: SchoolInfo,
  yearA: string,
  yearB: string
): YearComparisonResult {
  const snapshotA = buildYearMetricsSnapshot(yearA, school.datasets?.[yearA]);
  const snapshotB = buildYearMetricsSnapshot(yearB, school.datasets?.[yearB]);

  const rows: ComparisonMetricRow[] = [
    makeMetricRow('totalStudents', 'Matrículas & Etapas', 'Total de Alunos Únicos (Censo)', snapshotA.totalStudents, snapshotB.totalStudents),
    makeMetricRow('curricularStudents', 'Matrículas & Etapas', 'Escolarização Curricular (Creche a EJA)', snapshotA.curricularStudents, snapshotB.curricularStudents),
    makeMetricRow('creche', 'Matrículas & Etapas', 'Educação Infantil — Creche', snapshotA.creche, snapshotB.creche),
    makeMetricRow('preEscola', 'Matrículas & Etapas', 'Educação Infantil — Pré-escola', snapshotA.preEscola, snapshotB.preEscola),
    makeMetricRow('anosIniciais', 'Matrículas & Etapas', 'Ensino Fundamental — Anos Iniciais (1º ao 5º)', snapshotA.anosIniciais, snapshotB.anosIniciais),
    makeMetricRow('anosFinais', 'Matrículas & Etapas', 'Ensino Fundamental — Anos Finais (6º ao 9º)', snapshotA.anosFinais, snapshotB.anosFinais),
    makeMetricRow('eja', 'Matrículas & Etapas', 'EJA — Educação de Jovens e Adultos', snapshotA.eja, snapshotB.eja),
    makeMetricRow('integralStudents', 'Programas & Inclusão', 'Tempo Integral (35h+ semanais)', snapshotA.integralStudents, snapshotB.integralStudents),
    makeMetricRow('complementarStudents', 'Programas & Inclusão', 'Atividade Complementar (Contraturno)', snapshotA.complementarStudents, snapshotB.complementarStudents),
    makeMetricRow('aeeStudents', 'Programas & Inclusão', 'Atendimento Educacional Especializado (AEE)', snapshotA.aeeStudents, snapshotB.aeeStudents),
    makeMetricRow('inclusionStudents', 'Programas & Inclusão', 'Inclusão Geral (PCD, TEA e Transtornos)', snapshotA.inclusionStudents, snapshotB.inclusionStudents),
    makeMetricRow('transportStudents', 'Programas & Inclusão', 'Transporte Escolar (Utentes)', snapshotA.transportStudents, snapshotB.transportStudents),
    makeMetricRow('ruralStudents', 'Programas & Inclusão', 'Residentes em Zona Rural', snapshotA.ruralStudents, snapshotB.ruralStudents),
    makeMetricRow('activeClasses', 'Infraestrutura & Equipe', 'Turmas Ativas', snapshotA.activeClasses, snapshotB.activeClasses),
    makeMetricRow('teachersUnique', 'Infraestrutura & Equipe', 'Profissionais (CPF Único)', snapshotA.teachersUnique, snapshotB.teachersUnique),
    ...(snapshotA.teachersBySchool !== snapshotA.teachersUnique || snapshotB.teachersBySchool !== snapshotB.teachersUnique
      ? [makeMetricRow('teachersBySchool', 'Infraestrutura & Equipe', 'Profissionais (Por Escola / Censo)', snapshotA.teachersBySchool, snapshotB.teachersBySchool)]
      : [])
  ];

  return {
    yearA,
    yearB,
    snapshotA,
    snapshotB,
    rows
  };
}
