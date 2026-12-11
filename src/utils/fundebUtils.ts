import { ClassRecord, SchoolDataset, StudentRecord } from '../types';
import { fixMojibakeDeep } from './csvParser';
import { analyzeIntegralAndComplementar } from './integralComplementarUtils';
import { hasAEE, hasDeficienciaOuAutismo, hasTranstornoAprendizagem } from './pcdUtils';
import { classifyStudentCurricularBucket } from './stageModalitiesSummaryUtils';

export interface FinancialYearData {
  year: string;
  censoYear: string;
  vaaf: number;
  vaat: number;
  vaar: number;
  label: string;
  status: 'Oficial Realizado' | 'Estimado' | 'Projeção';
  descricao: string;
}

export const FINANCIAL_YEAR_PRESETS: Record<string, FinancialYearData> = {
  '2021': { year: '2021', censoYear: '2020', vaaf: 4399.58, vaat: 1350.00, vaar: 0.00, label: '2021 (Novo FUNDEB - Ano Inicial)', status: 'Oficial Realizado', descricao: 'Portaria Interministerial MEC/MF nº 1/2021' },
  '2022': { year: '2022', censoYear: '2021', vaaf: 4677.57, vaat: 1620.00, vaar: 0.00, label: '2022 (Oficial Realizado)', status: 'Oficial Realizado', descricao: 'Portaria Interministerial MEC/MF nº 2/2022' },
  '2023': { year: '2023', censoYear: '2022', vaaf: 5208.84, vaat: 1980.00, vaar: 120.00, label: '2023 (Oficial Realizado)', status: 'Oficial Realizado', descricao: 'Portaria Interministerial MEC/MF nº 3/2023' },
  '2024': { year: '2024', censoYear: '2023', vaaf: 5315.56, vaat: 2050.00, vaar: 135.00, label: '2024 (Oficial Final)', status: 'Oficial Realizado', descricao: 'Portaria Interministerial MEC/MF nº 4/2024' },
  '2025': { year: '2025', censoYear: '2024', vaaf: 5680.00, vaat: 2250.00, vaar: 150.00, label: '2025 (Estimativa Vigente)', status: 'Estimado', descricao: 'Portaria Interministerial MEC/MF nº 9/2024' },
  '2026': { year: '2026', censoYear: '2025', vaaf: 6050.00, vaat: 2450.00, vaar: 165.00, label: '2026 (Projeção Censo)', status: 'Projeção', descricao: 'Projeção Piso Nacional / Arcabouço' },
  '2027': { year: '2027', censoYear: '2026', vaaf: 6450.00, vaat: 2650.00, vaar: 180.00, label: '2027 (Projeção Plena)', status: 'Projeção', descricao: 'Projeção FUNDEB Pleno' },
};

export interface HistoricalCensoData {
  year: string;
  censoYear: string;
  totalPhysicalStudents: number;
  counts: Record<string, number>;
}

export const HISTORICAL_PORTO_DE_PEDRAS_CENSO: Record<string, HistoricalCensoData> = {
  '2021': {
    year: '2021',
    censoYear: '2020',
    totalPhysicalStudents: 1840,
    counts: {
      creche_integral: 120, creche_parcial: 80, pre_integral: 150, pre_parcial: 130,
      fund_inicial_urbano: 520, fund_inicial_campo: 280, fund_inicial_integral: 110,
      fund_final_urbano: 290, fund_final_campo: 110, fund_final_integral: 0,
      medio_regular: 0, medio_integral: 0, eja: 50, aee_especial: 85
    }
  },
  '2022': {
    year: '2022',
    censoYear: '2021',
    totalPhysicalStudents: 1910,
    counts: {
      creche_integral: 135, creche_parcial: 75, pre_integral: 160, pre_parcial: 135,
      fund_inicial_urbano: 535, fund_inicial_campo: 290, fund_inicial_integral: 125,
      fund_final_urbano: 300, fund_final_campo: 115, fund_final_integral: 0,
      medio_regular: 0, medio_integral: 0, eja: 40, aee_especial: 92
    }
  },
  '2023': {
    year: '2023',
    censoYear: '2022',
    totalPhysicalStudents: 1980,
    counts: {
      creche_integral: 150, creche_parcial: 70, pre_integral: 170, pre_parcial: 140,
      fund_inicial_urbano: 550, fund_inicial_campo: 300, fund_inicial_integral: 140,
      fund_final_urbano: 310, fund_final_campo: 120, fund_final_integral: 0,
      medio_regular: 0, medio_integral: 0, eja: 30, aee_especial: 100
    }
  },
  '2024': {
    year: '2024',
    censoYear: '2023',
    totalPhysicalStudents: 2050,
    counts: {
      creche_integral: 165, creche_parcial: 65, pre_integral: 180, pre_parcial: 145,
      fund_inicial_urbano: 565, fund_inicial_campo: 310, fund_inicial_integral: 155,
      fund_final_urbano: 320, fund_final_campo: 125, fund_final_integral: 0,
      medio_regular: 0, medio_integral: 0, eja: 20, aee_especial: 108
    }
  },
  '2025': {
    year: '2025',
    censoYear: '2024',
    totalPhysicalStudents: 2120,
    counts: {
      creche_integral: 180, creche_parcial: 60, pre_integral: 190, pre_parcial: 150,
      fund_inicial_urbano: 580, fund_inicial_campo: 320, fund_inicial_integral: 170,
      fund_final_urbano: 330, fund_final_campo: 130, fund_final_integral: 0,
      medio_regular: 0, medio_integral: 0, eja: 10, aee_especial: 115
    }
  },
  '2026': {
    year: '2026',
    censoYear: '2025',
    totalPhysicalStudents: 2200,
    counts: {
      creche_integral: 200, creche_parcial: 50, pre_integral: 200, pre_parcial: 155,
      fund_inicial_urbano: 600, fund_inicial_campo: 330, fund_inicial_integral: 185,
      fund_final_urbano: 340, fund_final_campo: 135, fund_final_integral: 0,
      medio_regular: 0, medio_integral: 0, eja: 5, aee_especial: 125
    }
  }
};

export interface CategoryPonderacao {
  id: string;
  etapa: string;
  modalidade: string;
  jornada: 'Parcial' | 'Integral' | 'Ambas';
  fatorPadrao: number;
  descricaoLegis: string;
}

export const DEFAULT_FUNDEB_CATEGORIES: CategoryPonderacao[] = [
  { id: 'creche_integral', etapa: 'Educação Infantil - Creche', modalidade: 'Pública / Conveniada', jornada: 'Integral', fatorPadrao: 1.30, descricaoLegis: 'Creche pública/conveniada em tempo integral (7h+)' },
  { id: 'creche_parcial', etapa: 'Educação Infantil - Creche', modalidade: 'Pública / Conveniada', jornada: 'Parcial', fatorPadrao: 1.00, descricaoLegis: 'Creche pública/conveniada em tempo parcial' },
  { id: 'pre_integral', etapa: 'Educação Infantil - Pré-Escola', modalidade: 'Regular', jornada: 'Integral', fatorPadrao: 1.30, descricaoLegis: 'Pré-escola em tempo integral' },
  { id: 'pre_parcial', etapa: 'Educação Infantil - Pré-Escola', modalidade: 'Regular', jornada: 'Parcial', fatorPadrao: 1.00, descricaoLegis: 'Pré-escola em tempo parcial' },
  { id: 'fund_inicial_urbano', etapa: 'E.F. Anos Iniciais (1º ao 5º)', modalidade: 'Urbano', jornada: 'Parcial', fatorPadrao: 1.00, descricaoLegis: 'Anos iniciais do E.F. urbano em tempo parcial' },
  { id: 'fund_inicial_campo', etapa: 'E.F. Anos Iniciais (1º ao 5º)', modalidade: 'Campo / Rural', jornada: 'Parcial', fatorPadrao: 1.15, descricaoLegis: 'Anos iniciais do E.F. em escolas do campo' },
  { id: 'fund_inicial_integral', etapa: 'E.F. Anos Iniciais (1º ao 5º)', modalidade: 'Urbano / Campo', jornada: 'Integral', fatorPadrao: 1.30, descricaoLegis: 'Anos iniciais em tempo integral (7h+)' },
  { id: 'fund_final_urbano', etapa: 'E.F. Anos Finais (6º ao 9º)', modalidade: 'Urbano', jornada: 'Parcial', fatorPadrao: 1.10, descricaoLegis: 'Anos finais do E.F. urbano em tempo parcial' },
  { id: 'fund_final_campo', etapa: 'E.F. Anos Finais (6º ao 9º)', modalidade: 'Campo / Rural', jornada: 'Parcial', fatorPadrao: 1.20, descricaoLegis: 'Anos finais do E.F. em escolas do campo' },
  { id: 'fund_final_integral', etapa: 'E.F. Anos Finais (6º ao 9º)', modalidade: 'Urbano / Campo', jornada: 'Integral', fatorPadrao: 1.35, descricaoLegis: 'Anos finais do E.F. em tempo integral' },
  { id: 'medio_regular', etapa: 'Ensino Médio', modalidade: 'Regular', jornada: 'Parcial', fatorPadrao: 1.20, descricaoLegis: 'Ensino médio regular parcial' },
  { id: 'medio_integral', etapa: 'Ensino Médio', modalidade: 'Regular', jornada: 'Integral', fatorPadrao: 1.40, descricaoLegis: 'Ensino médio em tempo integral' },
  { id: 'eja', etapa: 'EJA - Jovens e Adultos', modalidade: 'EJA Presencial', jornada: 'Parcial', fatorPadrao: 0.80, descricaoLegis: 'Educação de Jovens e Adultos' },
  { id: 'aee_especial', etapa: 'Atendimento Educacional Especializado (AEE)', modalidade: 'Educação Especial (Adicional)', jornada: 'Ambas', fatorPadrao: 1.20, descricaoLegis: 'Adicional de ponderação por aluno vinculado ao AEE' },
];

export interface FundebCategorizationResult {
  counts: Record<string, number>;
  totalPhysicalStudents: number;
  studentsWithAEECount: number;
  studentsInIntegralCount: number;
  studentsInRuralCount: number;
  studentsEESemAEE: number;
  exclusiveComplementarCount: number;
}

const isRuralOrCampoStudent = (st: StudentRecord): boolean => {
  const zona = (st.zonaResidencia || '').toLowerCase();
  if (zona.includes('rural')) return true;
  const loc = (st.localizacaoDiferenciada || '').toLowerCase();
  if (!loc || loc.includes('não está') || loc.includes('nao esta')) return false;
  return loc.includes('assentamento') || loc.includes('quilomb') || loc.includes('indíg') || loc.includes('indig');
};

export function categorizeDatasetForFundeb(rawDataset: SchoolDataset): FundebCategorizationResult {
  const dataset = fixMojibakeDeep(rawDataset);
  const counts: Record<string, number> = {
    creche_integral: 0,
    creche_parcial: 0,
    pre_integral: 0,
    pre_parcial: 0,
    fund_inicial_urbano: 0,
    fund_inicial_campo: 0,
    fund_inicial_integral: 0,
    fund_final_urbano: 0,
    fund_final_campo: 0,
    fund_final_integral: 0,
    medio_regular: 0,
    medio_integral: 0,
    eja: 0,
    aee_especial: 0,
  };

  const students = dataset.students || [];
  const classes = dataset.classes || [];
  const teachers = dataset.teachers || [];

  const integralComp = analyzeIntegralAndComplementar(students, classes, teachers);
  const integralSet = new Set<StudentRecord>(integralComp.totalIntegralStudents);
  const exclusiveAeeSet = new Set<StudentRecord>(integralComp.exclusiveAeeStudents);
  const exclusiveComplementarSet = new Set<StudentRecord>(integralComp.exclusiveComplementarStudents);

  const classLookup = new Map<string, ClassRecord>();
  classes.forEach(cls => {
    if (cls.codigoTurma && cls.codigoTurma.trim()) {
      const code = cls.codigoTurma.trim();
      const school = (cls.schoolName || '').trim().toLowerCase();
      if (school && !classLookup.has(`code:${school}|${code}`)) {
        classLookup.set(`code:${school}|${code}`, cls);
      }
      if (!classLookup.has(`code:${code}`)) {
        classLookup.set(`code:${code}`, cls);
      }
    }
  });

  const totalPhysicalStudents = students.length;
  let studentsWithAEECount = 0;
  let studentsInIntegralCount = 0;
  let studentsInRuralCount = 0;
  let studentsEESemAEE = 0;
  let exclusiveComplementarCount = 0;

  students.forEach(st => {
    const etapa = (st.etapaEnsino || '').toLowerCase();
    const turma = (st.nomeTurma || '').toLowerCase();
    const isExclusiveAee = exclusiveAeeSet.has(st);
    const isExclusiveComp = exclusiveComplementarSet.has(st);
    const isIntegral = !isExclusiveAee && !isExclusiveComp && integralSet.has(st);
    const isRural = isRuralOrCampoStudent(st);
    const studentHasAee = hasAEE(st) || isExclusiveAee;
    const studentHasEE = hasDeficienciaOuAutismo(st) || hasTranstornoAprendizagem(st);

    if (isIntegral) studentsInIntegralCount++;
    if (isRural) studentsInRuralCount++;
    if (studentHasAee) {
      studentsWithAEECount++;
      counts.aee_especial += 1;
    } else if (studentHasEE) {
      studentsEESemAEE++;
    }

    // Exclusive AEE students only count under AEE additional weight; exclusive Complementar has no regular curricular enrollment
    if (isExclusiveAee) return;
    if (isExclusiveComp) {
      exclusiveComplementarCount++;
      return;
    }

    if (
      (etapa.includes('médio') || etapa.includes('medio') || turma.includes('médio') || turma.includes('medio')) &&
      !etapa.includes('eja') &&
      !turma.includes('eja')
    ) {
      if (isIntegral) counts.medio_integral++;
      else counts.medio_regular++;
      return;
    }

    const bucket = classifyStudentCurricularBucket(st, classLookup);
    if (bucket === 'creche') {
      if (isIntegral) counts.creche_integral++;
      else counts.creche_parcial++;
    } else if (bucket === 'pre_escola') {
      if (isIntegral) counts.pre_integral++;
      else counts.pre_parcial++;
    } else if (bucket === 'eja_iniciais' || bucket === 'eja_finais') {
      counts.eja++;
    } else if (bucket === 'anos_finais') {
      if (isIntegral) counts.fund_final_integral++;
      else if (isRural) counts.fund_final_campo++;
      else counts.fund_final_urbano++;
    } else {
      if (isIntegral) counts.fund_inicial_integral++;
      else if (isRural) counts.fund_inicial_campo++;
      else counts.fund_inicial_urbano++;
    }
  });

  return {
    counts,
    totalPhysicalStudents,
    studentsWithAEECount,
    studentsInIntegralCount,
    studentsInRuralCount,
    studentsEESemAEE,
    exclusiveComplementarCount
  };
}
