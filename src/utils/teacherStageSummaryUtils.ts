import { TeacherRecord } from '../types';
import { fixMojibake, fixMojibakeDeep } from './csvParser';
import { detectTeacherEtapaStage } from './teacherUtils';
import { getTeacherClassLinks } from './teacherSubjectUtils';

export type RoleBucket = 'docente' | 'auxiliar' | 'apoio' | 'monitor';
export type EffectiveRoleBucket = RoleBucket | 'multi_funcao';

export type CountCriterion = 'cpf_unico' | 'por_escola' | 'ambos';
export type MultiStageRule = 'hierarquia' | 'principal_turmas' | 'todas' | 'linha_multiplas';
export type MultiRoleRule = 'prioridade' | 'por_etapa' | 'linha_multiplas';
export type InfantilDisplayMode = 'ambos' | 'agrupado' | 'separado';

export type TopStageKey =
  | 'fund_ii'
  | 'fund_i'
  | 'ed_infantil'
  | 'eja'
  | 'fund_multi'
  | 'ensino_medio'
  | 'ed_especial'
  | 'ativ_complementar';

export type TeacherStageRowId =
  | TopStageKey
  | 'creche'
  | 'pre_escola'
  | 'ed_infantil_geral'
  | 'multiplas_etapas'
  | 'sem_etapa';

export interface TeacherStagePreferences {
  countCriterion: CountCriterion;
  multiStageRule: MultiStageRule;
  stageHierarchy: TopStageKey[];
  multiRoleRule: MultiRoleRule;
  rolePriority: RoleBucket[];
  includedRoles: Record<RoleBucket, boolean>;
  infantilDisplay: InfantilDisplayMode;
  hideZeroRows: boolean;
  showPctColumn: boolean;
}

export const STAGE_HIERARCHY_LABELS: Record<TopStageKey, string> = {
  fund_ii: 'Ensino Fundamental II',
  fund_i: 'Ensino Fundamental I',
  ed_infantil: 'Educação Infantil',
  eja: 'EJA',
  fund_multi: 'Fundamental (Multi/Geral)',
  ensino_medio: 'Ensino Médio',
  ed_especial: 'Ed. Especial / AEE',
  ativ_complementar: 'Ativ. Complementar'
};

export const ROLE_PRIORITY_LABELS: Record<RoleBucket, string> = {
  docente: 'Docente',
  auxiliar: 'Auxiliar',
  apoio: 'Apoio (PCD)',
  monitor: 'Monitor'
};

export const DEFAULT_STAGE_HIERARCHY: TopStageKey[] = [
  'fund_ii',
  'fund_i',
  'ed_infantil',
  'eja',
  'fund_multi',
  'ensino_medio',
  'ed_especial',
  'ativ_complementar'
];

export const DEFAULT_ROLE_PRIORITY: RoleBucket[] = [
  'docente',
  'auxiliar',
  'apoio',
  'monitor'
];

export const DEFAULT_TEACHER_STAGE_PREFERENCES: TeacherStagePreferences = {
  countCriterion: 'cpf_unico',
  multiStageRule: 'hierarquia',
  stageHierarchy: [...DEFAULT_STAGE_HIERARCHY],
  multiRoleRule: 'prioridade',
  rolePriority: [...DEFAULT_ROLE_PRIORITY],
  includedRoles: {
    docente: true,
    auxiliar: true,
    apoio: true,
    monitor: true
  },
  infantilDisplay: 'ambos',
  hideZeroRows: false,
  showPctColumn: true
};

const PREFS_STORAGE_KEY = 'saeb_teacher_stage_prefs_v1';
export const TEACHER_STAGE_PREFS_EVENT = 'teacher-stage-prefs-updated';

function sanitizeOrder<T extends string>(candidate: unknown, defaults: T[]): T[] {
  if (!Array.isArray(candidate)) return [...defaults];
  const validSet = new Set<T>(defaults);
  const result: T[] = [];
  candidate.forEach(item => {
    if (typeof item === 'string' && validSet.has(item as T) && !result.includes(item as T)) {
      result.push(item as T);
    }
  });
  defaults.forEach(d => {
    if (!result.includes(d)) result.push(d);
  });
  return result;
}

export function loadTeacherStagePreferences(): TeacherStagePreferences {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_TEACHER_STAGE_PREFERENCES };
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_TEACHER_STAGE_PREFERENCES };
    const parsed = JSON.parse(raw);

    const countCriterion: CountCriterion =
      parsed.countCriterion === 'cpf_unico' ||
      parsed.countCriterion === 'por_escola' ||
      parsed.countCriterion === 'ambos'
        ? parsed.countCriterion
        : DEFAULT_TEACHER_STAGE_PREFERENCES.countCriterion;

    const multiStageRule: MultiStageRule =
      parsed.multiStageRule === 'hierarquia' ||
      parsed.multiStageRule === 'principal_turmas' ||
      parsed.multiStageRule === 'todas' ||
      parsed.multiStageRule === 'linha_multiplas'
        ? parsed.multiStageRule
        : DEFAULT_TEACHER_STAGE_PREFERENCES.multiStageRule;

    const multiRoleRule: MultiRoleRule =
      parsed.multiRoleRule === 'prioridade' ||
      parsed.multiRoleRule === 'por_etapa' ||
      parsed.multiRoleRule === 'linha_multiplas'
        ? parsed.multiRoleRule
        : DEFAULT_TEACHER_STAGE_PREFERENCES.multiRoleRule;

    const infantilDisplay: InfantilDisplayMode =
      parsed.infantilDisplay === 'ambos' ||
      parsed.infantilDisplay === 'agrupado' ||
      parsed.infantilDisplay === 'separado'
        ? parsed.infantilDisplay
        : DEFAULT_TEACHER_STAGE_PREFERENCES.infantilDisplay;

    return {
      countCriterion,
      multiStageRule,
      stageHierarchy: sanitizeOrder(parsed.stageHierarchy, DEFAULT_STAGE_HIERARCHY),
      multiRoleRule,
      rolePriority: sanitizeOrder(parsed.rolePriority, DEFAULT_ROLE_PRIORITY),
      includedRoles: {
        docente: parsed.includedRoles?.docente !== false,
        auxiliar: parsed.includedRoles?.auxiliar !== false,
        apoio: parsed.includedRoles?.apoio !== false,
        monitor: parsed.includedRoles?.monitor !== false
      },
      infantilDisplay,
      hideZeroRows: Boolean(parsed.hideZeroRows),
      showPctColumn: parsed.showPctColumn !== false
    };
  } catch {
    return { ...DEFAULT_TEACHER_STAGE_PREFERENCES };
  }
}

export function saveTeacherStagePreferences(prefs: TeacherStagePreferences): TeacherStagePreferences {
  const normalized: TeacherStagePreferences = {
    ...prefs,
    stageHierarchy: sanitizeOrder(prefs.stageHierarchy, DEFAULT_STAGE_HIERARCHY),
    rolePriority: sanitizeOrder(prefs.rolePriority, DEFAULT_ROLE_PRIORITY),
    includedRoles: {
      docente: Boolean(prefs.includedRoles?.docente),
      auxiliar: Boolean(prefs.includedRoles?.auxiliar),
      apoio: Boolean(prefs.includedRoles?.apoio),
      monitor: Boolean(prefs.includedRoles?.monitor)
    }
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(normalized));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(TEACHER_STAGE_PREFS_EVENT, { detail: normalized }));
    }
  } catch (e) {
    console.error('Failed to save teacher stage preferences:', e);
  }
  return normalized;
}

export interface TeacherStageRow {
  id: TeacherStageRowId;
  label: string;
  shortLabel: string;
  isGroupTotal?: boolean;
  isSubRow?: boolean;
  total: number;
  docentes: number;
  auxiliares: number;
  apoio: number;
  monitores: number;
  auxiliaresMonitores: number;
  multiFuncao: number;
  pctOfTotal: number;
}

export interface TeacherStageSummary {
  mode: 'por_escola' | 'cpf_unico';
  preferences: TeacherStagePreferences;
  totalUnique: number;
  totalDocentes: number;
  totalAuxiliares: number;
  totalApoio: number;
  totalMonitores: number;
  totalAuxiliaresMonitores: number;
  totalMultiFuncao: number;
  multiStageCount: number;
  multiRoleCount: number;
  rows: TeacherStageRow[];
}

export interface StageProfessionalInput {
  entryKey: string;
  funcao?: string;
  records: TeacherRecord[];
}

export function classifyRoleBucket(funcaoRaw?: string): RoleBucket {
  const lower = (funcaoRaw || '').toLowerCase();
  if (
    lower.includes('apoio') ||
    lower.includes('deficiên') ||
    lower.includes('deficien') ||
    lower.includes('inclus') ||
    lower.includes('13.146') ||
    lower.includes('cuidador') ||
    lower.includes('intérprete') ||
    lower.includes('interprete') ||
    lower.includes('libras')
  ) {
    return 'apoio';
  }
  if (lower.includes('auxiliar') || lower.includes('assistente')) {
    return 'auxiliar';
  }
  if (lower.includes('monitor') || lower.includes('complementar') || lower.includes('instrutor') || lower.includes('oficineiro')) {
    return 'monitor';
  }
  return 'docente';
}

function mapDetectedStage(detectedStage: string): {
  topStage: TopStageKey | null;
  infantilSub?: 'creche' | 'pre_escola' | 'ed_infantil_geral';
} {
  switch (detectedStage) {
    case 'Creche':
      return { topStage: 'ed_infantil', infantilSub: 'creche' };
    case 'Pré-Escola':
      return { topStage: 'ed_infantil', infantilSub: 'pre_escola' };
    case 'Ed. Infantil':
      return { topStage: 'ed_infantil', infantilSub: 'ed_infantil_geral' };
    case 'Fundamental I':
      return { topStage: 'fund_i' };
    case 'Fundamental II':
      return { topStage: 'fund_ii' };
    case 'Multi / Fundamental':
    case 'Ensino Fundamental':
      return { topStage: 'fund_multi' };
    case 'Ensino Médio':
      return { topStage: 'ensino_medio' };
    case 'EJA':
      return { topStage: 'eja' };
    case 'Ed. Especial':
      return { topStage: 'ed_especial' };
    case 'Ativ. Complementar':
      return { topStage: 'ativ_complementar' };
    default:
      return { topStage: null };
  }
}

type InfantilSubKey = 'creche' | 'pre_escola' | 'ed_infantil_geral';

/**
 * Builds an aggregated stage-by-stage breakdown of professionals applying full user preferences:
 * - Role Priority order (e.g. Docente > Auxiliar > Apoio > Monitor)
 * - Teaching Stage Hierarchy (e.g. Fundamental II > Fundamental I > Ed. Infantil > EJA)
 * - Multi-stage & Multi-role resolution strategies
 * - Educação Infantil grouped/separated/both display
 */
export function buildTeacherStageSummaryFromEntries(
  entries: StageProfessionalInput[],
  options?: {
    mode?: 'por_escola' | 'cpf_unico';
    onlyDocentes?: boolean;
    preferences?: Partial<TeacherStagePreferences>;
  }
): TeacherStageSummary {
  const mode = options?.mode ?? 'por_escola';
  const basePrefs = {
    ...DEFAULT_TEACHER_STAGE_PREFERENCES,
    ...(options?.preferences || {})
  };
  if (options?.onlyDocentes) {
    basePrefs.includedRoles = {
      docente: true,
      auxiliar: false,
      apoio: false,
      monitor: false
    };
  }
  basePrefs.stageHierarchy = sanitizeOrder(basePrefs.stageHierarchy, DEFAULT_STAGE_HIERARCHY);
  basePrefs.rolePriority = sanitizeOrder(basePrefs.rolePriority, DEFAULT_ROLE_PRIORITY);

  const getRoleRank = (role: EffectiveRoleBucket): number => {
    if (role === 'multi_funcao') return -1;
    const idx = basePrefs.rolePriority.indexOf(role);
    return idx === -1 ? 999 : idx;
  };

  const getStageRank = (stage: TopStageKey): number => {
    const idx = basePrefs.stageHierarchy.indexOf(stage);
    return idx === -1 ? 999 : idx;
  };

  const pickBestRole = (roles: Iterable<RoleBucket>): RoleBucket => {
    let best: RoleBucket = basePrefs.rolePriority[0] || 'docente';
    let bestRank = 1000;
    for (const r of roles) {
      const rank = getRoleRank(r);
      if (rank < bestRank) {
        best = r;
        bestRank = rank;
      }
    }
    return best;
  };

  const pickBestStage = (stages: Iterable<TopStageKey>): TopStageKey => {
    let best: TopStageKey = basePrefs.stageHierarchy[0] || 'fund_ii';
    let bestRank = 1000;
    for (const s of stages) {
      const rank = getStageRank(s);
      if (rank < bestRank) {
        best = s;
        bestRank = rank;
      }
    }
    return best;
  };

  const stageEntryRoles = new Map<TeacherStageRowId, Map<string, EffectiveRoleBucket>>();
  const globalEntryRoles = new Map<string, EffectiveRoleBucket>();
  let multiStageCount = 0;
  let multiRoleCount = 0;

  const ensureStageMap = (id: TeacherStageRowId) => {
    let m = stageEntryRoles.get(id);
    if (!m) {
      m = new Map<string, EffectiveRoleBucket>();
      stageEntryRoles.set(id, m);
    }
    return m;
  };

  const assignStageRole = (stageId: TeacherStageRowId, entryKey: string, role: EffectiveRoleBucket) => {
    const map = ensureStageMap(stageId);
    const prev = map.get(entryKey);
    if (!prev || getRoleRank(role) < getRoleRank(prev)) {
      map.set(entryKey, role);
    }
  };

  entries.forEach(entry => {
    const linksCollected: Array<{
      role: RoleBucket;
      topStage: TopStageKey | null;
      infantilSub?: InfantilSubKey;
    }> = [];

    entry.records.forEach(rawRecord => {
      const r = fixMojibakeDeep(rawRecord);
      const links = getTeacherClassLinks(r);

      if (links.length > 0) {
        links.forEach(lnk => {
          const role = classifyRoleBucket(lnk.funcao || r.funcao || entry.funcao);
          if (!basePrefs.includedRoles[role]) return;
          const detected = detectTeacherEtapaStage(
            lnk.etapaEnsino || r.etapaEnsino,
            lnk.turma || r.nomeTurma
          );
          const mapped = mapDetectedStage(detected);
          linksCollected.push({ role, ...mapped });
        });
      } else {
        const role = classifyRoleBucket(r.funcao || entry.funcao);
        if (!basePrefs.includedRoles[role]) return;
        const detected = detectTeacherEtapaStage(r.etapaEnsino, r.nomeTurma);
        const mapped = mapDetectedStage(detected);
        linksCollected.push({ role, ...mapped });
      }
    });

    if (entry.records.length === 0) {
      const fallbackRole = classifyRoleBucket(entry.funcao);
      if (basePrefs.includedRoles[fallbackRole]) {
        linksCollected.push({ role: fallbackRole, topStage: null });
      }
    }

    if (linksCollected.length === 0) return;

    // Role analysis
    const distinctRoles = new Set<RoleBucket>(linksCollected.map(l => l.role));
    if (distinctRoles.size > 1) multiRoleCount++;

    const primaryRole = pickBestRole(distinctRoles);
    const globalRole: EffectiveRoleBucket =
      basePrefs.multiRoleRule === 'linha_multiplas' && distinctRoles.size > 1
        ? 'multi_funcao'
        : primaryRole;

    globalEntryRoles.set(entry.entryKey, globalRole);

    // Stage analysis
    const stageCountMap = new Map<TopStageKey, number>();
    const stageRolesMap = new Map<TopStageKey, Set<RoleBucket>>();
    const infantilSubCountMap = new Map<InfantilSubKey, number>();
    const infantilSubRolesMap = new Map<InfantilSubKey, Set<RoleBucket>>();

    linksCollected.forEach(l => {
      if (!l.topStage) return;
      stageCountMap.set(l.topStage, (stageCountMap.get(l.topStage) || 0) + 1);
      if (!stageRolesMap.has(l.topStage)) stageRolesMap.set(l.topStage, new Set());
      stageRolesMap.get(l.topStage)!.add(l.role);

      if (l.infantilSub) {
        infantilSubCountMap.set(l.infantilSub, (infantilSubCountMap.get(l.infantilSub) || 0) + 1);
        if (!infantilSubRolesMap.has(l.infantilSub)) infantilSubRolesMap.set(l.infantilSub, new Set());
        infantilSubRolesMap.get(l.infantilSub)!.add(l.role);
      }
    });

    const realTopStages = Array.from(stageCountMap.keys());
    if (realTopStages.length > 1) multiStageCount++;

    const resolveEffectiveRoleForStage = (stageRoles?: Set<RoleBucket>): EffectiveRoleBucket => {
      if (basePrefs.multiRoleRule === 'linha_multiplas') {
        return distinctRoles.size > 1 ? 'multi_funcao' : primaryRole;
      }
      if (basePrefs.multiRoleRule === 'prioridade' || !stageRoles || stageRoles.size === 0) {
        return primaryRole;
      }
      return pickBestRole(stageRoles);
    };

    const assignInfantilSubs = (singleWinnerOnly: boolean) => {
      const subs = Array.from(infantilSubCountMap.keys());
      if (subs.length === 0) return;

      if (singleWinnerOnly && subs.length > 1) {
        const subPriority: InfantilSubKey[] = ['pre_escola', 'creche', 'ed_infantil_geral'];
        const maxSubCount = Math.max(...subs.map(s => infantilSubCountMap.get(s) || 0));
        const tiedSubs = subs.filter(s => (infantilSubCountMap.get(s) || 0) === maxSubCount);
        tiedSubs.sort((a, b) => subPriority.indexOf(a) - subPriority.indexOf(b));
        const chosenSub = tiedSubs[0];
        assignStageRole(chosenSub, entry.entryKey, resolveEffectiveRoleForStage(infantilSubRolesMap.get(chosenSub)));
      } else {
        subs.forEach(sub => {
          assignStageRole(sub, entry.entryKey, resolveEffectiveRoleForStage(infantilSubRolesMap.get(sub)));
        });
      }
    };

    if (realTopStages.length === 0) {
      assignStageRole('sem_etapa', entry.entryKey, globalRole);
      return;
    }

    if (basePrefs.multiStageRule === 'todas') {
      realTopStages.forEach(sid => {
        assignStageRole(sid, entry.entryKey, resolveEffectiveRoleForStage(stageRolesMap.get(sid)));
      });
      if (stageCountMap.has('ed_infantil')) {
        assignInfantilSubs(false);
      }
    } else if (basePrefs.multiStageRule === 'hierarquia') {
      const chosenStage = pickBestStage(realTopStages);
      assignStageRole(chosenStage, entry.entryKey, resolveEffectiveRoleForStage(stageRolesMap.get(chosenStage)));
      if (chosenStage === 'ed_infantil') {
        assignInfantilSubs(basePrefs.infantilDisplay === 'separado');
      }
    } else if (basePrefs.multiStageRule === 'principal_turmas') {
      const maxCount = Math.max(...realTopStages.map(s => stageCountMap.get(s) || 0));
      const tied = realTopStages.filter(s => (stageCountMap.get(s) || 0) === maxCount);
      const chosenStage = pickBestStage(tied);
      assignStageRole(chosenStage, entry.entryKey, resolveEffectiveRoleForStage(stageRolesMap.get(chosenStage)));
      if (chosenStage === 'ed_infantil') {
        assignInfantilSubs(basePrefs.infantilDisplay === 'separado');
      }
    } else {
      // 'linha_multiplas'
      if (realTopStages.length > 1) {
        assignStageRole('multiplas_etapas', entry.entryKey, globalRole);
      } else {
        const onlyStage = realTopStages[0];
        assignStageRole(onlyStage, entry.entryKey, resolveEffectiveRoleForStage(stageRolesMap.get(onlyStage)));
        if (onlyStage === 'ed_infantil') {
          assignInfantilSubs(basePrefs.infantilDisplay === 'separado');
        }
      }
    }
  });

  const countRoles = (map?: Map<string, EffectiveRoleBucket>) => {
    let docentes = 0;
    let auxiliares = 0;
    let apoio = 0;
    let monitores = 0;
    let multiFuncao = 0;
    if (map) {
      map.forEach(role => {
        if (role === 'docente') docentes++;
        else if (role === 'auxiliar') auxiliares++;
        else if (role === 'apoio') apoio++;
        else if (role === 'monitor') monitores++;
        else multiFuncao++;
      });
    }
    const total = docentes + auxiliares + apoio + monitores + multiFuncao;
    return {
      total,
      docentes,
      auxiliares,
      apoio,
      monitores,
      auxiliaresMonitores: auxiliares + monitores,
      multiFuncao
    };
  };

  const globalTotals = countRoles(globalEntryRoles);
  const totalUnique = globalTotals.total;
  const denom = Math.max(1, totalUnique);

  const makeRow = (
    id: TeacherStageRowId,
    label: string,
    shortLabel: string,
    opts?: { isGroupTotal?: boolean; isSubRow?: boolean }
  ): TeacherStageRow => {
    const c = countRoles(stageEntryRoles.get(id));
    return {
      id,
      label,
      shortLabel,
      isGroupTotal: opts?.isGroupTotal,
      isSubRow: opts?.isSubRow,
      total: c.total,
      docentes: c.docentes,
      auxiliares: c.auxiliares,
      apoio: c.apoio,
      monitores: c.monitores,
      auxiliaresMonitores: c.auxiliaresMonitores,
      multiFuncao: c.multiFuncao,
      pctOfTotal: totalUnique > 0 ? Math.round((c.total / denom) * 100) : 0
    };
  };

  const isSeparado = basePrefs.infantilDisplay === 'separado';
  const edInfantilRow = makeRow('ed_infantil', 'Educação Infantil (Total)', 'Ed. Infantil', { isGroupTotal: true });
  const crecheRow = makeRow('creche', isSeparado ? 'Educação Infantil — Creche' : 'Creche', 'Creche', { isSubRow: !isSeparado });
  const preEscolaRow = makeRow('pre_escola', isSeparado ? 'Educação Infantil — Pré-Escola' : 'Pré-Escola', 'Pré-Escola', { isSubRow: !isSeparado });
  const edInfantilGeralRow = makeRow('ed_infantil_geral', isSeparado ? 'Educação Infantil (Geral)' : 'Ed. Infantil (Geral)', 'Inf. Geral', { isSubRow: !isSeparado });

  const stageCatalog: Record<TopStageKey, TeacherStageRow[]> = {
    ed_infantil: [],
    fund_i: [makeRow('fund_i', 'Ensino Fundamental I (1º ao 5º Ano)', 'Fundamental I')],
    fund_ii: [makeRow('fund_ii', 'Ensino Fundamental II (6º ao 9º Ano)', 'Fundamental II')],
    fund_multi: [makeRow('fund_multi', 'Ensino Fundamental (Multi / Geral)', 'Fund. Multi/Geral')],
    ensino_medio: [makeRow('ensino_medio', 'Ensino Médio', 'Ensino Médio')],
    eja: [makeRow('eja', 'EJA (Educação de Jovens e Adultos)', 'EJA')],
    ed_especial: [makeRow('ed_especial', 'Educação Especial / AEE', 'Ed. Especial / AEE')],
    ativ_complementar: [makeRow('ativ_complementar', 'Atividade Complementar', 'Ativ. Complementar')]
  };

  if (basePrefs.infantilDisplay === 'agrupado') {
    stageCatalog.ed_infantil.push(edInfantilRow);
  } else if (basePrefs.infantilDisplay === 'separado') {
    if (crecheRow.total > 0 || !basePrefs.hideZeroRows) stageCatalog.ed_infantil.push(crecheRow);
    if (preEscolaRow.total > 0 || !basePrefs.hideZeroRows) stageCatalog.ed_infantil.push(preEscolaRow);
    if (edInfantilGeralRow.total > 0) stageCatalog.ed_infantil.push(edInfantilGeralRow);
  } else {
    // 'ambos'
    stageCatalog.ed_infantil.push(edInfantilRow);
    if (crecheRow.total > 0) stageCatalog.ed_infantil.push(crecheRow);
    if (preEscolaRow.total > 0) stageCatalog.ed_infantil.push(preEscolaRow);
    if (edInfantilGeralRow.total > 0) stageCatalog.ed_infantil.push(edInfantilGeralRow);
  }

  // Order rows cleanly: follow standard display or hierarchy? Standard pedagogical order is super natural, OR follow hierarchy when user uses hierarchy!
  // Let's follow standard pedagogical order (Infantil -> Fund I -> Fund II -> Multi -> Médio -> EJA -> Especial -> Complementar) OR hierarchy order if user explicitly prefers!
  // Actually, keeping standard pedagogical order for core stages and showing optional ones when > 0 is super readable; let's check:
  const orderedTopStages: TopStageKey[] = [
    'ed_infantil',
    'fund_i',
    'fund_ii',
    'fund_multi',
    'ensino_medio',
    'eja',
    'ed_especial',
    'ativ_complementar'
  ];

  const alwaysShownCore = new Set<TopStageKey>(['ed_infantil', 'fund_i', 'fund_ii', 'eja']);
  const rows: TeacherStageRow[] = [];

  orderedTopStages.forEach(sid => {
    const groupRows = stageCatalog[sid];
    groupRows.forEach(r => {
      if (basePrefs.hideZeroRows) {
        if (r.total > 0) rows.push(r);
      } else {
        const isCore = alwaysShownCore.has(sid) || (sid === 'ed_infantil' && isSeparado && (r.id === 'creche' || r.id === 'pre_escola'));
        if (isCore || r.total > 0) {
          rows.push(r);
        }
      }
    });
  });

  const multiEtapasRow = makeRow('multiplas_etapas', 'Múltiplas Etapas (2 ou mais)', 'Múlt. Etapas');
  if (multiEtapasRow.total > 0) rows.push(multiEtapasRow);

  const semEtapaRow = makeRow('sem_etapa', 'Sem Etapa Definida / Outras', 'Sem Etapa');
  if (semEtapaRow.total > 0) rows.push(semEtapaRow);

  return {
    mode,
    preferences: basePrefs,
    totalUnique,
    totalDocentes: globalTotals.docentes,
    totalAuxiliares: globalTotals.auxiliares,
    totalApoio: globalTotals.apoio,
    totalMonitores: globalTotals.monitores,
    totalAuxiliaresMonitores: globalTotals.auxiliaresMonitores,
    totalMultiFuncao: globalTotals.multiFuncao,
    multiStageCount,
    multiRoleCount,
    rows
  };
}

/**
 * Convenience builder directly from raw TeacherRecord[] (deduplicated per school or unique CPF).
 */
export function buildTeacherStageSummaryFromTeachers(
  teachers: TeacherRecord[],
  options?: {
    mode?: 'por_escola' | 'cpf_unico';
    onlyDocentes?: boolean;
    fallbackSchoolName?: string;
    preferences?: Partial<TeacherStagePreferences>;
  }
): TeacherStageSummary {
  const mode = options?.mode ?? 'por_escola';
  const fallbackSchool = fixMojibake(options?.fallbackSchoolName || 'Escola');
  const map = new Map<string, StageProfessionalInput>();

  (teachers || []).forEach(raw => {
    const t = fixMojibakeDeep(raw);
    const cleanCpf = (t.cpf || '').replace(/\D/g, '');
    const personKey = cleanCpf.length >= 11 ? `CPF:${cleanCpf}` : `NAME:${(t.nome || '').trim().toUpperCase()}`;
    if (!personKey || personKey === 'NAME:') return;

    const schoolKey = (t.schoolName || fallbackSchool).trim().toUpperCase();
    const entryKey = mode === 'por_escola' ? `${schoolKey}::${personKey}` : personKey;

    if (!map.has(entryKey)) {
      map.set(entryKey, {
        entryKey,
        funcao: t.funcao,
        records: [t]
      });
    } else {
      const existing = map.get(entryKey)!;
      existing.records.push(t);
    }
  });

  return buildTeacherStageSummaryFromEntries(Array.from(map.values()), {
    mode,
    onlyDocentes: options?.onlyDocentes,
    preferences: options?.preferences
  });
}

export interface TeacherStageTableColumn {
  key: 'etapa' | 'total' | 'docentes' | 'auxiliares' | 'apoio' | 'monitores' | 'multiFuncao' | 'compareTotal' | 'pct';
  label: string;
}

export interface TeacherStageTableModel {
  columns: TeacherStageTableColumn[];
  rows: Array<{
    meta: TeacherStageRow;
    cells: string[];
  }>;
  footerCells: string[];
}

export function buildTeacherStageTableModel(
  summary: TeacherStageSummary,
  options?: {
    compareSummary?: TeacherStageSummary;
    primaryTotalLabel?: string;
    compareTotalLabel?: string;
    pdfBulletPrefix?: boolean;
  }
): TeacherStageTableModel {
  const { preferences } = summary;
  const compare = options?.compareSummary;
  const compareMap = compare
    ? new Map<TeacherStageRowId, TeacherStageRow>(compare.rows.map(r => [r.id, r]))
    : null;

  const columns: TeacherStageTableColumn[] = [
    { key: 'etapa', label: 'Etapa / Modalidade de Ensino' },
    { key: 'total', label: options?.primaryTotalLabel || (compare ? 'CPFs Únicos' : 'Total') }
  ];

  if (preferences.includedRoles.docente) columns.push({ key: 'docentes', label: 'Docentes' });
  if (preferences.includedRoles.auxiliar) columns.push({ key: 'auxiliares', label: 'Auxiliares' });
  if (preferences.includedRoles.apoio) columns.push({ key: 'apoio', label: 'Apoio' });
  if (preferences.includedRoles.monitor) columns.push({ key: 'monitores', label: 'Monitores' });
  if (preferences.multiRoleRule === 'linha_multiplas') {
    columns.push({ key: 'multiFuncao', label: 'Múlt. Funções' });
  }
  if (compare) {
    columns.push({ key: 'compareTotal', label: options?.compareTotalLabel || 'Por Escola' });
  }
  if (preferences.showPctColumn) {
    columns.push({ key: 'pct', label: '%' });
  }

  const rows = summary.rows.map(r => {
    const compareRow = compareMap ? compareMap.get(r.id) : undefined;
    const prefix = options?.pdfBulletPrefix ? '   • ' : '↳ ';
    const cells = columns.map(col => {
      switch (col.key) {
        case 'etapa':
          return r.isSubRow ? `${prefix}${r.label}` : r.label;
        case 'total':
          return String(r.total);
        case 'docentes':
          return String(r.docentes);
        case 'auxiliares':
          return String(r.auxiliares);
        case 'apoio':
          return String(r.apoio);
        case 'monitores':
          return String(r.monitores);
        case 'multiFuncao':
          return String(r.multiFuncao);
        case 'compareTotal':
          return String(compareRow ? compareRow.total : r.total);
        case 'pct':
          return `${r.pctOfTotal}%`;
      }
    });
    return { meta: r, cells };
  });

  const footerCells = columns.map(col => {
    switch (col.key) {
      case 'etapa':
        return 'TOTAL ÚNICO DE PROFISSIONAIS';
      case 'total':
        return String(summary.totalUnique);
      case 'docentes':
        return String(summary.totalDocentes);
      case 'auxiliares':
        return String(summary.totalAuxiliares);
      case 'apoio':
        return String(summary.totalApoio);
      case 'monitores':
        return String(summary.totalMonitores);
      case 'multiFuncao':
        return String(summary.totalMultiFuncao);
      case 'compareTotal':
        return String(compare ? compare.totalUnique : summary.totalUnique);
      case 'pct':
        return '100%';
    }
  });

  return { columns, rows, footerCells };
}

