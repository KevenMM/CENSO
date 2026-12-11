import { StudentRecord } from '../types';

/**
 * Checks if a given year has the SAEB national assessment.
 * SAEB occurs in ODD years (2023, 2025, 2027, etc.).
 */
export function isSaebYear(yearStr: string | number): boolean {
  const y = typeof yearStr === 'number' ? yearStr : parseInt(String(yearStr), 10);
  if (isNaN(y)) return false;
  return y % 2 !== 0;
}

function getSaebGradeSourceText(student: StudentRecord): string {
  const clean = (s?: string) =>
    (s || '')
      .toUpperCase()
      .replace(/DE\s*9\s*ANOS/g, '')
      .replace(/9-?ANOS/g, '')
      .trim();

  const multi = clean(student.etapaVinculoMulti);
  const etapa = clean(student.etapaEnsino);
  const turma = clean(student.nomeTurma);

  if (etapa.includes('EJA') || turma.includes('EJA') || etapa.includes('AEE') || etapa.includes('COMPLEMENTAR')) {
    return 'EXCLUIR_SAEB';
  }

  // 1. Prioritize individual multi-grade binding stage if present
  if (multi && multi !== '--' && !multi.includes('NAO SE APLICA') && !multi.includes('NÃO SE APLICA') && !multi.includes('MULTI')) {
    return multi;
  }

  // 2. Check specific grade inside Etapa de Ensino (unless generic multi)
  if (etapa && !etapa.includes('MULTI') && !etapa.includes('FLUXO')) {
    if (/\b[1-9]\s*(º|°|ª)?\s*(ANO|SERIE|SÉRIE)\b/.test(etapa) || /\b[1-9](º|°|ª)\b/.test(etapa)) {
      return etapa;
    }
  }

  // 3. Last resort: Nome da Turma (only if NOT a multi-grade class range like "1º AO 5º ANO")
  const isMultiTurmaName =
    turma.includes('MULTI') ||
    turma.includes('FLUXO') ||
    /\b[1-9]\s*(º|°|ª)?\s*(AO|A|E|,|\/|-)\s*[1-9]\b/.test(turma);

  if (!isMultiTurmaName) {
    return `${etapa} ${turma}`.trim();
  }

  return etapa;
}

/**
 * Checks if a student is enrolled in a grade/stage evaluated by SAEB:
 * - 2º ano, 5º ano, 9º ano (Ensino Fundamental)
 * - 3ª série / 3º ano (Ensino Médio)
 */
export function isSaebEligibleStudent(student: StudentRecord): boolean {
  const combined = getSaebGradeSourceText(student);
  if (combined === 'EXCLUIR_SAEB') return false;

  // 2º ano EF
  if (/\b(2º|2°|2|SEGUNDO)\s*(ANO|SERIE|SÉRIE)\b/.test(combined) || combined.includes('2º ANO') || combined.includes('2 ANO')) {
    return true;
  }
  // 5º ano EF
  if (/\b(5º|5°|5|QUINTO)\s*(ANO|SERIE|SÉRIE)\b/.test(combined) || combined.includes('5º ANO') || combined.includes('5 ANO')) {
    return true;
  }
  // 9º ano EF
  if (/\b(9º|9°|9|NONO)\s*(ANO|SERIE|SÉRIE)\b/.test(combined) || combined.includes('9º ANO') || combined.includes('9 ANO')) {
    return true;
  }
  // 3ª série / 3º ano EM
  const isMedio = /\b(MEDIO|MÉDIO|E\.M\.?)\b/.test(combined) || /\bS[ÉE]RIE\b/.test(combined);
  if (
    isMedio &&
    (/\b(?:3\s*[ªº°]|TERCEIR[AO])(?:\s*(?:S[ÉE]RIE|ANO|E\.?M\.?))?(?=$|[\s\-/(),])/i.test(combined) ||
      /\b3\s*(?:S[ÉE]RIE|ANO)\b/i.test(combined))
  ) {
    return true;
  }

  return false;
}

/**
 * Checks if a student is in a projected grade for next year's SAEB (even year -> odd year):
 * - 1º ano (will be 2º ano)
 * - 4º ano (will be 5º ano)
 * - 8º ano (will be 9º ano)
 * - 2ª série (will be 3ª série)
 */
export function isSaebProjectedStudent(student: StudentRecord): boolean {
  const combined = getSaebGradeSourceText(student);
  if (combined === 'EXCLUIR_SAEB') return false;

  // 1º ano EF
  if (/\b(1º|1°|1|PRIMEIRO)\s*(ANO|SERIE|SÉRIE)\b/.test(combined) || combined.includes('1º ANO') || combined.includes('1 ANO')) {
    return true;
  }
  // 4º ano EF
  if (/\b(4º|4°|4|QUARTO)\s*(ANO|SERIE|SÉRIE)\b/.test(combined) || combined.includes('4º ANO') || combined.includes('4 ANO')) {
    return true;
  }
  // 8º ano EF
  if (/\b(8º|8°|8|OITAVO)\s*(ANO|SERIE|SÉRIE)\b/.test(combined) || combined.includes('8º ANO') || combined.includes('8 ANO')) {
    return true;
  }
  // 2ª série / 2º ano EM
  const isMedio = /\b(MEDIO|MÉDIO|E\.M\.?)\b/.test(combined) || /\bS[ÉE]RIE\b/.test(combined);
  if (
    isMedio &&
    (/\b(?:2\s*[ªº°]|SEGUND[AO])(?:\s*(?:S[ÉE]RIE|ANO|E\.?M\.?))?(?=$|[\s\-/(),])/i.test(combined) ||
      /\b2\s*(?:S[ÉE]RIE|ANO)\b/i.test(combined))
  ) {
    return true;
  }

  return false;
}

/**
 * Gets count of SAEB applicants for a dataset year, or projected applicants if even year.
 */
export function getSaebApplicantsCount(students: StudentRecord[], yearStr: string | number): { 
  count: number; 
  isSaebYear: boolean; 
  eligibleStudents: StudentRecord[];
  projectedCount: number;
  projectedStudents: StudentRecord[];
} {
  const activeSaeb = isSaebYear(yearStr);
  const eligibleStudents = students.filter(isSaebEligibleStudent);
  const projectedStudents = students.filter(isSaebProjectedStudent);

  return { 
    count: activeSaeb ? eligibleStudents.length : 0, 
    isSaebYear: activeSaeb, 
    eligibleStudents: activeSaeb ? eligibleStudents : [],
    projectedCount: projectedStudents.length,
    projectedStudents
  };
}
