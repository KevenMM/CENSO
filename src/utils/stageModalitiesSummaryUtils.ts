import { ClassRecord, StudentRecord, TeacherRecord } from '../types';
import { getPcdBreakdown } from './pcdUtils';
import { analyzeIntegralAndComplementar, isClassAEE, isClassComplementar } from './integralComplementarUtils';
import { cleanTurmaNameForMatch } from './teacherSubjectUtils';

export interface ModalityLineItem {
  label: string;
  sublabel?: string;
  periodoBadge?: 'PARCIAL' | 'INTEGRAL' | 'CONTRATURNO' | 'GERAL' | 'INCLUSÃO';
  classes: ClassRecord[];
  originClassesWithIntegralStudents?: ClassRecord[]; // Turmas parciais que possuem alunos atingindo >= 35h via Complementar
  students: StudentRecord[];
  directIntegralStudentsCount?: number;
  composedIntegralStudentsCount?: number;
  extraEnrollmentsCount?: number;
}

export interface SchoolStageSpreadsheetRow {
  codigoInep: string;
  schoolName: string;
  periodo: 'PARCIAL' | 'INTEGRAL' | 'CONTRATURNO';
  etapa:
    | 'CRECHE'
    | 'PRÉ-ESCOLA'
    | 'FUNDAMENTAL - ANOS INICIAIS'
    | 'FUNDAMENTAL - ANOS FINAIS'
    | 'EJA - ANOS INICIAIS (1º SEG.)'
    | 'EJA - ANOS FINAIS (2º SEG.)'
    | 'ATIVIDADE COMPLEMENTAR'
    | 'AEE (EDUC. ESPECIAL)';
  isCurricular: boolean;
  classesCount: number;
  studentsCount: number;
  directStudentsCount: number;
  composedStudentsCount: number;
  classes: ClassRecord[];
  students: StudentRecord[];
}

export interface StageModalitySummary {
  // 1. Educação Infantil
  crecheParcial: ModalityLineItem;
  crecheIntegral: ModalityLineItem;
  crecheTotal: ModalityLineItem;
  preEscolaParcial: ModalityLineItem;
  preEscolaIntegral: ModalityLineItem;
  preEscolaTotal: ModalityLineItem;
  educacaoInfantilTotal: ModalityLineItem;

  // 2. Ensino Fundamental
  anosIniciaisRegular: ModalityLineItem;
  anosIniciaisIntegral: ModalityLineItem;
  anosIniciaisTotal: ModalityLineItem;
  anosFinaisRegular: ModalityLineItem;
  anosFinaisIntegral: ModalityLineItem;
  anosFinaisTotal: ModalityLineItem;
  ensinoFundamentalTotal: ModalityLineItem;

  // 3. EJA
  ejaAnosIniciais: ModalityLineItem;
  ejaAnosFinais: ModalityLineItem;
  ejaTotal: ModalityLineItem;

  // 4. Atividade Complementar
  atividadeComplementarTotal: ModalityLineItem;
  atividadeComplementarIntegral35h: ModalityLineItem;
  atividadeComplementarParcialUnder35h: ModalityLineItem;

  // 5. Educação Especial & Inclusão
  aeeAtendimento: ModalityLineItem;
  classesInclusivas: ModalityLineItem;
  alunosEducacaoEspecialMEC: ModalityLineItem;
  alunosSoPcdSemTranstorno: ModalityLineItem;
  alunosTranstornos: ModalityLineItem;
  alunosInclusaoGeralTotal: ModalityLineItem;

  // 6. Planilha Por Escola (Modelo Oficial INEP | NOME ESCOLA | PERÍODO | ETAPA | TURMAS | ALUNOS)
  schoolSpreadsheetRows: SchoolStageSpreadsheetRow[];

  // Totais Gerais
  totalRegularClasses: ClassRecord[];
  totalAllActiveClasses: ClassRecord[];
  totalCurricularStudents: StudentRecord[];
  totalUniqueStudents: StudentRecord[];
  exclusiveAeeStudents: StudentRecord[];
  exclusiveAeeCount: number;
  totalGeralCensoCount: number;
}

function normalizeStr(s?: string): string {
  return (s || '')
    .toLowerCase()
    .replace(/\b([1-9])\uFFFD(?=\s*(?:ano|serie)\b)/gi, '$1º')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/de 9 anos/g, '')
    .replace(/9-anos/g, '')
    .replace(/9anos/g, '')
    .trim();
}

export type DetailedStageBucket =
  | 'creche'
  | 'pre_escola'
  | 'anos_iniciais'
  | 'anos_finais'
  | 'eja_iniciais'
  | 'eja_finais'
  | 'complementar'
  | 'aee'
  | 'outros';

export function classifyClassDetailedBucket(cls: Partial<ClassRecord>): DetailedStageBucket {
  if (isClassAEE(cls)) return 'aee';
  if (isClassComplementar(cls)) return 'complementar';

  const text = normalizeStr(`${cls.etapaEnsino || ''} ${cls.nomeTurma || ''} ${cls.tipoTurma || ''} ${cls.etapaAgregada || ''}`);

  const hasNumberedEjaPeriodo =
    /\b([1-9]|10)\s*(?:º|°|ª|o|a)?\s*periodo\b/i.test(text) &&
    !/\bperiodo\s+(integral|parcial|matutino|vespertino|noturno|diurno)\b/i.test(text);

  // 1. EJA
  if (
    text.includes('eja') ||
    text.includes('jovens e adultos') ||
    text.includes('supletivo') ||
    hasNumberedEjaPeriodo
  ) {
    const isFinaisEja =
      text.includes('finais') ||
      text.includes('2º segmento') ||
      text.includes('2o segmento') ||
      text.includes('segundo segmento') ||
      text.includes('etapa ii') ||
      text.includes('totalidade final') ||
      /\b([6789]|10)\s*(?:º|°|ª|o|a)?\s*periodo\b/i.test(text) ||
      /\b([6789]|10)\s*(?:º|°|ª|o|a)?\s*(?:ano|serie|etapa|periodo|termo|fase)\b/i.test(text) ||
      /\beja\s*(vi|vii|viii|ix|x|[6789]|10)\b/i.test(text);

    if (isFinaisEja) return 'eja_finais';
    if (
      text.includes('eja') ||
      text.includes('jovens e adultos') ||
      text.includes('supletivo') ||
      hasNumberedEjaPeriodo
    ) {
      return 'eja_iniciais';
    }
  }

  // 2. Educação Infantil: Creche vs Pré-escola
  const isCreche =
    text.includes('creche') ||
    text.includes('bercario') ||
    text.includes('maternal') ||
    text.includes('0 a 3') ||
    text.includes('bebes') ||
    text.includes('criancas bem pequenas') ||
    /\binfantil\s*(i|ii|iii|1|2|3)\b/i.test(text);

  if (isCreche) return 'creche';

  const isPreEscola =
    text.includes('pre-escola') ||
    text.includes('pre escola') ||
    text.includes('pre i') ||
    text.includes('pre ii') ||
    text.includes('pre 1') ||
    text.includes('pre 2') ||
    text.includes('jardim') ||
    text.includes('4 e 5 anos') ||
    text.includes('criancas pequenas') ||
    text.includes('socializacao') ||
    /\bpre\b/i.test(text) ||
    /\binfantil\s*(iv|v|4|5)\b/i.test(text) ||
    text.includes('educacao infantil');

  if (isPreEscola) return 'pre_escola';

  // 3. Ensino Fundamental: Anos Finais (6º ao 9º)
  const isAnosFinais =
    text.includes('finais') ||
    text.includes('fundamental 2') ||
    text.includes('fundamental ii') ||
    text.includes('fund 2') ||
    text.includes('fund ii') ||
    text.includes('2º segmento') ||
    /\b[6789]\s*(?:º|°|ª|o|a)?\s*(?:ano|serie)\b/i.test(text) ||
    /\b[6789](?:º|°|ª)(?=$|[\s,./-]|[a-f]\b)/i.test(text) ||
    /\b[6789]\s*[a-f]\b/i.test(normalizeStr(cls.nomeTurma));

  if (isAnosFinais) return 'anos_finais';

  // 4. Ensino Fundamental: Anos Iniciais (1º ao 5º)
  const isAnosIniciais =
    text.includes('iniciais') ||
    text.includes('fundamental 1') ||
    text.includes('fundamental i') ||
    text.includes('fund 1') ||
    text.includes('fund i') ||
    text.includes('1º segmento') ||
    text.includes('alfabetizacao') ||
    text.includes('multi') ||
    text.includes('fluxo') ||
    /\b[12345]\s*(?:º|°|ª|o|a)?\s*(?:ano|serie)\b/i.test(text) ||
    /\b[12345](?:º|°|ª)(?=$|[\s,./-]|[a-f]\b)/i.test(text) ||
    /\b[12345]\s*[a-f]\b/i.test(normalizeStr(cls.nomeTurma)) ||
    text.includes('fundamental');

  if (isAnosIniciais) return 'anos_iniciais';

  return 'outros';
}

export function isMultiClassName(normTurma: string): boolean {
  if (!normTurma) return false;
  if (
    normTurma.includes('multi') ||
    normTurma.includes('fluxo') ||
    normTurma.includes('unificada') ||
    normTurma.includes('aceleracao')
  ) {
    return true;
  }
  const strippedAge = normTurma.replace(/\b0?\s*a\s*3\s*anos\b/gi, '').replace(/\b4\s*e\s*5\s*anos\b/gi, '');
  if (/\b[1-9]\s*(º|°|ª|o|a)?\s*(ao|a|e|,|\/|-)\s*[1-9]\b/.test(strippedAge)) {
    return true;
  }
  const digitMatches = Array.from(strippedAge.matchAll(/\b([1-9])\s*(º|°|ª|o|a)?\s*(ano|serie)?\b/g)).map(m => m[1]);
  return new Set(digitMatches).size >= 2;
}

function isGenericOrSecondaryStage(norm: string): boolean {
  if (!norm || norm === '--' || norm === '-') return true;
  return (
    norm.includes('nao se aplica') ||
    norm.includes('aee') ||
    norm.includes('atendimento educacional especializado') ||
    norm.includes('sala de recurso') ||
    norm.includes('complementar') ||
    norm.includes('oficina') ||
    norm.includes('mais educacao')
  );
}

export function classifyStudentCurricularBucket(st: StudentRecord, classLookup?: Map<string, ClassRecord>): DetailedStageBucket {
  const sSchool = (st.schoolName || '').trim().toLowerCase();
  const findClassByCode = (rawCode?: string): ClassRecord | undefined => {
    const cCode = (rawCode || '').trim();
    if (!cCode || !classLookup) return undefined;
    if (sSchool && classLookup.has(`code:${sSchool}|${cCode}`)) {
      return classLookup.get(`code:${sSchool}|${cCode}`);
    }
    if (cCode.length > 4 || !sSchool) {
      return classLookup.get(`code:${cCode}`);
    }
    return undefined;
  };

  const matchedPrimaryCls = findClassByCode(st.codigoTurma);

  // Strict lookup priority requested:
  // 1. Etapa de vínculo do(a) aluno(a) (Para turmas do tipo multi)
  // 2. Etapa de ensino (student and matched regular class)
  // 3. Last resort: Nome da Turma
  const stageOnlyTexts: string[] = [];
  const turmaOnlyTexts: string[] = [];

  const pushIfRegular = (target: string[], raw?: string) => {
    if (!raw) return;
    const norm = normalizeStr(raw);
    if (!isGenericOrSecondaryStage(norm)) {
      target.push(raw.trim());
    }
  };

  pushIfRegular(stageOnlyTexts, st.etapaVinculoMulti);
  pushIfRegular(stageOnlyTexts, st.etapaEnsino);
  if (matchedPrimaryCls) {
    pushIfRegular(stageOnlyTexts, matchedPrimaryCls.etapaEnsino);
  }
  if (st.allTurmas && st.allTurmas.length > 0) {
    st.allTurmas.forEach(t => {
      const cls = findClassByCode(t.codigoTurma);
      pushIfRegular(stageOnlyTexts, t.etapaEnsino);
      if (cls) {
        pushIfRegular(stageOnlyTexts, cls.etapaEnsino);
      }
    });
  }

  pushIfRegular(turmaOnlyTexts, st.nomeTurma);
  if (st.allTurmas && st.allTurmas.length > 0) {
    st.allTurmas.forEach(t => pushIfRegular(turmaOnlyTexts, t.nomeTurma));
  }

  // Try stage fields first (ignoring generic "Educação Infantil" only if nomeTurma clarifies Creche vs Pré)
  for (const raw of stageOnlyTexts) {
    const norm = normalizeStr(raw);
    const bucket = classifyClassDetailedBucket({ etapaEnsino: raw, nomeTurma: '' });
    if (bucket === 'pre_escola' && !norm.includes('pre') && norm.includes('educacao infantil')) {
      // Generic "Educação Infantil": check nomeTurma first to see if it specifies Creche/Maternal/Berçário
      for (const tr of turmaOnlyTexts) {
        const tb = classifyClassDetailedBucket({ nomeTurma: tr, etapaEnsino: '' });
        if (tb === 'creche' || tb === 'pre_escola') return tb;
      }
      return 'pre_escola';
    }
    if (bucket !== 'outros' && bucket !== 'aee' && bucket !== 'complementar') {
      return bucket;
    }
  }

  // Last resort: check Nome da Turma
  for (const raw of turmaOnlyTexts) {
    const bucket = classifyClassDetailedBucket({ nomeTurma: raw, etapaEnsino: '' });
    if (bucket !== 'outros' && bucket !== 'aee' && bucket !== 'complementar') {
      return bucket;
    }
  }

  return 'anos_iniciais';
}

export interface SeriesClassification {
  seriesKey: string;
  groupOrder: number;
  seriesLabel: string;
  stageGroupLabel: string;
  shortLabel: string;
  isFromMulti: boolean;
  isMultiWithoutGrade: boolean;
}

/**
 * Classifies a student into their exact Year/Series using STRICT priority (ZERO age guessing):
 * 1. "Etapa de vínculo do(a) aluno(a) (Para turmas do tipo multi)" (etapaVinculoMulti)
 * 2. "Etapa de ensino" (etapaEnsino / matched class etapaEnsino)
 * 3. Last resort: "Nome da Turma" (skipped for Fundamental grade extraction if multi-grade range name like "1º AO 5º ANO")
 */
export function classifyStudentExactYearSeries(
  st: StudentRecord,
  classes?: ClassRecord[]
): SeriesClassification {
  const stSchool = (st.schoolName || '').trim().toLowerCase();
  const matchedCls = classes?.find(c => {
    const cSchool = (c.schoolName || '').trim().toLowerCase();
    const sameSchool = !cSchool || !stSchool || cSchool === stSchool;
    const cCode = (c.codigoTurma || '').trim();
    const stCode = (st.codigoTurma || '').trim();
    if (cCode && stCode && cCode === stCode && (sameSchool || cCode.length > 4)) {
      return true;
    }
    return Boolean(
      c.nomeTurma &&
        st.nomeTurma &&
        cleanTurmaNameForMatch(c.nomeTurma) === cleanTurmaNameForMatch(st.nomeTurma) &&
        sameSchool
    );
  });

  const multiNorm = normalizeStr(st.etapaVinculoMulti);
  const etapaNorms = [
    normalizeStr(st.etapaEnsino),
    normalizeStr(matchedCls?.etapaEnsino),
    ...(st.allTurmas || [])
      .filter(
        t =>
          !isClassAEE(undefined, `${t.nomeTurma || ''} ${t.etapaEnsino || ''}`) &&
          !isClassComplementar(undefined, `${t.nomeTurma || ''} ${t.etapaEnsino || ''}`)
      )
      .map(t => normalizeStr(t.etapaEnsino))
  ].filter(v => v && v !== '--' && v !== '-' && !v.includes('nao se aplica'));

  const turmaNorms = [
    normalizeStr(st.nomeTurma),
    ...(st.allTurmas || [])
      .filter(
        t =>
          !isClassAEE(undefined, `${t.nomeTurma || ''} ${t.etapaEnsino || ''}`) &&
          !isClassComplementar(undefined, `${t.nomeTurma || ''} ${t.etapaEnsino || ''}`)
      )
      .map(t => normalizeStr(t.nomeTurma))
  ].filter(v => v && v !== '--' && v !== '-');

  const combinedStageNorm = [multiNorm, ...etapaNorms].filter(Boolean).join(' ');
  const primaryTurmaNorm = turmaNorms[0] || '';
  const isFromMulti = Boolean(
    (multiNorm && multiNorm !== '--') ||
      combinedStageNorm.includes('multi') ||
      combinedStageNorm.includes('fluxo') ||
      turmaNorms.some(t => isMultiClassName(t))
  );

  const makeResult = (
    seriesKey: string,
    groupOrder: number,
    seriesLabel: string,
    stageGroupLabel: string,
    shortLabel: string,
    isMultiWithoutGrade = false
  ): SeriesClassification => ({
    seriesKey,
    groupOrder,
    seriesLabel,
    stageGroupLabel,
    shortLabel,
    isFromMulti,
    isMultiWithoutGrade
  });

  const matchSpecificFromText = (norm: string, isTurmaField: boolean): SeriesClassification | null => {
    if (!norm || norm === '--' || norm.includes('nao se aplica')) return null;

    // 1. EJA check
    const hasNumberedEjaPeriodo =
      /\b([1-9]|10)\s*(?:º|°|ª|o|a)?\s*periodo\b/i.test(norm) &&
      !/\bperiodo\s+(integral|parcial|matutino|vespertino|noturno|diurno)\b/i.test(norm);

    if (
      norm.includes('eja') ||
      norm.includes('jovens e adultos') ||
      norm.includes('supletivo') ||
      (isTurmaField && hasNumberedEjaPeriodo)
    ) {
      const periodMatch = norm.match(/\b([6789]|10)\s*(?:º|°|ª|o|a)?\s*periodo\b/i);
      if (periodMatch) {
        const pNum = parseInt(periodMatch[1], 10);
        return makeResult(
          'eja_2',
          300 + pNum,
          `EJA 2º Segmento — ${pNum}º Período (Anos Finais)`,
          'EJA — Anos Finais (2º Segmento)',
          'EJA 2º'
        );
      }
      const isEjaFinais =
        norm.includes('finais') ||
        norm.includes('2º segmento') ||
        norm.includes('2o segmento') ||
        norm.includes('segundo segmento') ||
        norm.includes('etapa ii') ||
        norm.includes('totalidade final') ||
        /\b([6789]|10)\s*(?:º|°|ª|o|a)?\s*periodo\b/i.test(norm) ||
        /\b([6789]|10)\s*(?:º|°|ª|o|a)?\s*(?:ano|serie|etapa|periodo|termo)\b/i.test(norm);

      if (isEjaFinais) {
        return makeResult(
          'eja_2',
          310,
          'EJA 2º Segmento — Anos Finais (6º ao 9º/10º)',
          'EJA — Anos Finais (2º Segmento)',
          'EJA 2º'
        );
      }

      const isEjaIniciais =
        norm.includes('iniciais') ||
        norm.includes('1º segmento') ||
        norm.includes('1o segmento') ||
        norm.includes('primeiro segmento') ||
        norm.includes('etapa i') ||
        /\b[1-5]\s*(?:º|°|ª|o|a)?\s*(?:ano|serie|etapa|periodo|termo)\b/i.test(norm);

      if (isEjaIniciais || isTurmaField) {
        return makeResult(
          'eja_1',
          300,
          'EJA 1º Segmento — Anos Iniciais (1º ao 5º Ano)',
          'EJA — Anos Iniciais (1º Segmento)',
          'EJA 1º'
        );
      }

      // Generic "EJA" in stage field -> check turma fields first before assuming 1º segmento
      return null;
    }

    // 2. Educação Infantil — Creche
    if (
      norm.includes('creche') ||
      norm.includes('bercario') ||
      norm.includes('maternal') ||
      norm.includes('0 a 3') ||
      norm.includes('bebes') ||
      norm.includes('criancas bem pequenas') ||
      /\binfantil\s*(i|ii|iii|1|2|3)\b/i.test(norm)
    ) {
      return makeResult(
        'creche',
        10,
        'Educação Infantil — Creche (0 a 3 anos)',
        'Educação Infantil — Creche',
        'Creche'
      );
    }

    // 3. Educação Infantil — Pré-escola (Pré I / Pré II / Geral)
    const isPreII = norm.includes('pre ii') || norm.includes('pre 2') || /\binfantil\s*(v|5)\b/i.test(norm);
    if (isPreII) {
      return makeResult(
        'pre_2',
        22,
        'Educação Infantil — Pré-escola II (5 anos)',
        'Educação Infantil — Pré-escola',
        'Pré II'
      );
    }
    const isPreI = norm.includes('pre i') || norm.includes('pre 1') || /\binfantil\s*(iv|4)\b/i.test(norm);
    if (isPreI) {
      return makeResult(
        'pre_1',
        21,
        'Educação Infantil — Pré-escola I (4 anos)',
        'Educação Infantil — Pré-escola',
        'Pré I'
      );
    }
    const isGenericPre =
      norm.includes('pre-escola') ||
      norm.includes('pre escola') ||
      norm.includes('jardim') ||
      norm.includes('4 e 5 anos') ||
      norm.includes('criancas pequenas') ||
      norm.includes('socializacao') ||
      /\bpre\b/i.test(norm);

    if (isGenericPre) {
      // If stage says Pré-escola, allow turma name to refine into Pré I / Pré II if available
      if (!isTurmaField) {
        for (const tNorm of turmaNorms) {
          if (tNorm.includes('pre ii') || tNorm.includes('pre 2') || /\binfantil\s*(v|5)\b/i.test(tNorm)) {
            return makeResult(
              'pre_2',
              22,
              'Educação Infantil — Pré-escola II (5 anos)',
              'Educação Infantil — Pré-escola',
              'Pré II'
            );
          }
          if (tNorm.includes('pre i') || tNorm.includes('pre 1') || /\binfantil\s*(iv|4)\b/i.test(tNorm)) {
            return makeResult(
              'pre_1',
              21,
              'Educação Infantil — Pré-escola I (4 anos)',
              'Educação Infantil — Pré-escola',
              'Pré I'
            );
          }
        }
      }
      return makeResult(
        'pre_geral',
        20,
        'Educação Infantil — Pré-escola (4 e 5 anos)',
        'Educação Infantil — Pré-escola',
        'Pré-escola'
      );
    }

    // 4. Ensino Fundamental — Exact Year (1º ao 9º Ano)
    if (!isTurmaField) {
      if (!isMultiClassName(norm)) {
        const stageYearMatch =
          norm.match(/\b([1-9])\s*(?:º|°|ª|o|a)?\s*(?:ano|serie)\b/i) ||
          norm.match(/\b([1-9])(?:º|°|ª)(?=$|[\s,./-]|[a-f]\b)/i);
        if (stageYearMatch) {
          const yr = parseInt(stageYearMatch[1], 10);
          const isFinais = yr >= 6;
          return makeResult(
            `ano_${yr}`,
            100 + yr,
            `Ensino Fundamental — ${yr}º Ano (${isFinais ? 'Anos Finais' : 'Anos Iniciais'})`,
            isFinais ? 'Ensino Fundamental — Anos Finais (6º ao 9º)' : 'Ensino Fundamental — Anos Iniciais (1º ao 5º)',
            `${yr}º Ano`
          );
        }
      }
    } else {
      // Last resort: Nome da Turma (ONLY if NOT a multi-grade mixed class name)
      if (!isMultiClassName(norm)) {
        const turmaYearMatch =
          norm.match(/\b([1-9])\s*(?:º|°|ª|o|a)?\s*(?:ano|serie)\b/i) ||
          norm.match(/\b([1-9])(?:º|°|ª)(?=$|[\s,./-]|[a-f]\b)/i) ||
          norm.match(/^([1-9])\s*[a-f]\b/i);
        if (turmaYearMatch) {
          const yr = parseInt(turmaYearMatch[1], 10);
          const isFinais = yr >= 6;
          return makeResult(
            `ano_${yr}`,
            100 + yr,
            `Ensino Fundamental — ${yr}º Ano (${isFinais ? 'Anos Finais' : 'Anos Iniciais'})`,
            isFinais ? 'Ensino Fundamental — Anos Finais (6º ao 9º)' : 'Ensino Fundamental — Anos Iniciais (1º ao 5º)',
            `${yr}º Ano`
          );
        }
      }
    }

    return null;
  };

  // PRIORITY 1: Etapa de vínculo do(a) aluno(a) (Para turmas do tipo multi)
  if (multiNorm) {
    const res1 = matchSpecificFromText(multiNorm, false);
    if (res1) return res1;
  }

  // PRIORITY 2: Etapa de ensino (student + matched class)
  for (const eNorm of etapaNorms) {
    const res2 = matchSpecificFromText(eNorm, false);
    if (res2) return res2;
  }

  // PRIORITY 3 (LAST RESORT): Nome da Turma
  for (const tNorm of turmaNorms) {
    const res3 = matchSpecificFromText(tNorm, true);
    if (res3) return res3;
  }

  // Fallbacks WITHOUT EVER using student age (st.idade):
  const allText = `${combinedStageNorm} ${primaryTurmaNorm}`.trim();

  if (allText.includes('eja') || allText.includes('jovens') || allText.includes('supletivo')) {
    return makeResult(
      'eja_1',
      300,
      'EJA 1º Segmento — Anos Iniciais (1º ao 5º Ano)',
      'EJA — Anos Iniciais (1º Segmento)',
      'EJA 1º'
    );
  }

  if (isFromMulti || allText.includes('multi') || allText.includes('fluxo') || isMultiClassName(primaryTurmaNorm)) {
    if (allText.includes('infantil') || allText.includes('creche') || allText.includes('pre')) {
      return makeResult(
        'pre_geral',
        25,
        'Educação Infantil — Multi / Unificada (Sem etapa de vínculo)',
        'Educação Infantil — Pré-escola',
        'Inf. Multi',
        true
      );
    }
    if (allText.includes('finais')) {
      return makeResult(
        'fund_finais_multi_sem_serie',
        199,
        'Ensino Fundamental — Anos Finais Multi (Sem série de vínculo)',
        'Ensino Fundamental — Anos Finais (6º ao 9º)',
        'Multi Fin.',
        true
      );
    }
    return makeResult(
      'fund_multi_sem_serie',
      159,
      'Ensino Fundamental — Multi (Sem série de vínculo no Censo)',
      'Ensino Fundamental — Anos Iniciais (1º ao 5º)',
      'Multi*',
      true
    );
  }

  if (allText.includes('educacao infantil') || allText.includes('infantil')) {
    return makeResult(
      'pre_geral',
      20,
      'Educação Infantil — Pré-escola (4 e 5 anos)',
      'Educação Infantil — Pré-escola',
      'Pré-escola'
    );
  }

  if (allText.includes('finais')) {
    return makeResult(
      'fund_finais_sem_serie',
      198,
      'Ensino Fundamental — Anos Finais (Série não especificada)',
      'Ensino Fundamental — Anos Finais (6º ao 9º)',
      'Fund. Fin.'
    );
  }

  if (allText.includes('iniciais') || allText.includes('fundamental')) {
    return makeResult(
      'fund_iniciais_sem_serie',
      158,
      'Ensino Fundamental — Anos Iniciais (Série não especificada)',
      'Ensino Fundamental — Anos Iniciais (1º ao 5º)',
      'Fund. Ini.'
    );
  }

  return makeResult(
    'outras',
    400,
    st.etapaEnsino || st.nomeTurma || 'Outras Etapas / Atividades',
    'Outras Etapas',
    'Outras'
  );
}

/**
 * Universal sorting function requested by user: Escola > Turma > Nome do Aluno
 */
export function sortStudentsBySchoolTurmaName(students: StudentRecord[]): StudentRecord[] {
  return [...students].sort((a, b) => {
    const schA = (a.schoolName || '').trim();
    const schB = (b.schoolName || '').trim();
    if (schA !== schB) {
      return schA.localeCompare(schB, 'pt-BR');
    }
    const turA = (a.nomeTurma || '').trim();
    const turB = (b.nomeTurma || '').trim();
    if (turA !== turB) {
      return turA.localeCompare(turB, 'pt-BR', { numeric: true });
    }
    return (a.nome || '').trim().localeCompare((b.nome || '').trim(), 'pt-BR');
  });
}

/**
 * Resolves the specific School Name and INEP Code when printing/exporting records that belong to a single school,
 * even if "Todas as Escolas" (REDE_CONSOLIDADA) is currently selected in the top navbar.
 */
export function resolveContextSchoolHeader(
  records: Array<{ schoolName?: string; schoolInep?: string; codigoInep?: string }>,
  defaultSchoolName: string,
  defaultSchoolInep?: string
): {
  schoolName: string;
  schoolInep?: string;
  isSingleSchoolContext: boolean;
  isMultiSchool: boolean;
  displayHeaderLine: string;
} {
  const uniqueSchools = new Map<string, string | undefined>();
  records.forEach(r => {
    const sName = (r.schoolName || '').trim();
    const sInep = (r.schoolInep || r.codigoInep || '').trim() || undefined;
    if (
      sName &&
      !sName.startsWith('REDE MUNICIPAL') &&
      !sName.startsWith('SELEÇÃO (') &&
      sName !== 'Rede / Escola Selecionada'
    ) {
      if (!uniqueSchools.has(sName) || (!uniqueSchools.get(sName) && sInep)) {
        uniqueSchools.set(sName, sInep);
      }
    }
  });

  if (uniqueSchools.size === 1) {
    const [[singleName, singleInep]] = Array.from(uniqueSchools.entries());
    const fallbackInep =
      defaultSchoolInep && defaultSchoolInep !== 'REDE_CONSOLIDADA' && defaultSchoolInep !== 'SELECAO_ESCOLAS'
        ? defaultSchoolInep
        : undefined;
    const resolvedInep = singleInep || fallbackInep;
    return {
      schoolName: singleName,
      schoolInep: resolvedInep,
      isSingleSchoolContext: true,
      isMultiSchool: false,
      displayHeaderLine: resolvedInep ? `${singleName} (INEP: ${resolvedInep})` : singleName
    };
  }

  const isDefaultSingle =
    uniqueSchools.size <= 1 &&
    !defaultSchoolName.startsWith('REDE MUNICIPAL') &&
    !defaultSchoolName.startsWith('SELEÇÃO (') &&
    defaultSchoolInep !== 'REDE_CONSOLIDADA' &&
    defaultSchoolInep !== 'SELECAO_ESCOLAS';

  const resolvedInep =
    defaultSchoolInep && defaultSchoolInep !== 'REDE_CONSOLIDADA' && defaultSchoolInep !== 'SELECAO_ESCOLAS'
      ? defaultSchoolInep
      : undefined;

  return {
    schoolName: defaultSchoolName,
    schoolInep: defaultSchoolInep,
    isSingleSchoolContext: isDefaultSingle,
    isMultiSchool: !isDefaultSingle,
    displayHeaderLine: resolvedInep ? `${defaultSchoolName} (INEP: ${resolvedInep})` : defaultSchoolName
  };
}

export function buildStageModalitiesSummary(
  classes: ClassRecord[],
  students: StudentRecord[],
  teachers: TeacherRecord[] = []
): StageModalitySummary {
  // 1. Deduplicate classes (preserving school separation)
  const getClassDedupKey = (cls: ClassRecord): string => {
    const code = (cls.codigoTurma || '').trim();
    const school = (cls.schoolName || '').trim().toLowerCase();
    const name = cleanTurmaNameForMatch(cls.nomeTurma);
    if (code) {
      return code.length > 4 ? `code:${code}` : `code:${school}|${code}`;
    }
    return `name:${school}|${name}`;
  };

  const dedupedClassesMap = new Map<string, ClassRecord>();
  const classLookup = new Map<string, ClassRecord>();
  classes.forEach(cls => {
    const code = (cls.codigoTurma || '').trim();
    const school = (cls.schoolName || '').trim().toLowerCase();
    const name = cleanTurmaNameForMatch(cls.nomeTurma);
    const key = getClassDedupKey(cls);
    if (!dedupedClassesMap.has(key)) {
      dedupedClassesMap.set(key, cls);
    }
    if (code) {
      if (school) classLookup.set(`code:${school}|${code}`, cls);
      if (!classLookup.has(`code:${code}`)) classLookup.set(`code:${code}`, cls);
    }
    if (name) classLookup.set(`name:${school}|${name}`, cls);
  });
  const uniqueClasses = Array.from(dedupedClassesMap.values());

  // 2. Get Integral & Complementar intelligence (students, classes, teachers)
  const integralComp = analyzeIntegralAndComplementar(students, uniqueClasses, teachers);
  const directIntegralClassKeys = new Set(integralComp.integralDirectClasses.map(getClassDedupKey));

  const isClassDirectIntegral = (cls: ClassRecord): boolean => {
    return directIntegralClassKeys.has(getClassDedupKey(cls));
  };

  const totalIntegralStudentsSet = new Set(integralComp.totalIntegralStudents);
  const directIntegralStudentsSet = new Set(integralComp.directIntegralStudentsX);
  const composedIntegralStudentsSet = new Set(integralComp.composedIntegralStudentsY);

  // 3. Bucket classes
  const crecheParcialClasses: ClassRecord[] = [];
  const crecheIntegralClasses: ClassRecord[] = [];
  const preParcialClasses: ClassRecord[] = [];
  const preIntegralClasses: ClassRecord[] = [];
  const fundIniciaisRegularClasses: ClassRecord[] = [];
  const fundIniciaisIntegralClasses: ClassRecord[] = [];
  const fundFinaisRegularClasses: ClassRecord[] = [];
  const fundFinaisIntegralClasses: ClassRecord[] = [];
  const ejaIniciaisClasses: ClassRecord[] = [];
  const ejaFinaisClasses: ClassRecord[] = [];
  const compClasses: ClassRecord[] = [];
  const aeeClasses: ClassRecord[] = [];
  const regularClasses: ClassRecord[] = [];

  uniqueClasses.forEach(cls => {
    const bucket = classifyClassDetailedBucket(cls);
    const isInt = isClassDirectIntegral(cls);

    if (bucket === 'aee') {
      aeeClasses.push(cls);
      return;
    }
    if (bucket === 'complementar') {
      compClasses.push(cls);
      return;
    }

    regularClasses.push(cls);

    if (bucket === 'creche') {
      if (isInt) crecheIntegralClasses.push(cls);
      else crecheParcialClasses.push(cls);
    } else if (bucket === 'pre_escola') {
      if (isInt) preIntegralClasses.push(cls);
      else preParcialClasses.push(cls);
    } else if (bucket === 'anos_iniciais') {
      if (isInt) fundIniciaisIntegralClasses.push(cls);
      else fundIniciaisRegularClasses.push(cls);
    } else if (bucket === 'anos_finais') {
      if (isInt) fundFinaisIntegralClasses.push(cls);
      else fundFinaisRegularClasses.push(cls);
    } else if (bucket === 'eja_iniciais') {
      ejaIniciaisClasses.push(cls);
    } else if (bucket === 'eja_finais') {
      ejaFinaisClasses.push(cls);
    } else {
      if (isInt) fundIniciaisIntegralClasses.push(cls);
      else fundIniciaisRegularClasses.push(cls);
    }
  });

  // 4. Bucket curricular students (NEVER drop Exclusive AEE students into Anos Iniciais)
  const crecheParcialStudents: StudentRecord[] = [];
  const crecheIntegralStudents: StudentRecord[] = [];
  const preParcialStudents: StudentRecord[] = [];
  const preIntegralStudents: StudentRecord[] = [];
  const fundIniciaisRegularStudents: StudentRecord[] = [];
  const fundIniciaisIntegralStudents: StudentRecord[] = [];
  const fundFinaisRegularStudents: StudentRecord[] = [];
  const fundFinaisIntegralStudents: StudentRecord[] = [];
  const ejaIniciaisStudents: StudentRecord[] = [];
  const ejaFinaisStudents: StudentRecord[] = [];

  const curricularStudentsList = [
    ...integralComp.curricularRegularStudents,
    ...integralComp.exclusiveComplementarStudents
  ];

  curricularStudentsList.forEach(st => {
    const bucket = classifyStudentCurricularBucket(st, classLookup);
    const isInt = totalIntegralStudentsSet.has(st);

    if (bucket === 'creche') {
      if (isInt) crecheIntegralStudents.push(st);
      else crecheParcialStudents.push(st);
    } else if (bucket === 'pre_escola') {
      if (isInt) preIntegralStudents.push(st);
      else preParcialStudents.push(st);
    } else if (bucket === 'anos_iniciais') {
      if (isInt) fundIniciaisIntegralStudents.push(st);
      else fundIniciaisRegularStudents.push(st);
    } else if (bucket === 'anos_finais') {
      if (isInt) fundFinaisIntegralStudents.push(st);
      else fundFinaisRegularStudents.push(st);
    } else if (bucket === 'eja_iniciais') {
      ejaIniciaisStudents.push(st);
    } else if (bucket === 'eja_finais') {
      ejaFinaisStudents.push(st);
    }
  });

  // Find origin regular classes that have students achieving Integral via Atividade Complementar
  const findOriginClassesForStudents = (studentList: StudentRecord[], candidateClasses: ClassRecord[]): ClassRecord[] => {
    const matched = new Set<ClassRecord>();
    studentList.forEach(st => {
      const sSchool = (st.schoolName || '').trim().toLowerCase();
      candidateClasses.forEach(cls => {
        const cSchool = (cls.schoolName || '').trim().toLowerCase();
        if (cSchool && sSchool && cSchool !== sSchool) return;
        const cCode = (cls.codigoTurma || '').trim();
        const cName = cleanTurmaNameForMatch(cls.nomeTurma);
        const matchPrimary =
          (cCode && st.codigoTurma && cCode === st.codigoTurma.trim()) ||
          (cName && cleanTurmaNameForMatch(st.nomeTurma) === cName);
        const matchAlt = st.allTurmas?.some(
          t =>
            (cCode && t.codigoTurma && cCode === t.codigoTurma.trim()) ||
            (cName && cleanTurmaNameForMatch(t.nomeTurma) === cName)
        );
        if (matchPrimary || matchAlt) matched.add(cls);
      });
    });
    return Array.from(matched);
  };

  // 5. Special Education & Inclusion metrics
  const pcdBreakdown = getPcdBreakdown(students);
  const inclusionStudentsSet = new Set(pcdBreakdown.uniqueInclusionStudents);
  const transtornosSet = new Set(pcdBreakdown.transtornosStudents);
  const soPcdSemTranstornoList = pcdBreakdown.uniqueInclusionStudents.filter(s => !transtornosSet.has(s));

  const classesInclusivasList: ClassRecord[] = [];
  const studentsInClassesInclusivasSet = new Set<StudentRecord>();

  regularClasses.forEach(cls => {
    const cSchool = (cls.schoolName || '').trim().toLowerCase();
    const cCode = (cls.codigoTurma || '').trim();
    const cName = cleanTurmaNameForMatch(cls.nomeTurma);

    const incInClass = students.filter(s => {
      if (!inclusionStudentsSet.has(s)) return false;
      const sSchool = (s.schoolName || '').trim().toLowerCase();
      const sameSchool = !cSchool || !sSchool || cSchool === sSchool;
      const codeMatch = cCode && s.codigoTurma && s.codigoTurma.trim() === cCode && (sameSchool || cCode.length > 4);
      const nameMatch = cName && cleanTurmaNameForMatch(s.nomeTurma) === cName && sameSchool;
      const altMatch = s.allTurmas?.some(
        t =>
          (cCode && t.codigoTurma && t.codigoTurma.trim() === cCode && (sameSchool || cCode.length > 4)) ||
          (cName && cleanTurmaNameForMatch(t.nomeTurma) === cName && sameSchool)
      );
      return codeMatch || nameMatch || altMatch;
    });

    if (incInClass.length > 0) {
      classesInclusivasList.push(cls);
      incInClass.forEach(st => studentsInClassesInclusivasSet.add(st));
    }
  });

  const countDirectAndComposed = (list: StudentRecord[]) => ({
    direct: list.filter(s => directIntegralStudentsSet.has(s)).length,
    composed: list.filter(s => composedIntegralStudentsSet.has(s)).length
  });

  const crecheIntCounts = countDirectAndComposed(crecheIntegralStudents);
  const preIntCounts = countDirectAndComposed(preIntegralStudents);
  const fundIniIntCounts = countDirectAndComposed(fundIniciaisIntegralStudents);
  const fundFinIntCounts = countDirectAndComposed(fundFinaisIntegralStudents);

  const crecheAllClasses = [...crecheParcialClasses, ...crecheIntegralClasses];
  const crecheAllStudents = [...crecheParcialStudents, ...crecheIntegralStudents];
  const preAllClasses = [...preParcialClasses, ...preIntegralClasses];
  const preAllStudents = [...preParcialStudents, ...preIntegralStudents];

  const fundIniAllClasses = [...fundIniciaisRegularClasses, ...fundIniciaisIntegralClasses];
  const fundIniAllStudents = [...fundIniciaisRegularStudents, ...fundIniciaisIntegralStudents];
  const fundFinAllClasses = [...fundFinaisRegularClasses, ...fundFinaisIntegralClasses];
  const fundFinAllStudents = [...fundFinaisRegularStudents, ...fundFinaisIntegralStudents];

  const ejaAllClasses = [...ejaIniciaisClasses, ...ejaFinaisClasses];
  const ejaAllStudents = [...ejaIniciaisStudents, ...ejaFinaisStudents];

  const fundIniOriginIntegralClasses = findOriginClassesForStudents(fundIniciaisIntegralStudents, fundIniAllClasses);
  const fundFinOriginIntegralClasses = findOriginClassesForStudents(fundFinaisIntegralStudents, fundFinAllClasses);

  // 6. Build Spreadsheet Rows by School (INEP | NOME ESCOLA | PERÍODO | ETAPA | TURMAS | ALUNOS)
  const realSchoolNamesSet = new Set<string>();
  uniqueClasses.forEach(c => { if ((c.schoolName || '').trim()) realSchoolNamesSet.add(c.schoolName!.trim()); });
  students.forEach(s => { if ((s.schoolName || '').trim()) realSchoolNamesSet.add(s.schoolName!.trim()); });
  const fallbackSchoolName = realSchoolNamesSet.size === 1 ? Array.from(realSchoolNamesSet)[0] : 'UNIDADE ESCOLAR';

  const complementarUniqueStudentsSet = new Set(integralComp.complementarUniqueStudents);
  const aeeStudentsSet = new Set(pcdBreakdown.aeeStudents);

  const schoolNamesMap = new Map<string, string>(); // schoolName -> codigoInep
  uniqueClasses.forEach(c => {
    const sName = (c.schoolName || fallbackSchoolName).trim();
    if (!schoolNamesMap.has(sName) || (!schoolNamesMap.get(sName) && c.schoolInep)) {
      schoolNamesMap.set(sName, c.schoolInep || '');
    }
  });
  students.forEach(s => {
    const sName = (s.schoolName || fallbackSchoolName).trim();
    if (!schoolNamesMap.has(sName) || (!schoolNamesMap.get(sName) && s.schoolInep)) {
      schoolNamesMap.set(sName, s.schoolInep || '');
    }
  });

  const schoolSpreadsheetRows: SchoolStageSpreadsheetRow[] = [];
  const sortedSchools = Array.from(schoolNamesMap.entries()).sort((a, b) => {
    if (a[1] && b[1] && a[1] !== b[1]) return a[1].localeCompare(b[1], 'pt-BR');
    return a[0].localeCompare(b[0], 'pt-BR');
  });

  sortedSchools.forEach(([schName, schInep]) => {
    const schStudents = students.filter(s => (s.schoolName || fallbackSchoolName).trim() === schName);

    const pushRowIfActive = (
      periodo: 'PARCIAL' | 'INTEGRAL' | 'CONTRATURNO',
      etapa: SchoolStageSpreadsheetRow['etapa'],
      isCurricular: boolean,
      clsList: ClassRecord[],
      stList: StudentRecord[]
    ) => {
      if (clsList.length === 0 && stList.length === 0) return;
      const dCount = stList.filter(s => directIntegralStudentsSet.has(s)).length;
      const cCount = stList.filter(s => composedIntegralStudentsSet.has(s)).length;
      schoolSpreadsheetRows.push({
        codigoInep: schInep || '-',
        schoolName: schName,
        periodo,
        etapa,
        isCurricular,
        classesCount: clsList.length,
        studentsCount: stList.length,
        directStudentsCount: dCount,
        composedStudentsCount: cCount,
        classes: clsList,
        students: sortStudentsBySchoolTurmaName(stList)
      });
    };

    const inSch = <T extends { schoolName?: string }>(arr: T[]) =>
      arr.filter(x => (x.schoolName || fallbackSchoolName).trim() === schName);

    // Curricular stages separated to the maximum
    pushRowIfActive('PARCIAL', 'CRECHE', true, inSch(crecheParcialClasses), inSch(crecheParcialStudents));
    pushRowIfActive('INTEGRAL', 'CRECHE', true, inSch(crecheIntegralClasses), inSch(crecheIntegralStudents));

    pushRowIfActive('PARCIAL', 'PRÉ-ESCOLA', true, inSch(preParcialClasses), inSch(preParcialStudents));
    pushRowIfActive('INTEGRAL', 'PRÉ-ESCOLA', true, inSch(preIntegralClasses), inSch(preIntegralStudents));

    pushRowIfActive('PARCIAL', 'FUNDAMENTAL - ANOS INICIAIS', true, inSch(fundIniciaisRegularClasses), inSch(fundIniciaisRegularStudents));
    pushRowIfActive(
      'INTEGRAL',
      'FUNDAMENTAL - ANOS INICIAIS',
      true,
      inSch(fundIniciaisIntegralClasses),
      inSch(fundIniciaisIntegralStudents)
    );

    pushRowIfActive('PARCIAL', 'FUNDAMENTAL - ANOS FINAIS', true, inSch(fundFinaisRegularClasses), inSch(fundFinaisRegularStudents));
    pushRowIfActive(
      'INTEGRAL',
      'FUNDAMENTAL - ANOS FINAIS',
      true,
      inSch(fundFinaisIntegralClasses),
      inSch(fundFinaisIntegralStudents)
    );

    pushRowIfActive('PARCIAL', 'EJA - ANOS INICIAIS (1º SEG.)', true, inSch(ejaIniciaisClasses), inSch(ejaIniciaisStudents));
    pushRowIfActive('PARCIAL', 'EJA - ANOS FINAIS (2º SEG.)', true, inSch(ejaFinaisClasses), inSch(ejaFinaisStudents));

    // Contraturno / Especial
    pushRowIfActive(
      'CONTRATURNO',
      'ATIVIDADE COMPLEMENTAR',
      false,
      inSch(compClasses),
      schStudents.filter(s => complementarUniqueStudentsSet.has(s))
    );
    pushRowIfActive(
      'CONTRATURNO',
      'AEE (EDUC. ESPECIAL)',
      false,
      inSch(aeeClasses),
      schStudents.filter(s => aeeStudentsSet.has(s))
    );
  });

  const exclusiveAeeStudents = sortStudentsBySchoolTurmaName(integralComp.exclusiveAeeStudents);
  const exclusiveAeeCount = exclusiveAeeStudents.length;
  // Note: `students` already contains curricularStudents + exclusiveAeeStudents. Never double-count Exclusive AEE!
  const totalGeralCensoCount = students.length;

  return {
    crecheParcial: {
      label: 'Creche — Parcial',
      sublabel: 'Jornada regular (< 35h semanais)',
      periodoBadge: 'PARCIAL',
      classes: crecheParcialClasses,
      students: sortStudentsBySchoolTurmaName(crecheParcialStudents)
    },
    crecheIntegral: {
      label: 'Creche — Tempo Integral',
      sublabel: 'Jornada ampliada (35h+ semanais)',
      periodoBadge: 'INTEGRAL',
      classes: crecheIntegralClasses,
      students: sortStudentsBySchoolTurmaName(crecheIntegralStudents),
      directIntegralStudentsCount: crecheIntCounts.direct,
      composedIntegralStudentsCount: crecheIntCounts.composed
    },
    crecheTotal: {
      label: 'Subtotal Creche (0 a 3 anos)',
      periodoBadge: 'GERAL',
      classes: crecheAllClasses,
      students: sortStudentsBySchoolTurmaName(crecheAllStudents)
    },
    preEscolaParcial: {
      label: 'Pré-escola — Parcial',
      sublabel: 'Jornada regular (< 35h semanais)',
      periodoBadge: 'PARCIAL',
      classes: preParcialClasses,
      students: sortStudentsBySchoolTurmaName(preParcialStudents)
    },
    preEscolaIntegral: {
      label: 'Pré-escola — Tempo Integral',
      sublabel: 'Jornada ampliada (35h+ semanais)',
      periodoBadge: 'INTEGRAL',
      classes: preIntegralClasses,
      students: sortStudentsBySchoolTurmaName(preIntegralStudents),
      directIntegralStudentsCount: preIntCounts.direct,
      composedIntegralStudentsCount: preIntCounts.composed
    },
    preEscolaTotal: {
      label: 'Subtotal Pré-escola (4 e 5 anos)',
      periodoBadge: 'GERAL',
      classes: preAllClasses,
      students: sortStudentsBySchoolTurmaName(preAllStudents)
    },
    educacaoInfantilTotal: {
      label: 'Total Educação Infantil',
      periodoBadge: 'GERAL',
      classes: [...crecheAllClasses, ...preAllClasses],
      students: sortStudentsBySchoolTurmaName([...crecheAllStudents, ...preAllStudents])
    },

    anosIniciaisRegular: {
      label: 'Anos Iniciais (1º ao 5º) — Regular Parcial',
      sublabel: 'Turno parcial (< 35h semanais)',
      periodoBadge: 'PARCIAL',
      classes: fundIniciaisRegularClasses,
      students: sortStudentsBySchoolTurmaName(fundIniciaisRegularStudents)
    },
    anosIniciaisIntegral: {
      label: 'Anos Iniciais (1º ao 5º) — Tempo Integral',
      sublabel: `Turma 35h+: ${fundIniIntCounts.direct} • Regular + Complementar: ${fundIniIntCounts.composed}`,
      periodoBadge: 'INTEGRAL',
      classes: fundIniciaisIntegralClasses,
      originClassesWithIntegralStudents: fundIniOriginIntegralClasses,
      students: sortStudentsBySchoolTurmaName(fundIniciaisIntegralStudents),
      directIntegralStudentsCount: fundIniIntCounts.direct,
      composedIntegralStudentsCount: fundIniIntCounts.composed
    },
    anosIniciaisTotal: {
      label: 'Subtotal Anos Iniciais (1º ao 5º ano)',
      periodoBadge: 'GERAL',
      classes: fundIniAllClasses,
      students: sortStudentsBySchoolTurmaName(fundIniAllStudents)
    },
    anosFinaisRegular: {
      label: 'Anos Finais (6º ao 9º) — Regular Parcial',
      sublabel: 'Turno parcial (< 35h semanais)',
      periodoBadge: 'PARCIAL',
      classes: fundFinaisRegularClasses,
      students: sortStudentsBySchoolTurmaName(fundFinaisRegularStudents)
    },
    anosFinaisIntegral: {
      label: 'Anos Finais (6º ao 9º) — Tempo Integral',
      sublabel: `Turma 35h+: ${fundFinIntCounts.direct} • Regular + Complementar: ${fundFinIntCounts.composed}`,
      periodoBadge: 'INTEGRAL',
      classes: fundFinaisIntegralClasses,
      originClassesWithIntegralStudents: fundFinOriginIntegralClasses,
      students: sortStudentsBySchoolTurmaName(fundFinaisIntegralStudents),
      directIntegralStudentsCount: fundFinIntCounts.direct,
      composedIntegralStudentsCount: fundFinIntCounts.composed
    },
    anosFinaisTotal: {
      label: 'Subtotal Anos Finais (6º ao 9º ano)',
      periodoBadge: 'GERAL',
      classes: fundFinAllClasses,
      students: sortStudentsBySchoolTurmaName(fundFinAllStudents)
    },
    ensinoFundamentalTotal: {
      label: 'Total Ensino Fundamental',
      periodoBadge: 'GERAL',
      classes: [...fundIniAllClasses, ...fundFinAllClasses],
      students: sortStudentsBySchoolTurmaName([...fundIniAllStudents, ...fundFinAllStudents])
    },

    ejaAnosIniciais: {
      label: 'EJA — Anos Iniciais (1º ao 5º ano / 1º Seg.)',
      sublabel: 'Regência polivalente',
      periodoBadge: 'PARCIAL',
      classes: ejaIniciaisClasses,
      students: sortStudentsBySchoolTurmaName(ejaIniciaisStudents)
    },
    ejaAnosFinais: {
      label: 'EJA — Anos Finais (6º ao 9º/10º ano / 2º Seg.)',
      sublabel: 'Professores por componente curricular / Períodos',
      periodoBadge: 'PARCIAL',
      classes: ejaFinaisClasses,
      students: sortStudentsBySchoolTurmaName(ejaFinaisStudents)
    },
    ejaTotal: {
      label: 'Total EJA (Jovens e Adultos)',
      periodoBadge: 'GERAL',
      classes: ejaAllClasses,
      students: sortStudentsBySchoolTurmaName(ejaAllStudents)
    },

    atividadeComplementarTotal: {
      label: 'Atividade Complementar (Contraturno)',
      sublabel: `${integralComp.complementarTotalEnrollments} matrículas em oficinas`,
      periodoBadge: 'CONTRATURNO',
      classes: integralComp.complementarClassesRaw,
      students: sortStudentsBySchoolTurmaName(integralComp.complementarUniqueStudents),
      extraEnrollmentsCount: integralComp.complementarTotalEnrollments
    },
    atividadeComplementarIntegral35h: {
      label: 'Ativ. Complementar que Soma 35h+ (Integral)',
      sublabel: 'Alunos que atingem Tempo Integral via Regular + Complementar',
      periodoBadge: 'INTEGRAL',
      classes: integralComp.complementarClassesRaw,
      students: sortStudentsBySchoolTurmaName(integralComp.complementarReachingIntegral)
    },
    atividadeComplementarParcialUnder35h: {
      label: 'Ativ. Complementar com < 35h Semanais',
      sublabel: 'Fazem oficina complementar mas somam menos de 35h',
      periodoBadge: 'PARCIAL',
      classes: integralComp.complementarClassesRaw,
      students: sortStudentsBySchoolTurmaName(integralComp.complementarRemainingPartial)
    },

    aeeAtendimento: {
      label: 'Atendimento Educacional Especializado (AEE)',
      sublabel: 'Salas de Recursos Multifuncionais',
      periodoBadge: 'INCLUSÃO',
      classes: aeeClasses,
      students: sortStudentsBySchoolTurmaName(pcdBreakdown.aeeStudents)
    },
    classesInclusivas: {
      label: 'Classes Inclusivas (Turmas Regulares c/ Inclusão)',
      sublabel: 'Turmas de escolarização com alunos PCD/Transtorno',
      periodoBadge: 'INCLUSÃO',
      classes: classesInclusivasList,
      students: sortStudentsBySchoolTurmaName(Array.from(studentsInClassesInclusivasSet))
    },
    alunosEducacaoEspecialMEC: {
      label: 'Alunos Educação Especial (Deficiência / TEA / Altas Hab.)',
      sublabel: 'Público-alvo oficial da Educação Especial no Censo',
      periodoBadge: 'INCLUSÃO',
      classes: classesInclusivasList,
      students: sortStudentsBySchoolTurmaName(pcdBreakdown.educacaoEspecialStudents)
    },
    alunosSoPcdSemTranstorno: {
      label: 'Alunos Exclusivamente PCD / TEA (Sem TDAH/Transtorno)',
      sublabel: 'Alunos com deficiência/TEA sem transtorno associado',
      periodoBadge: 'INCLUSÃO',
      classes: classesInclusivasList,
      students: sortStudentsBySchoolTurmaName(soPcdSemTranstornoList)
    },
    alunosTranstornos: {
      label: 'Alunos com Transtornos de Aprendizagem / TDAH',
      sublabel: 'TDAH, Dislexia, TOD, Discalculia, TPAC',
      periodoBadge: 'INCLUSÃO',
      classes: classesInclusivasList,
      students: sortStudentsBySchoolTurmaName(pcdBreakdown.transtornosStudents)
    },
    alunosInclusaoGeralTotal: {
      label: 'Total Geral de Inclusão (Deficiência ou Transtorno)',
      sublabel: 'Todos os alunos únicos com qualquer deficiência, TEA ou transtorno',
      periodoBadge: 'INCLUSÃO',
      classes: classesInclusivasList,
      students: sortStudentsBySchoolTurmaName(pcdBreakdown.uniqueInclusionStudents)
    },

    schoolSpreadsheetRows,

    totalRegularClasses: regularClasses,
    totalAllActiveClasses: uniqueClasses,
    totalCurricularStudents: sortStudentsBySchoolTurmaName(curricularStudentsList),
    totalUniqueStudents: sortStudentsBySchoolTurmaName(students),
    exclusiveAeeStudents,
    exclusiveAeeCount,
    totalGeralCensoCount
  };
}

export function formatOfficialSummaryText(
  summary: StageModalitySummary,
  schoolName: string,
  year: string
): string {
  const fmt = (item: ModalityLineItem, showClasses = true) => {
    if (!showClasses) {
      return `${item.students.length} ${item.students.length === 1 ? 'aluno' : 'alunos'}`;
    }
    return `${item.classes.length} ${item.classes.length === 1 ? 'turma' : 'turmas'} • ${item.students.length} ${item.students.length === 1 ? 'aluno' : 'alunos'}`;
  };

  const totalGeralLabel =
    summary.exclusiveAeeCount > 0
      ? `${summary.totalGeralCensoCount} alunos (${summary.totalCurricularStudents.length} + ${summary.exclusiveAeeCount} AEE)`
      : `${summary.totalUniqueStudents.length} alunos`;

  return `QUADRO RESUMO OFICIAL POR ETAPA E MODALIDADE
${schoolName} — Censo Escolar ${year}
===================================================

1. EDUCAÇÃO INFANTIL (${fmt(summary.educacaoInfantilTotal)})
• Creche (${fmt(summary.crecheTotal)}):
  - Parcial: ${fmt(summary.crecheParcial)}
  - Tempo Integral (35h+): ${fmt(summary.crecheIntegral)}
• Pré-escola (${fmt(summary.preEscolaTotal)}):
  - Parcial: ${fmt(summary.preEscolaParcial)}
  - Tempo Integral (35h+): ${fmt(summary.preEscolaIntegral)}

2. ENSINO FUNDAMENTAL (${fmt(summary.ensinoFundamentalTotal)})
• Anos Iniciais — 1º ao 5º ano (${fmt(summary.anosIniciaisTotal)}):
  - Regular Parcial: ${fmt(summary.anosIniciaisRegular)}
  - Tempo Integral (35h+): ${fmt(summary.anosIniciaisIntegral)} [Turma 35h+: ${summary.anosIniciaisIntegral.directIntegralStudentsCount || 0} | Regular + Complementar: ${summary.anosIniciaisIntegral.composedIntegralStudentsCount || 0}]
• Anos Finais — 6º ao 9º ano (${fmt(summary.anosFinaisTotal)}):
  - Regular Parcial: ${fmt(summary.anosFinaisRegular)}
  - Tempo Integral (35h+): ${fmt(summary.anosFinaisIntegral)} [Turma 35h+: ${summary.anosFinaisIntegral.directIntegralStudentsCount || 0} | Regular + Complementar: ${summary.anosFinaisIntegral.composedIntegralStudentsCount || 0}]

3. EJA — EDUCAÇÃO DE JOVENS E ADULTOS (${fmt(summary.ejaTotal)})
• EJA Anos Iniciais (1º ao 5º ano): ${fmt(summary.ejaAnosIniciais)}
• EJA Anos Finais (6º ao 9º/10º ano): ${fmt(summary.ejaAnosFinais)}

4. ATIVIDADE COMPLEMENTAR — CONTRATURNO
• Total Atividade Complementar: ${summary.atividadeComplementarTotal.classes.length} turmas • ${summary.atividadeComplementarTotal.students.length} alunos únicos (${summary.atividadeComplementarTotal.extraEnrollmentsCount || 0} matrículas em oficinas)
  - Atingem Tempo Integral (35h+): ${fmt(summary.atividadeComplementarIntegral35h, false)}
  - Permanecem em Jornada < 35h: ${fmt(summary.atividadeComplementarParcialUnder35h, false)}

5. EDUCAÇÃO ESPECIAL & INCLUSÃO
• AEE (Salas de Recursos): ${fmt(summary.aeeAtendimento)}
• Classes Inclusivas (Turmas Regulares c/ Inclusão): ${fmt(summary.classesInclusivas)}
• Alunos Educ. Especial (Deficiência/TEA/AH): ${fmt(summary.alunosEducacaoEspecialMEC, false)} (${fmt(summary.alunosSoPcdSemTranstorno, false)} Só PCD)
• Alunos com Transtornos (TDAH/Dislexia/TOD): ${fmt(summary.alunosTranstornos, false)}
• Total Geral (Deficiência ou Transtorno): ${fmt(summary.alunosInclusaoGeralTotal, false)}

---------------------------------------------------
RESUMO GERAL DA UNIDADE / REDE:
• Turmas Ativas Totais: ${summary.totalAllActiveClasses.length} turmas
• Alunos em Escolarização (Curricular): ${summary.totalCurricularStudents.length} alunos
• Total de Alunos Únicos: ${totalGeralLabel}`;
}

// ============================================================================
// RELATÓRIO NUMÉRICO POR SÉRIE / ANO (VERTICAL E HORIZONTAL, INCLUINDO MULTI)
// ============================================================================

export interface SeriesSchoolBreakdown {
  schoolName: string;
  codigoInep: string;
  parcialCount: number;
  integralCount: number;
  fromMultiCount: number;
  pcdCount: number;
  totalCount: number;
  students: StudentRecord[];
}

export interface SeriesNumericRow {
  seriesKey: string;
  seriesLabel: string;
  shortLabel: string;
  stageGroupLabel: string;
  groupOrder: number;
  isSubtotal?: boolean;
  isExclusiveAee?: boolean;
  isMultiWithoutGrade?: boolean;
  parcialCount: number;
  integralCount: number;
  fromMultiCount: number;
  pcdCount: number;
  totalCount: number;
  students: StudentRecord[];
  schoolBreakdowns: SeriesSchoolBreakdown[];
}

export interface SchoolSeriesMatrixRow {
  schoolName: string;
  codigoInep: string;
  creche: number;
  preEscola: number;
  ano1: number;
  ano2: number;
  ano3: number;
  ano4: number;
  ano5: number;
  ano6: number;
  ano7: number;
  ano8: number;
  ano9: number;
  eja1: number;
  eja2: number;
  multiSemSerie: number;
  outras: number;
  exclusiveAee: number;
  totalCurricular: number;
  totalGeral: number;
  students: StudentRecord[];
}

export interface SeriesNumericSummary {
  verticalRows: SeriesNumericRow[];
  verticalWithSubtotals: SeriesNumericRow[];
  horizontalTotals: SchoolSeriesMatrixRow;
  schoolMatrixRows: SchoolSeriesMatrixRow[];
  multiWithoutGradeCount: number;
  multiWithoutGradeStudents: StudentRecord[];
  totalFromMultiWithGradeCount: number;
  totalCurricularCount: number;
  exclusiveAeeCount: number;
  totalGeralCount: number;
}

function createEmptyMatrixRow(schoolName: string, codigoInep = ''): SchoolSeriesMatrixRow {
  return {
    schoolName,
    codigoInep,
    creche: 0,
    preEscola: 0,
    ano1: 0,
    ano2: 0,
    ano3: 0,
    ano4: 0,
    ano5: 0,
    ano6: 0,
    ano7: 0,
    ano8: 0,
    ano9: 0,
    eja1: 0,
    eja2: 0,
    multiSemSerie: 0,
    outras: 0,
    exclusiveAee: 0,
    totalCurricular: 0,
    totalGeral: 0,
    students: []
  };
}

function addSeriesKeyToMatrixRow(row: SchoolSeriesMatrixRow, seriesKey: string) {
  switch (seriesKey) {
    case 'creche':
      row.creche += 1;
      break;
    case 'pre_1':
    case 'pre_2':
    case 'pre_geral':
      row.preEscola += 1;
      break;
    case 'ano_1':
      row.ano1 += 1;
      break;
    case 'ano_2':
      row.ano2 += 1;
      break;
    case 'ano_3':
      row.ano3 += 1;
      break;
    case 'ano_4':
      row.ano4 += 1;
      break;
    case 'ano_5':
      row.ano5 += 1;
      break;
    case 'ano_6':
      row.ano6 += 1;
      break;
    case 'ano_7':
      row.ano7 += 1;
      break;
    case 'ano_8':
      row.ano8 += 1;
      break;
    case 'ano_9':
      row.ano9 += 1;
      break;
    case 'eja_1':
      row.eja1 += 1;
      break;
    case 'eja_2':
      row.eja2 += 1;
      break;
    case 'fund_multi_sem_serie':
    case 'fund_finais_multi_sem_serie':
      row.multiSemSerie += 1;
      break;
    default:
      row.outras += 1;
      break;
  }
  row.totalCurricular += 1;
  row.totalGeral += 1;
}

export function buildSeriesNumericSummary(
  students: StudentRecord[],
  classes: ClassRecord[],
  teachers: TeacherRecord[] = []
): SeriesNumericSummary {
  const integralComp = analyzeIntegralAndComplementar(students, classes, teachers);
  const integralSet = new Set(integralComp.totalIntegralStudents);
  const pcdBreakdown = getPcdBreakdown(students);
  const inclusionSet = new Set(pcdBreakdown.uniqueInclusionStudents);

  const curricularStudents = [
    ...integralComp.curricularRegularStudents,
    ...integralComp.exclusiveComplementarStudents
  ];
  const exclusiveAeeStudents = sortStudentsBySchoolTurmaName(integralComp.exclusiveAeeStudents);

  const bucketMap = new Map<string, SeriesNumericRow>();
  const bucketSchoolMap = new Map<string, Map<string, SeriesSchoolBreakdown>>();
  const schoolMatrixMap = new Map<string, SchoolSeriesMatrixRow>();
  const schoolInepLookup = new Map<string, string>();

  const realSeriesSchools = new Set<string>();
  classes.forEach(c => { if ((c.schoolName || '').trim()) realSeriesSchools.add(c.schoolName!.trim()); });
  students.forEach(s => { if ((s.schoolName || '').trim()) realSeriesSchools.add(s.schoolName!.trim()); });
  const fallbackSeriesSchool = realSeriesSchools.size === 1 ? Array.from(realSeriesSchools)[0] : 'UNIDADE ESCOLAR';

  classes.forEach(c => {
    const sName = (c.schoolName || fallbackSeriesSchool).trim();
    if (c.schoolInep && !schoolInepLookup.has(sName)) {
      schoolInepLookup.set(sName, c.schoolInep);
    }
  });
  students.forEach(s => {
    const sName = (s.schoolName || fallbackSeriesSchool).trim();
    if (s.schoolInep && !schoolInepLookup.has(sName)) {
      schoolInepLookup.set(sName, s.schoolInep);
    }
  });

  const getOrCreateSchoolRow = (sNameRaw?: string, sInepRaw?: string) => {
    const sName = (sNameRaw || fallbackSeriesSchool).trim();
    if (!schoolMatrixMap.has(sName)) {
      schoolMatrixMap.set(sName, createEmptyMatrixRow(sName, sInepRaw || schoolInepLookup.get(sName) || ''));
    }
    return schoolMatrixMap.get(sName)!;
  };

  const addToSchoolBreakdown = (
    bucketKey: string,
    st: StudentRecord,
    isInt: boolean,
    isFromMulti: boolean,
    isPcd: boolean
  ) => {
    const schName = (st.schoolName || fallbackSeriesSchool).trim();
    const schInep = st.schoolInep || schoolInepLookup.get(schName) || '';
    if (!bucketSchoolMap.has(bucketKey)) {
      bucketSchoolMap.set(bucketKey, new Map());
    }
    const perSchool = bucketSchoolMap.get(bucketKey)!;
    if (!perSchool.has(schName)) {
      perSchool.set(schName, {
        schoolName: schName,
        codigoInep: schInep,
        parcialCount: 0,
        integralCount: 0,
        fromMultiCount: 0,
        pcdCount: 0,
        totalCount: 0,
        students: []
      });
    }
    const entry = perSchool.get(schName)!;
    if (isInt) entry.integralCount += 1;
    else entry.parcialCount += 1;
    if (isFromMulti) entry.fromMultiCount += 1;
    if (isPcd) entry.pcdCount += 1;
    entry.totalCount += 1;
    entry.students.push(st);
  };

  const getSchoolBreakdownsForKey = (bucketKey: string): SeriesSchoolBreakdown[] => {
    const map = bucketSchoolMap.get(bucketKey);
    if (!map) return [];
    return Array.from(map.values())
      .map(b => ({ ...b, students: sortStudentsBySchoolTurmaName(b.students) }))
      .sort((a, b) => a.schoolName.localeCompare(b.schoolName, 'pt-BR'));
  };

  const mergeSchoolBreakdowns = (rows: SeriesNumericRow[]): SeriesSchoolBreakdown[] => {
    const merged = new Map<string, SeriesSchoolBreakdown>();
    rows.forEach(r => {
      r.schoolBreakdowns.forEach(sb => {
        if (!merged.has(sb.schoolName)) {
          merged.set(sb.schoolName, {
            schoolName: sb.schoolName,
            codigoInep: sb.codigoInep,
            parcialCount: 0,
            integralCount: 0,
            fromMultiCount: 0,
            pcdCount: 0,
            totalCount: 0,
            students: []
          });
        }
        const m = merged.get(sb.schoolName)!;
        m.parcialCount += sb.parcialCount;
        m.integralCount += sb.integralCount;
        m.fromMultiCount += sb.fromMultiCount;
        m.pcdCount += sb.pcdCount;
        m.totalCount += sb.totalCount;
        m.students.push(...sb.students);
      });
    });
    return Array.from(merged.values())
      .map(b => ({ ...b, students: sortStudentsBySchoolTurmaName(b.students) }))
      .sort((a, b) => a.schoolName.localeCompare(b.schoolName, 'pt-BR'));
  };

  const horizontalTotals = createEmptyMatrixRow('TOTAL GERAL CONSOLIDADO', '');
  const multiWithoutGradeStudents: StudentRecord[] = [];
  let totalFromMultiWithGradeCount = 0;

  // Group ONLY curricular students by canonical seriesKey (Exclusive AEE are kept separate below)
  curricularStudents.forEach(st => {
    const info = classifyStudentExactYearSeries(st, classes);
    const key = info.seriesKey;
    const isInt = integralSet.has(st);
    const isPcd = inclusionSet.has(st);

    if (info.isMultiWithoutGrade) {
      multiWithoutGradeStudents.push(st);
    } else if (info.isFromMulti) {
      totalFromMultiWithGradeCount += 1;
    }

    // For clean numeric aggregation, normalize EJA 2º Segmento periods into one canonical row
    const normalizedLabel =
      key === 'eja_2'
        ? 'EJA 2º Segmento — Anos Finais (6º ao 9º/10º)'
        : info.seriesLabel;
    const normalizedOrder = key === 'eja_2' ? 310 : info.groupOrder;

    if (!bucketMap.has(key)) {
      bucketMap.set(key, {
        seriesKey: key,
        seriesLabel: normalizedLabel,
        shortLabel: info.shortLabel,
        stageGroupLabel: info.stageGroupLabel,
        groupOrder: normalizedOrder,
        isMultiWithoutGrade: info.isMultiWithoutGrade,
        parcialCount: 0,
        integralCount: 0,
        fromMultiCount: 0,
        pcdCount: 0,
        totalCount: 0,
        students: [],
        schoolBreakdowns: []
      });
    }

    const bucket = bucketMap.get(key)!;
    if (isInt) bucket.integralCount += 1;
    else bucket.parcialCount += 1;
    if (info.isFromMulti) bucket.fromMultiCount += 1;
    if (isPcd) bucket.pcdCount += 1;
    bucket.totalCount += 1;
    bucket.students.push(st);

    addToSchoolBreakdown(key, st, isInt, info.isFromMulti, isPcd);

    const schRow = getOrCreateSchoolRow(st.schoolName, st.schoolInep);
    addSeriesKeyToMatrixRow(schRow, key);
    schRow.students.push(st);

    addSeriesKeyToMatrixRow(horizontalTotals, key);
    horizontalTotals.students.push(st);
  });

  // Sort bucket rows in strict pedagogical order
  const verticalRows: SeriesNumericRow[] = Array.from(bucketMap.values())
    .map(r => ({
      ...r,
      students: sortStudentsBySchoolTurmaName(r.students),
      schoolBreakdowns: getSchoolBreakdownsForKey(r.seriesKey)
    }))
    .sort((a, b) => {
      if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
      return a.seriesLabel.localeCompare(b.seriesLabel, 'pt-BR', { numeric: true });
    });

  // Process Exclusive AEE students ONLY into the dedicated Excl. AEE row & matrix column
  exclusiveAeeStudents.forEach(st => {
    const isPcd = inclusionSet.has(st) || !!st.hasEE || !!st.hasAEE;
    addToSchoolBreakdown('exclusivos_aee', st, false, false, isPcd);

    const schRow = getOrCreateSchoolRow(st.schoolName, st.schoolInep);
    schRow.exclusiveAee += 1;
    schRow.totalGeral += 1;
    schRow.students.push(st);

    horizontalTotals.exclusiveAee += 1;
    horizontalTotals.totalGeral += 1;
    horizontalTotals.students.push(st);
  });

  // Helper to build a subtotal row from a slice of verticalRows
  const makeSubtotalRow = (
    seriesKey: string,
    seriesLabel: string,
    shortLabel: string,
    stageGroupLabel: string,
    groupOrder: number,
    rows: SeriesNumericRow[],
    isExclusiveAee = false
  ): SeriesNumericRow => {
    const allSt = sortStudentsBySchoolTurmaName(rows.flatMap(r => r.students));
    return {
      seriesKey,
      seriesLabel,
      shortLabel,
      stageGroupLabel,
      groupOrder,
      isSubtotal: true,
      isExclusiveAee,
      parcialCount: rows.reduce((a, r) => a + r.parcialCount, 0),
      integralCount: rows.reduce((a, r) => a + r.integralCount, 0),
      fromMultiCount: rows.reduce((a, r) => a + r.fromMultiCount, 0),
      pcdCount: rows.reduce((a, r) => a + r.pcdCount, 0),
      totalCount: rows.reduce((a, r) => a + r.totalCount, 0),
      students: allSt,
      schoolBreakdowns: mergeSchoolBreakdowns(rows)
    };
  };

  const infantilRows = verticalRows.filter(r => r.groupOrder >= 10 && r.groupOrder < 100);
  const iniciaisRows = verticalRows.filter(
    r => (r.groupOrder >= 101 && r.groupOrder <= 105) || r.seriesKey === 'fund_iniciais_sem_serie' || r.seriesKey === 'fund_multi_sem_serie'
  );
  const finaisRows = verticalRows.filter(
    r => (r.groupOrder >= 106 && r.groupOrder <= 109) || r.seriesKey === 'fund_finais_sem_serie' || r.seriesKey === 'fund_finais_multi_sem_serie'
  );
  const ejaRows = verticalRows.filter(r => r.groupOrder >= 300 && r.groupOrder < 400);
  const outrasRows = verticalRows.filter(r => r.groupOrder >= 400);

  const verticalWithSubtotals: SeriesNumericRow[] = [];
  if (infantilRows.length > 0) {
    verticalWithSubtotals.push(...infantilRows);
    verticalWithSubtotals.push(
      makeSubtotalRow('sub_infantil', 'Subtotal Educação Infantil (Creche + Pré)', 'Ed. Inf.', 'Educação Infantil', 99, infantilRows)
    );
  }
  if (iniciaisRows.length > 0) {
    verticalWithSubtotals.push(...iniciaisRows);
    verticalWithSubtotals.push(
      makeSubtotalRow('sub_iniciais', 'Subtotal Fundamental — Anos Iniciais (1º ao 5º)', 'Anos Ini.', 'Ensino Fundamental — Anos Iniciais', 160, iniciaisRows)
    );
  }
  if (finaisRows.length > 0) {
    verticalWithSubtotals.push(...finaisRows);
    verticalWithSubtotals.push(
      makeSubtotalRow('sub_finais', 'Subtotal Fundamental — Anos Finais (6º ao 9º)', 'Anos Fin.', 'Ensino Fundamental — Anos Finais', 200, finaisRows)
    );
  }
  if (ejaRows.length > 0) {
    verticalWithSubtotals.push(...ejaRows);
    verticalWithSubtotals.push(
      makeSubtotalRow('sub_eja', 'Subtotal EJA (Jovens e Adultos)', 'EJA', 'EJA', 399, ejaRows)
    );
  }
  if (outrasRows.length > 0) {
    verticalWithSubtotals.push(...outrasRows);
  }

  const totalEscolarizacaoRow = makeSubtotalRow(
    'total_curricular',
    'TOTAL ESCOLARIZAÇÃO CURRICULAR',
    'Escolariz.',
    'Total Geral',
    900,
    verticalRows
  );
  verticalWithSubtotals.push(totalEscolarizacaoRow);

  let exclusiveAeeRow: SeriesNumericRow | null = null;
  if (exclusiveAeeStudents.length > 0) {
    const exclusivePcdCount = exclusiveAeeStudents.filter(
      s => inclusionSet.has(s) || s.hasEE || (s.deficiencias && s.deficiencias.length > 0) || (s.transtornos && s.transtornos.length > 0) || s.hasAEE
    ).length;
    exclusiveAeeRow = {
      seriesKey: 'exclusivos_aee',
      seriesLabel: 'Exclusivos AEE (Sem matrícula regular)',
      shortLabel: 'Excl. AEE',
      stageGroupLabel: 'Educação Especial',
      groupOrder: 950,
      isExclusiveAee: true,
      parcialCount: exclusiveAeeStudents.length,
      integralCount: 0,
      fromMultiCount: 0,
      pcdCount: exclusivePcdCount,
      totalCount: exclusiveAeeStudents.length,
      students: exclusiveAeeStudents,
      schoolBreakdowns: getSchoolBreakdownsForKey('exclusivos_aee')
    };
    verticalWithSubtotals.push(exclusiveAeeRow);
  }

  const allTotalRows = exclusiveAeeRow ? [...verticalRows, exclusiveAeeRow] : verticalRows;
  const totalGeralRow: SeriesNumericRow = {
    seriesKey: 'total_geral',
    seriesLabel: 'TOTAL GERAL DA REDE / UNIDADE',
    shortLabel: 'Total Geral',
    stageGroupLabel: 'Total Geral',
    groupOrder: 999,
    isSubtotal: true,
    parcialCount: totalEscolarizacaoRow.parcialCount + exclusiveAeeStudents.length,
    integralCount: totalEscolarizacaoRow.integralCount,
    fromMultiCount: totalEscolarizacaoRow.fromMultiCount,
    pcdCount:
      totalEscolarizacaoRow.pcdCount +
      (exclusiveAeeRow ? exclusiveAeeRow.pcdCount : 0),
    totalCount: curricularStudents.length + exclusiveAeeStudents.length,
    students: sortStudentsBySchoolTurmaName([...curricularStudents, ...exclusiveAeeStudents]),
    schoolBreakdowns: mergeSchoolBreakdowns(allTotalRows)
  };
  verticalWithSubtotals.push(totalGeralRow);

  const schoolMatrixRows = Array.from(schoolMatrixMap.values())
    .map(r => ({ ...r, students: sortStudentsBySchoolTurmaName(r.students) }))
    .sort((a, b) => a.schoolName.localeCompare(b.schoolName, 'pt-BR'));

  horizontalTotals.students = sortStudentsBySchoolTurmaName(horizontalTotals.students);

  return {
    verticalRows,
    verticalWithSubtotals,
    horizontalTotals,
    schoolMatrixRows,
    multiWithoutGradeCount: multiWithoutGradeStudents.length,
    multiWithoutGradeStudents: sortStudentsBySchoolTurmaName(multiWithoutGradeStudents),
    totalFromMultiWithGradeCount,
    totalCurricularCount: curricularStudents.length,
    exclusiveAeeCount: exclusiveAeeStudents.length,
    totalGeralCount: curricularStudents.length + exclusiveAeeStudents.length
  };
}
