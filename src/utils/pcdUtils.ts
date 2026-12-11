import { StudentRecord } from '../types';

export interface PcdBreakdown {
  // Individual separated counts
  educacaoEspecialCount: number; // Deficiências (Física, Visual, Auditiva, Intelectual, Múltipla), Autismo (TEA) e Altas Habilidades
  transtornosCount: number;       // Transtornos Específicos (TDAH, Dislexia, Discalculia, TOD, TPAC, etc.)
  aeeCount: number;               // Atendimento Educacional Especializado (AEE)
  saebRecursosCount: number;      // Recursos de Acessibilidade no SAEB / Censo
  
  // Deduplicated Unique Student Counts (no double counting if student has TEA + TDAH + AEE)
  uniqueInclusionCount: number;   // Total de Alunos Únicos em Inclusão (Sem duplicação)
  doubleConditionCount: number;   // Alunos com mais de uma condição (ex: TEA + TDAH)

  // Student list arrays
  educacaoEspecialStudents: StudentRecord[];
  transtornosStudents: StudentRecord[];
  aeeStudents: StudentRecord[];
  uniqueInclusionStudents: StudentRecord[];
  doubleConditionStudents: StudentRecord[];

  // Legacy field support for backwards compatibility
  deficienciasCount: number;
  pcdDeficienciaStudents: StudentRecord[];
}

function normPcd(val?: string): string {
  return (val || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function isValidPcdToken(val?: string): boolean {
  const n = normPcd(val);
  if (!n) return false;
  return ![
    '-',
    '--',
    'nd',
    'n/d',
    'n/i',
    'n/a',
    'nao',
    'nenhum',
    'nenhuma',
    'nao informado',
    'nao informada',
    'nao possui',
    'nao se aplica',
    'sem informacao'
  ].includes(n);
}

function stripAutismAndHighAbilities(text: string): string {
  return text
    .replace(/transtorno\s+do\s+espectro\s+autista/gi, ' ')
    .replace(/espectro\s+autista/gi, ' ')
    .replace(/transtorno\s+autista/gi, ' ')
    .replace(/s[ií]ndrome\s+de\s+asperger/gi, ' ')
    .replace(/altas\s+habilidades(?:\s*\/\s*superdota[cç][aã]o)?/gi, ' ')
    .replace(/superdota[cç][aã]o/gi, ' ')
    .replace(/autis\w*(?:\s+(?:infantil|at[ií]pico|leve|moderado|severo))?/gi, ' ')
    .replace(/asperger/gi, ' ')
    .replace(/\btea\b/gi, ' ')
    .replace(/[,;|+/()[\]{}.:–—-]+/g, ' ')
    .replace(/\b(?:e|de|do|da|dos|das|ou|com)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const TRANSTORNO_PATTERNS: RegExp[] = [
  /\btdah\b/i,
  /dislexia/i,
  /discalculia/i,
  /disgrafia/i,
  /disortografia/i,
  /\btod\b/i,
  /transtorno\s+opositivo/i,
  /processamento\s+auditivo/i,
  /\btpac\b/i,
  /d[eé]ficit\s+de\s+aten[cç][aã]o/i,
  /hiperatividade/i,
  /comportamento/i,
  /transtorno\s+de\s+aprendizagem/i,
  /transtorno\s+do\s+desenvolvimento/i,
  /dispraxia/i
];

/**
 * Checks if a text describes a specific learning or behavior disorder (TDAH, Dislexia, etc.)
 */
export function isTranstornoText(text: string): boolean {
  if (!isValidPcdToken(text)) return false;
  return TRANSTORNO_PATTERNS.some(pat => pat.test(text));
}

function isAutismOrHighAbilities(text: string): boolean {
  if (!isValidPcdToken(text)) return false;
  return /autis|\btea\b|superdot|altas\s+habilid|asperger/i.test(text);
}

/**
 * Category 1: Educação Especial (Deficiências Física/Auditiva/Visual/Intelectual/Múltipla, Autismo/TEA, Altas Habilidades)
 */
export function hasDeficienciaOuAutismo(student: StudentRecord): boolean {
  const defs = student.deficiencias || [];
  const defRaw = student.deficienciasRaw || '';
  const trans = student.transtornos || [];
  const transRaw = student.transtornosRaw || '';

  // Non-transtorno items in deficiencias array
  if (defs.some(d => isValidPcdToken(d) && !isTranstornoText(d))) return true;

  // Raw deficiency column filled and valid
  if (isValidPcdToken(defRaw)) {
    // Make sure defRaw isn't purely a transtorno text accidentally placed in deficiencias column
    if (!isTranstornoText(defRaw)) return true;
  }

  // Autism/TEA or Superdotação in transtornos or raw text
  if (isAutismOrHighAbilities(transRaw) || trans.some(t => isAutismOrHighAbilities(t))) {
    return true;
  }

  return false;
}

/**
 * Category 2: Transtornos Específicos de Aprendizagem e Comportamento (TDAH, Dislexia, Discalculia, TOD, etc.)
 */
export function hasTranstornoAprendizagem(student: StudentRecord): boolean {
  const trans = student.transtornos || [];
  const transRaw = student.transtornosRaw || '';

  if (
    trans.some(t => {
      if (!isValidPcdToken(t)) return false;
      const cleaned = stripAutismAndHighAbilities(t);
      return cleaned.length > 0 && isValidPcdToken(cleaned);
    })
  ) {
    return true;
  }

  if (isValidPcdToken(transRaw)) {
    const cleaned = stripAutismAndHighAbilities(transRaw);
    if (cleaned.length > 0 && isValidPcdToken(cleaned)) {
      return true;
    }
  }

  return false;
}

/**
 * Service: Atendimento Educacional Especializado (AEE)
 */
export function hasAEE(student: StudentRecord): boolean {
  if (student.hasAEE) return true;
  if (student.tipoAEE && isValidPcdToken(student.tipoAEE) && !normPcd(student.tipoAEE).startsWith('nao')) {
    return true;
  }
  if (
    student.allTurmas &&
    student.allTurmas.some(
      t =>
        (t.nomeTurma || '').toUpperCase().includes('AEE') ||
        (t.tipoAEE && isValidPcdToken(t.tipoAEE) && !normPcd(t.tipoAEE).startsWith('nao'))
    )
  ) {
    return true;
  }
  return false;
}

function hasValidSaebRecursos(student: StudentRecord): boolean {
  return Boolean(
    student.recursosSaeb &&
      student.recursosSaeb.some(r => isValidPcdToken(r) && !normPcd(r).includes('nenhum'))
  );
}

/**
 * General Inclusion / Special Needs Match (Matches ANY inclusion criteria)
 */
export function isInclusaoGeral(student: StudentRecord): boolean {
  return Boolean(
    hasDeficienciaOuAutismo(student) ||
    hasTranstornoAprendizagem(student) ||
    hasAEE(student) ||
    hasValidSaebRecursos(student)
  );
}

/**
 * Calculates complete student breakdown for Educação Especial (PCD/TEA), Transtornos, and AEE,
 * along with DEDUPLICATED Unique Student totals to prevent double-counting.
 */
export function getPcdBreakdown(students: StudentRecord[]): PcdBreakdown {
  const educacaoEspecialStudents: StudentRecord[] = [];
  const transtornosStudents: StudentRecord[] = [];
  const aeeStudents: StudentRecord[] = [];
  const uniqueInclusionStudents: StudentRecord[] = [];
  const doubleConditionStudents: StudentRecord[] = [];

  students.forEach(s => {
    const isEE = hasDeficienciaOuAutismo(s);
    const isTrans = hasTranstornoAprendizagem(s);
    const isAee = hasAEE(s);
    const hasRecursos = hasValidSaebRecursos(s);

    if (isEE) educacaoEspecialStudents.push(s);
    if (isTrans) transtornosStudents.push(s);
    if (isAee) aeeStudents.push(s);

    if (isEE || isTrans || isAee || hasRecursos) {
      uniqueInclusionStudents.push(s);
    }

    if ((isEE && isTrans) || (isEE && isAee) || (isTrans && isAee)) {
      doubleConditionStudents.push(s);
    }
  });

  return {
    educacaoEspecialCount: educacaoEspecialStudents.length,
    transtornosCount: transtornosStudents.length,
    aeeCount: aeeStudents.length,
    saebRecursosCount: students.filter(hasValidSaebRecursos).length,
    uniqueInclusionCount: uniqueInclusionStudents.length,
    doubleConditionCount: doubleConditionStudents.length,

    educacaoEspecialStudents,
    transtornosStudents,
    aeeStudents,
    uniqueInclusionStudents,
    doubleConditionStudents,

    // Legacy support
    deficienciasCount: educacaoEspecialStudents.length,
    pcdDeficienciaStudents: educacaoEspecialStudents
  };
}

export interface DiagnosticCategory {
  key: string;
  label: string;
  description: string;
  color: string;
  students: StudentRecord[];
}

export function getDetailedDiagnosticCategories(students: StudentRecord[]): DiagnosticCategory[] {
  const categoriesMap: Record<string, DiagnosticCategory> = {
    tea: {
      key: 'tea',
      label: 'Autismo / TEA',
      description: 'Transtorno do Espectro Autista',
      color: '#8b5cf6',
      students: []
    },
    di: {
      key: 'di',
      label: 'Deficiência Intelectual',
      description: 'Deficiência Intelectual ou Síndrome de Down',
      color: '#3b82f6',
      students: []
    },
    df: {
      key: 'df',
      label: 'Deficiência Física / Motora',
      description: 'Limitação motora, paralisia ou mobilidade reduzida',
      color: '#06b6d4',
      students: []
    },
    da: {
      key: 'da',
      label: 'Deficiência Auditiva / Surdez',
      description: 'Surdez profunda ou perda auditiva parcial',
      color: '#10b981',
      students: []
    },
    dv: {
      key: 'dv',
      label: 'Deficiência Visual / Baixa Visão',
      description: 'Cegueira ou baixa visão',
      color: '#f59e0b',
      students: []
    },
    dm: {
      key: 'dm',
      label: 'Deficiência Múltipla',
      description: 'Associação de duas ou mais deficiências',
      color: '#ec4899',
      students: []
    },
    ah: {
      key: 'ah',
      label: 'Altas Habilidades / Superdotação',
      description: 'Capacidade intelectual ou de aprendizagem elevada',
      color: '#6366f1',
      students: []
    },
    tdah: {
      key: 'tdah',
      label: 'TDAH',
      description: 'Déficit de Atenção e Hiperatividade',
      color: '#ea580c',
      students: []
    },
    tod: {
      key: 'tod',
      label: 'TOD',
      description: 'Transtorno Opositivo Desafiador',
      color: '#ef4444',
      students: []
    },
    transtornoAprendizagem: {
      key: 'transtornoAprendizagem',
      label: 'Transtornos de Aprendizagem (Dislexia/TPAC/etc)',
      description: 'Dislexia, Discalculia, Disgrafia, TPAC, etc.',
      color: '#14b8a6',
      students: []
    },
    outros: {
      key: 'outros',
      label: 'Outras Deficiências / Laudos Especificados',
      description: 'Outras condições descritas na ficha escolar',
      color: '#64748b',
      students: []
    }
  };

  students.forEach(student => {
    const defs = student.deficiencias || [];
    const defRaw = (student.deficienciasRaw || '').toLowerCase();
    const trans = student.transtornos || [];
    const transRaw = (student.transtornosRaw || '').toLowerCase();
    const combined = `${defRaw} ${transRaw} ${defs.join(' ')} ${trans.join(' ')}`.toLowerCase();

    if (!combined.trim() || combined === 'não informado' || combined === 'nenhum' || combined === '-') {
      return;
    }

    let matched = false;

    if (/autis|\btea\b|asperger/i.test(combined)) {
      categoriesMap.tea.students.push(student);
      matched = true;
    }
    if (combined.includes('intelect') || combined.includes('down') || combined.includes('cognit')) {
      categoriesMap.di.students.push(student);
      matched = true;
    }
    if (combined.includes('físic') || combined.includes('fisic') || combined.includes('motor') || combined.includes('paralisia') || combined.includes('cadeir')) {
      categoriesMap.df.students.push(student);
      matched = true;
    }
    if (combined.includes('auditiv') || combined.includes('surdez') || combined.includes('surdo') || combined.includes('hipoacusi')) {
      categoriesMap.da.students.push(student);
      matched = true;
    }
    if (combined.includes('visual') || combined.includes('cegueir') || combined.includes('cego') || combined.includes('baixa visão') || combined.includes('baixa visao')) {
      categoriesMap.dv.students.push(student);
      matched = true;
    }
    if (combined.includes('múltipl') || combined.includes('multipl')) {
      categoriesMap.dm.students.push(student);
      matched = true;
    }
    if (combined.includes('altas habil') || combined.includes('superdota')) {
      categoriesMap.ah.students.push(student);
      matched = true;
    }
    if (/\btdah\b/i.test(combined) || combined.includes('déficit de aten') || combined.includes('deficit de aten') || combined.includes('hiperatividade')) {
      categoriesMap.tdah.students.push(student);
      matched = true;
    }
    if (/\btod\b/i.test(combined) || combined.includes('opositivo') || combined.includes('desafiador')) {
      categoriesMap.tod.students.push(student);
      matched = true;
    }
    if (combined.includes('dislex') || combined.includes('discalc') || combined.includes('disgraf') || /\btpac\b/i.test(combined) || combined.includes('processamento audit')) {
      categoriesMap.transtornoAprendizagem.students.push(student);
      matched = true;
    }

    if (!matched && (hasDeficienciaOuAutismo(student) || hasTranstornoAprendizagem(student))) {
      categoriesMap.outros.students.push(student);
    }
  });

  return Object.values(categoriesMap).filter(cat => cat.students.length > 0);
}

export interface SaebResourceCategory {
  resourceName: string;
  normalizedKey: string;
  count: number;
  students: StudentRecord[];
}

export function getSaebResourceBreakdown(students: StudentRecord[]): SaebResourceCategory[] {
  const resourceMap = new Map<string, { name: string; students: StudentRecord[] }>();

  students.forEach(st => {
    if (st.recursosSaeb && st.recursosSaeb.length > 0) {
      st.recursosSaeb.forEach(rec => {
        const cleanName = rec.trim();
        if (!isValidPcdToken(cleanName) || normPcd(cleanName).includes('nenhum')) return;

        const key = cleanName.toLowerCase();
        if (!resourceMap.has(key)) {
          resourceMap.set(key, { name: cleanName, students: [] });
        }
        resourceMap.get(key)!.students.push(st);
      });
    }
  });

  return Array.from(resourceMap.entries())
    .map(([, val]) => ({
      resourceName: val.name,
      normalizedKey: val.name.toLowerCase(),
      count: val.students.length,
      students: val.students
    }))
    .sort((a, b) => b.count - a.count);
}

