import { StudentRecord, AgeCutoffCriterion } from '../types';

export interface StudentAgeAnalysis {
  calculatedAge: number | null;
  expectedAge: number | null;
  status: 'ideal' | 'above_1' | 'distortion' | 'below' | 'na' | 'unknown';
  statusLabel: string;
  diffYears: number | null;
  birthYear: number | null;
}

function normStageText(val?: string): string {
  return (val || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Returns the last Wednesday of May for a given year.
 */
export function getLastWednesdayOfMay(year: number): Date {
  // May is month index 4 (0-based)
  const lastDay = new Date(year, 4, 31);
  const dayOfWeek = lastDay.getDay(); // 0 = Sun, 3 = Wed
  const diff = (dayOfWeek >= 3) ? (dayOfWeek - 3) : (dayOfWeek + 4);
  const lastWedDay = 31 - diff;
  return new Date(year, 4, lastWedDay);
}

/**
 * Extracts expected age for a given school stage (Etapa de Ensino).
 * Prioritizes etapaVinculoMulti when available (for multigrade classes).
 */
export function getExpectedAgeForStage(
  etapaEnsino?: string,
  nomeTurma?: string,
  etapaVinculoMulti?: string
): { expectedAge: number | null; isRange?: boolean; minAge?: number; maxAge?: number; isSpecialOrEJA?: boolean } {
  const multiNorm = normStageText(etapaVinculoMulti);
  const etapaNorm = normStageText(etapaEnsino);
  const turmaNorm = normStageText(nomeTurma);

  const combinedAll = `${multiNorm} ${etapaNorm} ${turmaNorm}`.trim();

  // EJA, AEE, Classe Especial and Atividade Complementar do not follow rigid age-grade distortion
  if (
    /\beja\b/.test(combinedAll) ||
    combinedAll.includes('jovens e adultos') ||
    combinedAll.includes('supletivo') ||
    /\baee\b/.test(combinedAll) ||
    combinedAll.includes('atendimento educacional especializado') ||
    combinedAll.includes('sala de recurso') ||
    combinedAll.includes('classe especial') ||
    combinedAll.includes('atividade complementar') ||
    etapaNorm.includes('nao se aplica')
  ) {
    return { expectedAge: null, isSpecialOrEJA: true };
  }

  // Primary source: explicit multigrade individual stage if provided, otherwise etapaEnsino + nomeTurma
  const primaryText = multiNorm || `${etapaNorm} ${turmaNorm}`.trim();
  const cleanText = primaryText
    .replace(/\bde\s+9\s+anos\b/g, '')
    .replace(/\b9[\s\-]?anos\b/g, '')
    .trim();

  // If class is multigrade/unificada and has no individual etapaVinculoMulti, check if multiple distinct grades appear
  if (!multiNorm && (cleanText.includes('multi') || cleanText.includes('unificad'))) {
    const matchedGrades = new Set<string>();
    const gradeRegex = /(?:^|\D)([1-9])\s*(?:º|°|ª|o|a)?\s*(?:ano|serie)/g;
    let m: RegExpExecArray | null;
    while ((m = gradeRegex.exec(cleanText)) !== null) {
      matchedGrades.add(m[1]);
    }
    if (matchedGrades.size !== 1) {
      return { expectedAge: null, isSpecialOrEJA: true };
    }
  }

  // Creche (0 to 3 years) — must come before Pré-escola / Infantil checks
  if (
    cleanText.includes('creche') ||
    cleanText.includes('bercario') ||
    cleanText.includes('maternal')
  ) {
    return { expectedAge: 2, isRange: true, minAge: 0, maxAge: 3 };
  }

  // Pré-escola / Educação Infantil (4 to 5 years) — avoid matching substring "pre" inside unrelated words
  if (
    /\bpre\b/.test(cleanText) ||
    /pre-?escola/.test(cleanText) ||
    cleanText.includes('pre escolar') ||
    cleanText.includes('jardim') ||
    cleanText.includes('educacao infantil') ||
    /\binfantil\b/.test(cleanText)
  ) {
    return { expectedAge: 5, isRange: true, minAge: 4, maxAge: 5 };
  }

  // Ensino Médio (check before Fundamental if "serie" appears)
  if (/(?:^|\D)1\s*(?:ª|a|º|°)?\s*(?:serie|em)\b/.test(cleanText) || /\b1em\b/.test(cleanText)) return { expectedAge: 15 };
  if (/(?:^|\D)2\s*(?:ª|a|º|°)?\s*(?:serie|em)\b/.test(cleanText) || /\b2em\b/.test(cleanText)) return { expectedAge: 16 };
  if (/(?:^|\D)3\s*(?:ª|a|º|°)?\s*(?:serie|em)\b/.test(cleanText) || /\b3em\b/.test(cleanText)) return { expectedAge: 17 };
  if (/(?:^|\D)4\s*(?:ª|a|º|°)?\s*(?:serie|em)\b/.test(cleanText) || /\b4em\b/.test(cleanText)) return { expectedAge: 18 };

  // Fundamental I (1º ao 5º Ano) — guarded against matching "21 anos", "11 anos", etc.
  if (/(?:^|\D)1\s*(?:º|°|o)?\s*ano\b/.test(cleanText)) return { expectedAge: 6 };
  if (/(?:^|\D)2\s*(?:º|°|o)?\s*ano\b/.test(cleanText)) return { expectedAge: 7 };
  if (/(?:^|\D)3\s*(?:º|°|o)?\s*ano\b/.test(cleanText)) return { expectedAge: 8 };
  if (/(?:^|\D)4\s*(?:º|°|o)?\s*ano\b/.test(cleanText)) return { expectedAge: 9 };
  if (/(?:^|\D)5\s*(?:º|°|o)?\s*ano\b/.test(cleanText)) return { expectedAge: 10 };

  // Fundamental II (6º ao 9º Ano)
  if (/(?:^|\D)6\s*(?:º|°|o)?\s*ano\b/.test(cleanText)) return { expectedAge: 11 };
  if (/(?:^|\D)7\s*(?:º|°|o)?\s*ano\b/.test(cleanText)) return { expectedAge: 12 };
  if (/(?:^|\D)8\s*(?:º|°|o)?\s*ano\b/.test(cleanText)) return { expectedAge: 13 };
  if (/(?:^|\D)9\s*(?:º|°|o)?\s*ano\b/.test(cleanText)) return { expectedAge: 14 };

  return { expectedAge: null };
}

/**
 * Calculates exact age on a specific target Date object.
 */
function getAgeOnDate(birthDate: Date, targetDate: Date): number {
  let age = targetDate.getFullYear() - birthDate.getFullYear();
  const monthDiff = targetDate.getMonth() - birthDate.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && targetDate.getDate() < birthDate.getDate())) {
    age--;
  }
  return age;
}

/**
 * Validates and constructs a valid calendar Date without rollover.
 */
function buildValidatedDate(y: number, mZeroBased: number, d: number): { birthDate: Date | null; birthYear: number | null } {
  if (isNaN(y) || isNaN(mZeroBased) || isNaN(d)) return { birthDate: null, birthYear: null };
  if (y < 1920 || y > 2035 || mZeroBased < 0 || mZeroBased > 11 || d < 1 || d > 31) {
    return { birthDate: null, birthYear: null };
  }
  const dt = new Date(y, mZeroBased, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mZeroBased || dt.getDate() !== d) {
    return { birthDate: null, birthYear: null };
  }
  return { birthDate: dt, birthYear: y };
}

/**
 * Parses birth date string (DD/MM/YYYY or YYYY-MM-DD or YYYY)
 */
export function parseBirthDate(dataNascimentoStr?: string): { birthDate: Date | null; birthYear: number | null } {
  if (!dataNascimentoStr) return { birthDate: null, birthYear: null };
  const str = dataNascimentoStr.trim();
  if (!str || str === '-' || str === '--') return { birthDate: null, birthYear: null };

  if (str.includes('/')) {
    const parts = str.split('/');
    if (parts.length === 3) {
      const d = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10) - 1;
      const y = parseInt(parts[2], 10);
      return buildValidatedDate(y, m, d);
    }
  } else if (str.includes('-')) {
    const parts = str.split('-');
    if (parts.length === 3) {
      const y = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10) - 1;
      const d = parseInt(parts[2], 10);
      return buildValidatedDate(y, m, d);
    }
  } else if (/^\d{4}$/.test(str)) {
    const y = parseInt(str, 10);
    return buildValidatedDate(y, 0, 1);
  }

  return { birthDate: null, birthYear: null };
}

/**
 * Analyzes a student's age status according to the selected criterion.
 */
export function analyzeStudentAge(
  student: StudentRecord,
  censusYearStr: string,
  criterion: AgeCutoffCriterion = 'inep_birth_year'
): StudentAgeAnalysis {
  const censusYear = parseInt(censusYearStr, 10) || 2026;
  const { birthDate, birthYear } = parseBirthDate(student.dataNascimento);

  const fallbackAge =
    typeof student.idade === 'number' && !isNaN(student.idade) && student.idade >= 0 && student.idade < 120
      ? student.idade
      : null;

  let calculatedAge: number | null = null;

  if (criterion === 'inep_birth_year') {
    // Official INEP Rule: Age completed in the census year = censusYear - birthYear
    if (birthYear) {
      calculatedAge = censusYear - birthYear;
    } else if (fallbackAge !== null) {
      calculatedAge = fallbackAge;
    }
  } else if (criterion === 'march_31') {
    // Cutoff Date: March 31 of censusYear
    const cutoff = new Date(censusYear, 2, 31);
    if (birthDate) {
      calculatedAge = getAgeOnDate(birthDate, cutoff);
    } else if (fallbackAge !== null) {
      calculatedAge = fallbackAge;
    }
  } else if (criterion === 'may_last_wednesday') {
    // Cutoff Date: Last Wednesday of May of censusYear
    const cutoff = getLastWednesdayOfMay(censusYear);
    if (birthDate) {
      calculatedAge = getAgeOnDate(birthDate, cutoff);
    } else if (fallbackAge !== null) {
      calculatedAge = fallbackAge;
    }
  }

  const stageInfo = getExpectedAgeForStage(student.etapaEnsino, student.nomeTurma, student.etapaVinculoMulti);

  if (stageInfo.isSpecialOrEJA) {
    return {
      calculatedAge,
      expectedAge: null,
      status: 'na',
      statusLabel: 'EJA / AEE / Multissérie Flexível',
      diffYears: null,
      birthYear
    };
  }

  if (calculatedAge === null || calculatedAge < 0 || stageInfo.expectedAge === null) {
    return {
      calculatedAge,
      expectedAge: stageInfo.expectedAge,
      status: 'unknown',
      statusLabel: 'Data de Nascimento/Série não informada',
      diffYears: null,
      birthYear
    };
  }

  // Check Range (for Nursery / Preschool)
  if (stageInfo.isRange && stageInfo.minAge !== undefined && stageInfo.maxAge !== undefined) {
    if (calculatedAge >= stageInfo.minAge && calculatedAge <= stageInfo.maxAge) {
      return {
        calculatedAge,
        expectedAge: stageInfo.expectedAge,
        status: 'ideal',
        statusLabel: 'Faixa Etária Ideal',
        diffYears: 0,
        birthYear
      };
    } else if (calculatedAge === stageInfo.maxAge + 1) {
      return {
        calculatedAge,
        expectedAge: stageInfo.expectedAge,
        status: 'above_1',
        statusLabel: '1 Ano Acima da Faixa',
        diffYears: 1,
        birthYear
      };
    } else if (calculatedAge > stageInfo.maxAge + 1) {
      return {
        calculatedAge,
        expectedAge: stageInfo.expectedAge,
        status: 'distortion',
        statusLabel: 'Distorção Idade-Série (2+ anos)',
        diffYears: calculatedAge - stageInfo.maxAge,
        birthYear
      };
    } else {
      return {
        calculatedAge,
        expectedAge: stageInfo.expectedAge,
        status: 'below',
        statusLabel: 'Abaixo da Faixa Etária',
        diffYears: calculatedAge - stageInfo.minAge,
        birthYear
      };
    }
  }

  // Exact expected age comparison (Fundamental & Médio)
  const diffYears = calculatedAge - stageInfo.expectedAge;

  if (diffYears === 0) {
    return {
      calculatedAge,
      expectedAge: stageInfo.expectedAge,
      status: 'ideal',
      statusLabel: 'Faixa Etária Ideal',
      diffYears: 0,
      birthYear
    };
  } else if (diffYears === 1) {
    return {
      calculatedAge,
      expectedAge: stageInfo.expectedAge,
      status: 'above_1',
      statusLabel: '1 Ano Acima da Faixa',
      diffYears: 1,
      birthYear
    };
  } else if (diffYears >= 2) {
    return {
      calculatedAge,
      expectedAge: stageInfo.expectedAge,
      status: 'distortion',
      statusLabel: 'Distorção Idade-Série INEP (2+ anos)',
      diffYears,
      birthYear
    };
  } else {
    return {
      calculatedAge,
      expectedAge: stageInfo.expectedAge,
      status: 'below',
      statusLabel: 'Abaixo da Faixa Etária',
      diffYears,
      birthYear
    };
  }
}
