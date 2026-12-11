import { TeacherRecord } from '../types';

export type TeacherSituacaoCategory = 'concursado' | 'temporario' | 'nao_informado';

const OVERRIDE_STORAGE_KEY = 'saeb_teacher_situacao_overrides_v1';

export function getStoredTeacherOverrides(): Record<string, TeacherSituacaoCategory> {
  try {
    const raw = localStorage.getItem(OVERRIDE_STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw);
    }
  } catch (e) {
    console.error('Failed to parse teacher overrides:', e);
  }
  return {};
}

export function saveTeacherOverride(teacherIdOrName: string, category: TeacherSituacaoCategory): Record<string, TeacherSituacaoCategory> {
  try {
    const overrides = getStoredTeacherOverrides();
    const key = teacherIdOrName.trim().toUpperCase();
    overrides[key] = category;
    localStorage.setItem(OVERRIDE_STORAGE_KEY, JSON.stringify(overrides));
    return overrides;
  } catch (e) {
    console.error('Failed to save teacher override:', e);
    return getStoredTeacherOverrides();
  }
}

/**
 * Categorizes a teacher's hiring/contract situation into 3 blocks:
 * 1. 'concursado' -> Concursado / Efetivo / Estável
 * 2. 'temporario' -> Contrato Temporário
 * 3. 'nao_informado' -> Situação Funcional Não Informada / A Definir
 */
export function getTeacherSituacaoCategory(
  teacher: TeacherRecord,
  overrides?: Record<string, TeacherSituacaoCategory>
): TeacherSituacaoCategory {
  const currentOverrides = overrides || getStoredTeacherOverrides();

  const idKey = (teacher.identificacaoUnica || teacher.id || '').trim().toUpperCase();
  const nameKey = (teacher.nome || '').trim().toUpperCase();

  if (idKey && currentOverrides[idKey]) return currentOverrides[idKey];
  if (nameKey && currentOverrides[nameKey]) return currentOverrides[nameKey];

  const sit = (teacher.situacaoFuncional || '').trim();
  const sitLower = sit.toLowerCase();
  if (
    !sit ||
    sit === '-' ||
    sit === '--' ||
    sitLower === 'não informado' ||
    sitLower === 'nao informado' ||
    sitLower === 'não informada' ||
    sitLower === 'nao informada' ||
    sitLower === 'nd' ||
    sitLower === 'n/d' ||
    sitLower === 'n/i' ||
    sitLower === 'n/a' ||
    sitLower.includes('não declarad') ||
    sitLower.includes('nao declarad')
  ) {
    return 'nao_informado';
  }

  const lower = sit.toLowerCase();
  if (
    lower.includes('temp') ||
    lower.includes('contrat') ||
    lower.includes('seletiv') ||
    lower.includes('clt') ||
    lower.includes('substitut')
  ) {
    return 'temporario';
  }

  if (
    lower.includes('concurs') ||
    lower.includes('efetiv') ||
    lower.includes('estavel') ||
    lower.includes('estável') ||
    lower.includes('estatutari')
  ) {
    return 'concursado';
  }

  return 'nao_informado';
}

/**
 * Formats long job title strings (e.g. "Profissional de apoio escolar para alunos com deficiência (Lei 13.146/2015)")
 * into clean, concise names (e.g. "Profissional de Apoio").
 */
export function formatTeacherFuncao(funcaoRaw?: string): string {
  if (!funcaoRaw) return 'Docente';
  const lower = funcaoRaw.toLowerCase();
  if (
    lower.includes('apoio') ||
    lower.includes('deficiên') ||
    lower.includes('deficien') ||
    lower.includes('inclus') ||
    lower.includes('13.146')
  ) {
    return 'Profissional de Apoio';
  }
  if (lower.includes('auxiliar') || lower.includes('assistente')) {
    return 'Auxiliar de Classe';
  }
  if (lower.includes('docente') || lower.includes('professor')) {
    return 'Docente';
  }
  return funcaoRaw.trim();
}

/**
 * Formats components / disciplines for a teacher.
 * If the professional is a Profissional de Apoio or Auxiliar de Classe,
 * and no specific discipline is listed, defaults to "Educação Especial".
 */
export function formatTeacherComponentes(componentes?: string[], funcaoRaw?: string): string {
  const normFuncao = formatTeacherFuncao(funcaoRaw);
  const isSupportOrAux = normFuncao === 'Profissional de Apoio' || normFuncao === 'Auxiliar de Classe';

  if (!componentes || componentes.length === 0) {
    return isSupportOrAux ? 'Educação Especial' : '--';
  }

  const cleanComps = componentes
    .map(c => c.trim())
    .filter(c => {
      const l = c.toLowerCase();
      return !l.includes('regência geral / polivalente') &&
        !l.includes('regencia geral / polivalente') &&
        !l.includes('regência geral') &&
        !l.includes('regencia geral');
    });

  if (cleanComps.length === 0) {
    return isSupportOrAux ? 'Educação Especial' : '--';
  }

  return cleanComps.join(', ');
}

/**
 * Checks whether a pos-graduacao string holds an actual qualification rather than empty/sentinel values.
 */
export function isValidPosGraduacaoValue(posRaw?: string): boolean {
  if (!posRaw) return false;
  const clean = posRaw.trim().toLowerCase();
  if (!clean) return false;
  const ignored = new Set([
    '-',
    '--',
    'nao informado',
    'não informado',
    'nao informada',
    'não informada',
    'nao possui',
    'não possui',
    'nao',
    'não',
    'nenhum',
    'nenhuma',
    'n/a',
    'nd',
    'nao se aplica',
    'não se aplica'
  ]);
  return !ignored.has(clean);
}

/**
 * Splits a pos-graduacao field into clean validated items.
 */
export function parsePosGraduacao(posRaw?: string): string[] {
  if (!isValidPosGraduacaoValue(posRaw)) return [];
  return (posRaw || '')
    .split(/[|;]/)
    .map(s => s.trim())
    .filter(isValidPosGraduacaoValue);
}

/**
 * Normalizes & detects a professional's teaching stage from etapaEnsino & nomeTurma without age heuristics or substring false positives.
 */
export function detectTeacherEtapaStage(etapaRaw?: string, nomeTurmaRaw?: string): string {
  const cleanRaw = (raw?: string) =>
    (raw || '')
      .toLowerCase()
      .replace(/de 9 anos/g, '')
      .replace(/9-anos/g, '')
      .replace(/9anos/g, '')
      .replace(/não se aplica/g, '')
      .replace(/nao se aplica/g, '');

  const e = cleanRaw(etapaRaw);
  const t = cleanRaw(nomeTurmaRaw);

  // 1. Secondary/special modalities first (AEE / Ed. Especial / Ativ. Complementar)
  if (
    e.includes('aee') ||
    e.includes('atendimento educacional especializado') ||
    e.includes('especial') ||
    t.includes('aee') ||
    t.includes('sala de recurso') ||
    t.includes('atendimento educacional') ||
    t.includes('especial')
  ) {
    return 'Ed. Especial';
  }
  if (
    e.includes('complementar') ||
    e.includes('oficina') ||
    e.includes('mais educacao') ||
    e.includes('mais educação') ||
    t.includes('complementar') ||
    t.includes('oficina') ||
    t.includes('mais educacao') ||
    t.includes('mais educação')
  ) {
    return 'Ativ. Complementar';
  }

  // 2. EJA
  if (e.includes('eja') || e.includes('jovens') || e.includes('adultos') || e.includes('supletivo') || /\beja\b/i.test(t)) {
    return 'EJA';
  }

  // 3. Ed. Infantil (Creche & Pré-Escola with word boundaries so 'interprete'/'aprender'/'presencial' never false-match)
  if (
    e.includes('creche') ||
    t.includes('creche') ||
    t.includes('maternal') ||
    t.includes('bercario') ||
    t.includes('berçario') ||
    t.includes('berçário')
  ) {
    return 'Creche';
  }
  if (
    e.includes('pré-escola') ||
    e.includes('pre-escola') ||
    e.includes('pré escola') ||
    e.includes('pre escola') ||
    /\bpr[eé]\b/i.test(e) ||
    /\bpr[eé]\b/i.test(t) ||
    e.includes('infantil') ||
    t.includes('infantil') ||
    t.includes('jardim') ||
    t.includes('pré-') ||
    t.includes('pre-')
  ) {
    return 'Pré-Escola';
  }

  // 4. Ensino Fundamental Finais (6º-9º) vs Iniciais (1º-5º)
  const hasFinais =
    e.includes('anos finais') ||
    e.includes('fundamental 2') ||
    e.includes('fundamental ii') ||
    t.includes('anos finais') ||
    /\b[6-9]\s*[º°ª]/.test(e) ||
    /\b[6-9]\s*[º°ª]/.test(t) ||
    /\b[6-9]\s*ano\b/.test(t);

  const hasIniciais =
    e.includes('anos iniciais') ||
    e.includes('fundamental 1') ||
    e.includes('fundamental i') ||
    t.includes('anos iniciais') ||
    /\b[1-5]\s*[º°ª]/.test(e) ||
    /\b[1-5]\s*[º°ª]/.test(t) ||
    /\b[1-5]\s*ano\b/.test(t);

  if (hasIniciais && !hasFinais) return 'Fundamental I';
  if (hasFinais && !hasIniciais) return 'Fundamental II';
  if (hasIniciais && hasFinais) return 'Ensino Fundamental';

  // 5. Ensino Médio
  if (e.includes('médio') || e.includes('medio') || t.includes('médio') || t.includes('medio')) {
    return 'Ensino Médio';
  }

  // 6. Multi or Generic Ensino Fundamental
  if (e.includes('multi') || t.includes('multi')) return 'Multi / Fundamental';
  if (e.includes('fundamental') || t.includes('fundamental')) return 'Ensino Fundamental';

  const trimmedRaw = (etapaRaw || '').trim();
  if (trimmedRaw && trimmedRaw !== '-' && trimmedRaw !== '--') return trimmedRaw;
  return '';
}

/**
 * Format CPF string (e.g. 123.456.789-00)
 */
export function formatCPF(cpfRaw?: string): string {
  const trimmed = (cpfRaw || '').trim();
  const lower = trimmed.toLowerCase();
  if (
    !trimmed ||
    trimmed === '-' ||
    trimmed === '--' ||
    lower === 'não informado' ||
    lower === 'nao informado' ||
    lower === 'nd' ||
    lower === 'n/d' ||
    lower === 'n/i' ||
    lower === 'n/a' ||
    lower.includes('não declarad') ||
    lower.includes('nao declarad')
  ) {
    return 'Não informado';
  }
  const clean = trimmed.replace(/\D/g, '');
  if (clean.length === 11) {
    return `${clean.slice(0, 3)}.${clean.slice(3, 6)}.${clean.slice(6, 9)}-${clean.slice(9, 11)}`;
  }
  return trimmed;
}

/**
 * Cleans turma name by removing discipline/subject strings,
 * parenthetical expressions, and unmatched trailing brackets/parentheses,
 * while preserving multi-grade class names with commas (e.g. "1º, 2º E 5º ANO").
 */
export function cleanTurmaName(rawTurma?: string): string {
  if (!rawTurma) return '';

  // 1. Remove content inside parentheses (...) or brackets [...]
  let text = rawTurma.replace(/\([^)]*\)/g, ' ').replace(/\[[^\]]*\]/g, ' ');

  // 2. Protect commas inside multi-grade class names like "1º, 2º E 5º ANO" or "1º, 2º ANO"
  const COMMA_TOKEN = '@@MGCOMMA@@';
  text = text.replace(/(\b\d+\s*(?:º|°|ª)?)\s*,\s*(?=\d+\s*(?:º|°|ª)?)/g, `$1${COMMA_TOKEN}`);

  // List of subject/discipline keywords (normalized without accents)
  const isSubject = (str: string): boolean => {
    const norm = str
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[)(]/g, '')
      .trim();

    if (!norm) return true; // empty fragment

    const subjectPatterns = [
      /^ciencias$/,
      /^educacao\s*fisica$/,
      /^ed\.?\s*fisica$/,
      /^ensino\s*religioso$/,
      /^ens\.?\s*religioso$/,
      /^geografia$/,
      /^historia$/,
      /^lingua\s*\/?\s*literatura\s*portuguesa$/,
      /^lingua\s*portuguesa$/,
      /^literatura\s*portuguesa$/,
      /^literatura$/,
      /^portugues$/,
      /^lingua\s*\/?\s*literatura\s*estrangeira\s*-\s*ingles$/,
      /^lingua\s*\/?\s*literatura\s*estrangeira$/,
      /^lingua\s*estrangeira$/,
      /^ingles$/,
      /^espanhol$/,
      /^matematica$/,
      /^arte$/,
      /^artes$/,
      /^biologia$/,
      /^fisica$/,
      /^quimica$/,
      /^filosofia$/,
      /^sociologia$/,
      /^redacao$/,
      /^estudo\s*orientado$/,
      /^eletiva$/,
      /^projeto\s*de\s*vida$/,
      /^regencia\s*geral$/,
      /^polivalente$/
    ];

    return subjectPatterns.some(pat => pat.test(norm));
  };

  // Split by semicolon, comma, or newline
  const parts = text.split(/[,;\n|]+/);
  const validTurmas: string[] = [];

  for (const part of parts) {
    // Strip trailing or leading parenthesis, quotes, dashes, colons and restore protected commas
    let cleanPart = part
      .replace(new RegExp(COMMA_TOKEN, 'g'), ', ')
      .replace(/\s{2,}/g, ' ')
      .replace(/[\(\)]+/g, '')
      .replace(/^[\s\-\:]+|[\s\-\:]+$/g, '')
      .trim();

    if (!cleanPart) continue;
    if (isSubject(cleanPart)) continue;

    // Check if part ends with a delimited subject (e.g. "6º ANO A - GEOGRAFIA")
    cleanPart = cleanPart
      .replace(
        /[\s]*[\-\:]+[\s]*(língua\/literatura portuguesa|língua portuguesa|educação física|ensino religioso|estudo orientado|projeto de vida|ciências|geografia|história|literatura|matemática|inglês|espanhol|arte|artes|biologia|física|química|filosofia|sociologia|redação|polivalente)$/i,
        ''
      )
      .trim();

    if (!cleanPart || isSubject(cleanPart)) continue;

    if (!validTurmas.includes(cleanPart)) {
      validTurmas.push(cleanPart);
    }
  }

  return validTurmas.join('; ');
}

/**
 * Extracts individual clean turma names from a TeacherTurmaPair list or fallback string without splitting multi-grade commas.
 */
export function extractCleanTurmaList(turmaNames: Array<string | undefined>): string[] {
  const result: string[] = [];
  turmaNames.forEach(raw => {
    const cleaned = cleanTurmaName(raw);
    if (!cleaned) return;
    cleaned.split(';').forEach(item => {
      const t = item.trim();
      if (t && !result.includes(t)) {
        result.push(t);
      }
    });
  });
  return result;
}

