import React, { useState, useMemo } from 'react';
import { ClassRecord, StudentRecord, TeacherRecord, ReportHeaderConfig } from '../../types';
import { determineShift, fixMojibake, fixMojibakeDeep } from '../../utils/csvParser';
import { getStageRank } from '../../utils/turmaUtils';
import { isSubjectCovered, matchTeachersToClass, isAuxiliaryOrSupportRole, cleanTurmaNameForMatch } from '../../utils/teacherSubjectUtils';
import { 
  getTeacherSituacaoCategory, 
  formatTeacherFuncao, 
  formatTeacherComponentes, 
  saveTeacherOverride, 
  getStoredTeacherOverrides,
  TeacherSituacaoCategory 
} from '../../utils/teacherUtils';
import { 
  Users, Clock, Sun, Sunset, Moon, MapPin, AlertTriangle, 
  Search, Filter, Download, FileText, X, GraduationCap, 
  Sparkles, Layers, BookOpen, Printer, ArrowUpDown, ChevronRight, Check, HelpCircle, UserX,
  FileSpreadsheet, AlertCircle, Building2, CheckCircle2
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';

interface ClassesTabProps {
  classes: ClassRecord[];
  students: StudentRecord[];
  teachers?: TeacherRecord[];
  schoolName?: string;
  year?: string;
  headerConfig?: ReportHeaderConfig;
}

export interface UnifiedClassRecord {
  id: string;
  codigoTurma: string;
  nomeTurma: string;
  etapaEnsino: string;
  etapaAgregada?: string;
  tipoMediacao?: string;
  tipoTurma?: string;
  cargaHorariaSemanal: string;
  cargaHorariaTotal?: string;
  formaOrganizacao?: string;
  localFuncionamento?: string;
  diasHorarios?: string;
  turno: 'Matutino' | 'Vespertino' | 'Noturno' | 'Integral' | 'Outro';
  isIntegral: boolean;
  isComplementar?: boolean;
  hasComplementar?: boolean;
  isAEE: boolean;
  isEJA: boolean;
  rawRecordsCount: number;
  studentsEnrolled: StudentRecord[];
  teachersAssigned: { teacher: TeacherRecord; componentes: string[] }[];
  schoolName?: string;
}

export interface ClassDeficitInfo {
  statusType: 'sem_docente' | 'materias_faltando' | 'ok';
  statusText: string;
  expectedSubjects: string[];
  coveredSubjects: string[];
  missingSubjects: string[];
  totalExpectedCount: number;
  coveredCount: number;
  missingCount: number;
  teachersCount: number;
  auxiliaryCount: number;
  schoolName: string;
}

export function isSentinelValue(val?: string): boolean {
  if (!val) return true;
  const v = val.trim().toLowerCase();
  return (
    !v ||
    v === '-' ||
    v === '--' ||
    v === '---' ||
    v === 'n/a' ||
    v === 'nao informado' ||
    v === 'não informado' ||
    v === 'nao informada' ||
    v === 'não informada' ||
    v === 'nao se aplica' ||
    v === 'não se aplica' ||
    v === 'nenhum' ||
    v === 'nenhuma'
  );
}

export function cleanMeaningfulText(val?: string): string {
  if (!val || isSentinelValue(val)) return '';
  return val.trim();
}

export function cleanRawTokens(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(/[,;/]+/)
    .map(t => t.trim())
    .filter(t => t && !isSentinelValue(t));
}

export function getStudentDedupKey(s: StudentRecord, includeSchoolOnFallback = false): string {
  const idU = (s.identificacaoUnica || '').trim();
  if (!isSentinelValue(idU) && /[0-9a-z]/i.test(idU)) {
    return `id:${idU}`;
  }
  const cpfDigits = (s.cpf || '').replace(/\D/g, '');
  if (cpfDigits.length >= 11 && !/^0+$/.test(cpfDigits)) {
    return `cpf:${cpfDigits}`;
  }
  const normName = (s.nome || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const dob = !isSentinelValue(s.dataNascimento) ? (s.dataNascimento || '').trim() : '';
  const sch = includeSchoolOnFallback ? (s.schoolName || '').trim().toLowerCase() : '';
  if (normName) {
    return `name:${sch}|${normName}::${dob || s.id}`;
  }
  return `rec:${s.id}`;
}

export function parseWorkloadToHours(raw?: string): number {
  if (!raw) return 0;
  const s = raw.trim().toLowerCase();
  if (!s || isSentinelValue(s)) return 0;
  const hmMatch = s.match(/(\d+(?:[.,]\d+)?)\s*(?:h|:)\s*(\d{1,2})?/);
  if (hmMatch) {
    const hours = parseFloat(hmMatch[1].replace(',', '.')) || 0;
    const mins = hmMatch[2] ? parseInt(hmMatch[2], 10) : 0;
    return hours + (mins > 0 && mins < 60 ? mins / 60 : 0);
  }
  const num = parseFloat(s.replace(',', '.'));
  return isNaN(num) ? 0 : num;
}

export function getClassDeficitInfo(
  cls: UnifiedClassRecord,
  defaultSchoolName: string = 'Escola'
): ClassDeficitInfo {
  const schName = cls.schoolName || defaultSchoolName;
  const stage = (cls.etapaEnsino || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const tName = (cls.nomeTurma || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const tType = (cls.tipoTurma || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const tAgregada = (cls.etapaAgregada || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const combinedClassMetaRaw = `${stage} ${tName} ${tType} ${tAgregada}`;
  // Strip duration strings ("de 9 anos", "9-anos") so "9" never falsely triggers 9th-grade/Anos Finais matching
  const combinedClassMeta = combinedClassMetaRaw
    .replace(/\bde\s+9\s+anos\b/g, '')
    .replace(/\b9[\s\-]?anos\b/g, '')
    .replace(/\bnao\s+se\s+aplica\b/g, '');

  const isAEE =
    cls.isAEE ||
    combinedClassMeta.includes('aee') ||
    combinedClassMeta.includes('atendimento educacional especializado') ||
    combinedClassMeta.includes('sala de recurso');

  const isComplementar =
    !isAEE &&
    (cls.isComplementar ||
      combinedClassMeta.includes('complementar') ||
      combinedClassMeta.includes('mais educacao') ||
      combinedClassMeta.includes('oficina'));

  // Filter regent teachers (excluding auxiliaries/support roles unless Atividade Complementar monitor or has curricular components)
  const regentAssigned = cls.teachersAssigned.filter(item => {
    if (item.componentes && item.componentes.length > 0) return true;
    const f = item.teacher.funcao || '';
    if (isComplementar) {
      const fn = f.toLowerCase();
      if (fn.includes('monitor') || fn.includes('instrutor') || fn.includes('docente') || fn.includes('professor')) {
        return true;
      }
    }
    return !isAuxiliaryOrSupportRole(f);
  });
  const auxiliaryCount = Math.max(0, cls.teachersAssigned.length - regentAssigned.length);

  let expectedSubjects: string[] = [];

  if (isAEE) {
    expectedSubjects = ['Atendimento Educacional Especializado (AEE)'];
  } else if (isComplementar) {
    expectedSubjects = ['Docente / Monitor de Atividade Complementar'];
  } else {
    const isMedio = /\bmedio\b/.test(stage) || /\bmedio\b/.test(tName);
    const isEJA =
      cls.isEJA ||
      stage.includes('eja') ||
      tName.includes('eja') ||
      tAgregada.includes('eja') ||
      combinedClassMeta.includes('jovens') ||
      combinedClassMeta.includes('adultos') ||
      combinedClassMeta.includes('supletivo');

    const hasExplicitEjaIniciais =
      isEJA &&
      (combinedClassMeta.includes('anos iniciais') ||
        combinedClassMeta.includes('1º segmento') ||
        combinedClassMeta.includes('1° segmento') ||
        combinedClassMeta.includes('1o segmento') ||
        combinedClassMeta.includes('1 segmento') ||
        /\bi\s+segmento\b/.test(combinedClassMeta) ||
        combinedClassMeta.includes('alfabetiza') ||
        combinedClassMeta.includes('1ª etapa') ||
        combinedClassMeta.includes('2ª etapa') ||
        /\betapa\s+i\b/.test(combinedClassMeta) ||
        /\betapa\s+ii\b/.test(combinedClassMeta));

    const isEjaFinaisExplicit =
      isEJA &&
      !hasExplicitEjaIniciais &&
      (combinedClassMeta.includes('anos finais') ||
        combinedClassMeta.includes('2º segmento') ||
        combinedClassMeta.includes('2° segmento') ||
        combinedClassMeta.includes('2o segmento') ||
        combinedClassMeta.includes('2 segmento') ||
        combinedClassMeta.includes('ii segmento') ||
        /\b(6|7|8|9|10)[ºª°]\b/.test(combinedClassMeta) ||
        /\b(6|7|8|9|10)[ºª°]?\s*(ano|periodo|etapa|serie|termo|fase)\b/.test(combinedClassMeta) ||
        combinedClassMeta.includes('3ª etapa') ||
        combinedClassMeta.includes('4ª etapa') ||
        combinedClassMeta.includes('etapa iii') ||
        combinedClassMeta.includes('etapa iv'));

    const isEjaIniciaisExplicit = isEJA && !isEjaFinaisExplicit;

    const hasPolivalenteTeacherInClass =
      regentAssigned.length === 1 && regentAssigned[0].componentes.length >= 4;

    const isFund2Regular =
      !isEJA &&
      (combinedClassMeta.includes('anos finais') ||
        /\bfund(?:amental)?\s*(?:2|ii)\b/.test(combinedClassMeta) ||
        /\b(6|7|8|9)[ºª°]\b/.test(combinedClassMeta) ||
        /\b(6|7|8|9)[ºª°]?\s*(ano|serie)\b/.test(combinedClassMeta));

    if (isMedio) {
      expectedSubjects = [
        'Língua Portuguesa', 'Matemática', 'Biologia', 'Física', 'Química',
        'História', 'Geografia', 'Filosofia', 'Sociologia', 'Educação Física', 'Arte', 'Língua Estrangeira (Inglês)'
      ];
    } else if (isFund2Regular || (isEjaFinaisExplicit && !isEjaIniciaisExplicit && !hasPolivalenteTeacherInClass)) {
      expectedSubjects = [
        'Língua Portuguesa', 'Matemática', 'Ciências', 'História', 'Geografia',
        'Educação Física', 'Arte', 'Língua Estrangeira (Inglês)'
      ];
    } else {
      expectedSubjects = ['Docente / Regência Geral'];
    }
  }

  // Collect assigned components from regent teachers
  const assignedComponentsNorm = new Set<string>();
  regentAssigned.forEach(t => {
    (t.componentes || []).forEach(c => {
      if (c && c.trim()) {
        assignedComponentsNorm.add(c.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim());
      }
    });
  });

  const coveredSubjects: string[] = [];
  const missingSubjects: string[] = [];

  if (regentAssigned.length === 0) {
    missingSubjects.push(...expectedSubjects);
  } else {
    expectedSubjects.forEach(subj => {
      if (
        subj === 'Docente / Regência Geral' ||
        subj === 'Docente / Monitor de Atividade Complementar' ||
        subj === 'Atendimento Educacional Especializado (AEE)'
      ) {
        if (regentAssigned.length > 0) coveredSubjects.push(subj);
        else missingSubjects.push(subj);
      } else {
        if (isSubjectCovered(subj, assignedComponentsNorm)) {
          coveredSubjects.push(subj);
        } else {
          missingSubjects.push(subj);
        }
      }
    });
  }

  let statusType: 'sem_docente' | 'materias_faltando' | 'ok' = 'ok';
  let statusText = 'Quadro docente completo';

  if (regentAssigned.length === 0) {
    statusType = 'sem_docente';
    if (cls.teachersAssigned.length > 0) {
      statusText = `Sem docente regente (apenas ${cls.teachersAssigned.length} Auxiliar/Apoio)`;
    } else {
      statusText = 'Sem docente vinculado (Zerada)';
    }
  } else if (missingSubjects.length > 0) {
    statusType = 'materias_faltando';
    statusText = `Faltam ${missingSubjects.length} matéria(s): ${missingSubjects.join(', ')}`;
  }

  return {
    statusType,
    statusText,
    expectedSubjects,
    coveredSubjects,
    missingSubjects,
    totalExpectedCount: expectedSubjects.length,
    coveredCount: coveredSubjects.length,
    missingCount: missingSubjects.length,
    teachersCount: regentAssigned.length,
    auxiliaryCount,
    schoolName: schName
  };
}

export { getStageRank };

interface ScheduleDay {
  day: string;
  shortDay: string;
  time: string;
}

export function cleanTimeString(rawTime: string): string {
  if (!rawTime) return '';
  const fixed = fixMojibake(rawTime);
  return fixed
    .replace(/^[\-\:\•\s]*/, '')
    .replace(/^feira\s*[\-\:\•]?\s*/i, '')
    .replace(/\bfeira\b/gi, '')
    .replace(/^[\-\:\•\s]*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isConcursado(situacaoFuncional?: string): boolean {
  if (!situacaoFuncional) return true;
  const lower = situacaoFuncional.toLowerCase();
  if (
    lower.includes('temp') ||
    lower.includes('contrat') ||
    lower.includes('seletiv') ||
    lower.includes('clt') ||
    lower.includes('substitut')
  ) {
    return false;
  }
  return true;
}

export function formatComponentsList(componentes: string[]): string {
  if (!componentes || componentes.length === 0) return '--';
  const cleanComps = componentes
    .map(c => c.trim())
    .filter(c => {
      const l = c.toLowerCase();
      return !l.includes('regência geral / polivalente') &&
        !l.includes('regencia geral / polivalente') &&
        !l.includes('regência geral') &&
        !l.includes('regencia geral');
    });

  if (cleanComps.length === 0) return '--';
  return cleanComps.join(', ');
}

export function calculateScheduleStats(diasHorarios?: string) {
  if (!diasHorarios || !diasHorarios.trim()) {
    return { totalMinutesPerWeek: 0, hoursFormatted: '', hoursPerDay: 0, daysCount: 0 };
  }

  const sched = parseSchedule(diasHorarios);
  if (!sched.days || sched.days.length === 0) {
    return { totalMinutesPerWeek: 0, hoursFormatted: '', hoursPerDay: 0, daysCount: 0 };
  }

  const weekdayIndex = (token: string): number => {
    const t = token.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (t.startsWith('dom')) return 0;
    if (t.startsWith('seg')) return 1;
    if (t.startsWith('ter')) return 2;
    if (t.startsWith('qua')) return 3;
    if (t.startsWith('qui')) return 4;
    if (t.startsWith('sex')) return 5;
    if (t.startsWith('sab')) return 6;
    return -1;
  };

  let totalMinutes = 0;
  let daysParsed = 0;

  sched.days.forEach(d => {
    const matches = Array.from(
      d.time.matchAll(/(\d{1,2})(?:[:h](\d{2}))?\s*(?:às|as|à|a|\-|ate|até)\s*(\d{1,2})(?:[:h](\d{2}))?/gi)
    );
    let dayMinutes = 0;
    matches.forEach(m => {
      const h1 = parseInt(m[1], 10);
      const min1 = m[2] ? parseInt(m[2], 10) : 0;
      const h2 = parseInt(m[3], 10);
      const min2 = m[4] ? parseInt(m[4], 10) : 0;
      const startMin = h1 * 60 + min1;
      const endMin = h2 * 60 + min2;
      if (endMin > startMin && h1 <= 23 && h2 <= 23 && min1 < 60 && min2 < 60) {
        dayMinutes += (endMin - startMin);
      }
    });

    if (dayMinutes > 0) {
      let multiplier = 1;
      const spanMatch = d.day.match(/(segunda|seg|ter[cç]a|ter|quarta|qua|quinta|qui|sexta|sex|s[aá]bado|sab|domingo|dom)\s*(?:a|à|ate|até|\-)\s*(segunda|seg|ter[cç]a|ter|quarta|qua|quinta|qui|sexta|sex|s[aá]bado|sab|domingo|dom)/i);
      if (spanMatch) {
        const sIdx = weekdayIndex(spanMatch[1]);
        const eIdx = weekdayIndex(spanMatch[2]);
        if (sIdx >= 0 && eIdx >= sIdx) {
          multiplier = eIdx - sIdx + 1;
        }
      }
      totalMinutes += dayMinutes * multiplier;
      daysParsed += multiplier;
    }
  });

  if (totalMinutes === 0) {
    return { totalMinutesPerWeek: 0, hoursFormatted: '', hoursPerDay: 0, daysCount: 0 };
  }

  const hoursFloat = totalMinutes / 60;
  const hInt = Math.floor(hoursFloat);
  const mRem = totalMinutes % 60;
  const hoursFormatted = mRem > 0 ? `${hInt}h${mRem < 10 ? '0' : ''}${mRem}` : `${hInt}h`;
  const hoursPerDay = daysParsed > 0 ? hoursFloat / daysParsed : 0;

  return { totalMinutesPerWeek: totalMinutes, hoursFormatted, hoursPerDay, daysCount: daysParsed };
}

export function parseSchedule(diasHorarios?: string): { isUniform: boolean; uniformTime?: string; days: ScheduleDay[]; rawText: string } {
  if (!diasHorarios || !diasHorarios.trim()) {
    return { isUniform: false, days: [], rawText: '' };
  }

  const raw = fixMojibake(diasHorarios.trim());
  const parts = raw.split(/\s*[\;\n\|]\s*/).filter(Boolean);

  const days: ScheduleDay[] = [];
  parts.forEach(p => {
    const match = p.match(/^([a-zA-ZáàâãéèêíïóôõöúçÑñ\s\-]+?)\s*[\-\:\•]\s*(.+)$/);
    if (match) {
      const fullDay = match[1].trim();
      let rawTime = match[2].trim();
      
      const cleanTime = cleanTimeString(rawTime);

      let shortDay = fullDay;
      const lowerDay = fullDay.toLowerCase();
      if (lowerDay.includes('segunda')) shortDay = 'Seg';
      else if (lowerDay.includes('terça') || lowerDay.includes('terca')) shortDay = 'Ter';
      else if (lowerDay.includes('quarta')) shortDay = 'Qua';
      else if (lowerDay.includes('quinta')) shortDay = 'Qui';
      else if (lowerDay.includes('sexta')) shortDay = 'Sex';
      else if (lowerDay.includes('sábado') || lowerDay.includes('sabado')) shortDay = 'Sáb';
      else if (lowerDay.includes('domingo')) shortDay = 'Dom';

      days.push({ day: fullDay, shortDay, time: cleanTime });
    } else {
      let cleanP = cleanTimeString(p);
      days.push({ day: 'Dia', shortDay: 'Dia', time: cleanP });
    }
  });

  if (days.length > 0) {
    const firstTime = days[0].time;
    const isUniform = days.every(d => d.time === firstTime);
    return { isUniform, uniformTime: firstTime, days, rawText: raw };
  }

  return { isUniform: false, days: [], rawText: raw };
}

const STAGE_OPTIONS = [
  { id: 'infantil', label: 'Educação Infantil (Creche/Pré)' },
  { id: 'fund1', label: 'Fundamental I (1º ao 5º ano)' },
  { id: 'fund2', label: 'Fundamental II (6º ao 9º ano)' },
  { id: 'medio', label: 'Ensino Médio' },
  { id: 'eja', label: 'EJA (Jovens e Adultos)' },
  { id: 'complementar', label: 'Atividade Complementar' },
  { id: 'aee', label: 'AEE / Atendimento Especial' },
  { id: 'outros', label: 'Outras Turmas' },
];

export const ClassesTab: React.FC<ClassesTabProps> = ({ 
  classes: rawClasses, 
  students: rawStudents, 
  teachers: rawTeachers = [], 
  schoolName: rawSchoolName = 'Escola', 
  year = new Date().getFullYear().toString(),
  headerConfig
}) => {
  const classes = useMemo(() => fixMojibakeDeep(rawClasses), [rawClasses]);
  const students = useMemo(() => fixMojibakeDeep(rawStudents), [rawStudents]);
  const teachers = useMemo(() => fixMojibakeDeep(rawTeachers), [rawTeachers]);
  const schoolName = useMemo(() => fixMojibake(rawSchoolName), [rawSchoolName]);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedShift, setSelectedShift] = useState<string>('all');
  const [teacherDeficitFilter, setTeacherDeficitFilter] = useState<'all' | 'no_teachers' | 'missing_subjects' | 'any_deficit'>('all');
  const [excludedStageIds, setExcludedStageIds] = useState<Set<string>>(() => new Set());
  const [sortOrder, setSortOrder] = useState<'stage' | 'alpha' | 'students' | 'workload'>('stage');
  const [selectedClassForModal, setSelectedClassForModal] = useState<UnifiedClassRecord | null>(null);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [teacherOverrides, setTeacherOverrides] = useState<Record<string, TeacherSituacaoCategory>>(() => getStoredTeacherOverrides());

  const handleOverrideTeacher = (teacherName: string, category: TeacherSituacaoCategory) => {
    const updated = saveTeacherOverride(teacherName, category);
    setTeacherOverrides({ ...updated });
  };

  const toggleStageId = (id: string) => {
    setExcludedStageIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllStages = () => {
    setExcludedStageIds(new Set());
  };

  // 1. Unification / Deduplication Logic
  const unifiedClasses = useMemo(() => {
    const groupsMap = new Map<string, ClassRecord[]>();

    classes.forEach(cls => {
      const cleanCode = (cls.codigoTurma || '').trim();
      const cleanName = cleanTurmaNameForMatch(cls.nomeTurma);
      const cleanSchool = (cls.schoolName || '').trim().toLowerCase();

      // Use code if available (scoped by school if short non-INEP ID), otherwise school + clean name
      const key = cleanCode
        ? (cleanSchool && cleanCode.length <= 4 ? `code:${cleanSchool}|${cleanCode}` : `code:${cleanCode}`)
        : `name:${cleanSchool}|${cleanName}`;

      if (!groupsMap.has(key)) {
        groupsMap.set(key, []);
      }
      groupsMap.get(key)!.push(cls);
    });

    // Map students per class (by code or school + name)
    const studentMatchMap = new Map<string, StudentRecord[]>();
    const addStudentToCodeMap = (school: string, code: string, st: StudentRecord) => {
      if (!code) return;
      const codeKey = school && code.length <= 4 ? `code:${school}|${code}` : `code:${code}`;
      if (!studentMatchMap.has(codeKey)) studentMatchMap.set(codeKey, []);
      studentMatchMap.get(codeKey)!.push(st);
    };

    students.forEach(st => {
      const stSchool = (st.schoolName || '').trim().toLowerCase();
      const stTurmaName = cleanTurmaNameForMatch(st.nomeTurma);
      const stTurmaCode = (st.codigoTurma || '').trim();

      if (stTurmaName) {
        const scopedKey = `name:${stSchool}|${stTurmaName}`;
        if (!studentMatchMap.has(scopedKey)) studentMatchMap.set(scopedKey, []);
        studentMatchMap.get(scopedKey)!.push(st);
      }
      addStudentToCodeMap(stSchool, stTurmaCode, st);

      // Check allTurmas secondary links
      st.allTurmas?.forEach(alt => {
        const altName = cleanTurmaNameForMatch(alt.nomeTurma);
        const altCode = (alt.codigoTurma || '').trim();
        if (altName) {
          const scopedAltKey = `name:${stSchool}|${altName}`;
          if (!studentMatchMap.has(scopedAltKey)) studentMatchMap.set(scopedAltKey, []);
          studentMatchMap.get(scopedAltKey)!.push(st);
        }
        addStudentToCodeMap(stSchool, altCode, st);
      });
    });

    // Build unified records
    const result: UnifiedClassRecord[] = [];

    groupsMap.forEach((rawGroup, groupKey) => {
      const primary = rawGroup[0];

      // Best Name & Code
      const codigoTurma = rawGroup.find(r => r.codigoTurma && r.codigoTurma.trim())?.codigoTurma || primary.codigoTurma || '';
      const nomeTurma = rawGroup.find(r => r.nomeTurma && r.nomeTurma.trim())?.nomeTurma || primary.nomeTurma || 'Turma sem nome';
      const resolvedSchoolName = primary.schoolName || rawGroup.find(r => r.schoolName)?.schoolName || schoolName;

      // Best Etapa
      const etapaEnsino = rawGroup.reduce((best, cur) => {
        const cEt = (cur.etapaEnsino || '').trim();
        return cEt.length > best.length ? cEt : best;
      }, primary.etapaEnsino || 'Não informada');

      const etapaAgregada = rawGroup.find(r => r.etapaAgregada)?.etapaAgregada || primary.etapaAgregada;

      // Best Schedules & Location
      const diasHorarios = rawGroup.find(r => r.diasHorarios && r.diasHorarios.trim().length > 3)?.diasHorarios || primary.diasHorarios;
      const localFuncionamento = rawGroup.find(r => r.localFuncionamento && r.localFuncionamento.trim().length > 3)?.localFuncionamento || primary.localFuncionamento;
      const tipoMediacao = rawGroup.find(r => r.tipoMediacao && r.tipoMediacao.trim().length > 2)?.tipoMediacao || primary.tipoMediacao;
      const formaOrganizacao = rawGroup.find(r => r.formaOrganizacao && r.formaOrganizacao.trim().length > 2)?.formaOrganizacao || primary.formaOrganizacao;
      const tipoTurma = rawGroup.find(r => r.tipoTurma && r.tipoTurma.trim().length > 2)?.tipoTurma || primary.tipoTurma;

      // Types & Complementar Flags
      const normName = nomeTurma.toUpperCase();
      const normEtapa = (etapaEnsino || '').toLowerCase();
      const normTipo = (tipoTurma || '').toLowerCase();
      const isAEE =
        normName.includes('AEE') ||
        normEtapa.includes('especial') ||
        normEtapa.includes('atendimento educacional') ||
        normTipo.includes('aee');
      const isAtividadeComplementar =
        !isAEE &&
        (normName.includes('COMPLEMENTAR') ||
          normEtapa.includes('complementar') ||
          normTipo.includes('complementar') ||
          normName.includes('MAIS EDUCA') ||
          normName.includes('OFICINA'));

      // Compute accurate schedule stats from diasHorarios
      const schedStats = calculateScheduleStats(diasHorarios);

      // Best Workload calculation (prioritize actual calculated schedule hours)
      let cargaHorariaSemanal = '20h';
      if (schedStats.totalMinutesPerWeek > 0) {
        cargaHorariaSemanal = schedStats.hoursFormatted;
      } else {
        const workloads = rawGroup
          .map(r => r.cargaHorariaSemanal || r.cargaHorariaTotal || '')
          .filter(w => w && !isSentinelValue(w));
        if (workloads.length > 0) {
          const validWL = workloads.find(w => parseWorkloadToHours(w) > 0);
          cargaHorariaSemanal = validWL || workloads[0];
        }
      }

      const calcShift = determineShift(diasHorarios, nomeTurma, primary.cargaHorariaTotal || primary.cargaHorariaSemanal);
      const parsedWLHours = parseWorkloadToHours(cargaHorariaSemanal);

      const isTrulyIntegral = !isAtividadeComplementar && !isAEE && (
        schedStats.totalMinutesPerWeek > 0
          ? (schedStats.totalMinutesPerWeek >= 35 * 60 || schedStats.hoursPerDay >= 7)
          : (calcShift === 'Integral' ||
             parsedWLHours >= 35 ||
             (normName.includes('INTEGRAL') && !normName.includes('COMPLEMENTAR')))
      );

      let turno: 'Matutino' | 'Vespertino' | 'Noturno' | 'Integral' | 'Outro' = 'Outro';
      if (isTrulyIntegral) {
        turno = 'Integral';
      } else if (calcShift !== 'Outro' && calcShift !== 'Integral') {
        turno = calcShift;
      } else {
        const scheduleOnlyShift = diasHorarios ? determineShift(diasHorarios) : 'Outro';
        if (scheduleOnlyShift !== 'Outro' && scheduleOnlyShift !== 'Integral') {
          turno = scheduleOnlyShift;
        } else {
          const foundShift = rawGroup.find(r => r.turno && ['Matutino', 'Vespertino', 'Noturno'].includes(r.turno))?.turno;
          if (foundShift && foundShift !== 'Outro') {
            turno = foundShift;
          } else {
            turno = 'Matutino';
          }
        }
      }

      const metaForEja = `${normName} ${(etapaEnsino || '').toUpperCase()} ${(etapaAgregada || '').toUpperCase()} ${(tipoTurma || '').toUpperCase()}`;
      const isEJA =
        !isAEE &&
        !isAtividadeComplementar &&
        (metaForEja.includes('EJA') ||
          metaForEja.includes('JOVENS') ||
          metaForEja.includes('ADULTOS') ||
          metaForEja.includes('SUPLETIVO'));

      // Deduplicated Enrolled Students (scoped by code or school+name)
      const cleanSchoolKey = (primary.schoolName || resolvedSchoolName || '').trim().toLowerCase();
      const cleanNameKey = cleanTurmaNameForMatch(nomeTurma);
      const codeLookupKey = codigoTurma
        ? (cleanSchoolKey && codigoTurma.length <= 4 ? `code:${cleanSchoolKey}|${codigoTurma}` : `code:${codigoTurma}`)
        : '';
      const studentCandidates = [
        ...(codeLookupKey ? studentMatchMap.get(codeLookupKey) || [] : []),
        ...(studentMatchMap.get(`name:${cleanSchoolKey}|${cleanNameKey}`) || [])
      ];
      const uniqueStudentsMap = new Map<string, StudentRecord>();
      studentCandidates.forEach(s => {
        const sKey = getStudentDedupKey(s);
        if (!uniqueStudentsMap.has(sKey)) {
          uniqueStudentsMap.set(sKey, { ...s });
        } else {
          const existing = uniqueStudentsMap.get(sKey)!;
          if (isSentinelValue(existing.sexo) && !isSentinelValue(s.sexo)) {
            existing.sexo = s.sexo;
          }
          if (s.transporteEscolar) existing.transporteEscolar = true;
          if (isSentinelValue(existing.zonaResidencia) && !isSentinelValue(s.zonaResidencia)) existing.zonaResidencia = s.zonaResidencia;
          if (isSentinelValue(existing.localizacaoDiferenciada) && !isSentinelValue(s.localizacaoDiferenciada)) existing.localizacaoDiferenciada = s.localizacaoDiferenciada;
          if (isSentinelValue(existing.identificacaoUnica) && !isSentinelValue(s.identificacaoUnica)) existing.identificacaoUnica = s.identificacaoUnica;
          if (isSentinelValue(existing.tipoAEE) && !isSentinelValue(s.tipoAEE)) existing.tipoAEE = s.tipoAEE;
          if (s.hasAEE) existing.hasAEE = true;
          if (!existing.deficiencias || existing.deficiencias.length === 0) existing.deficiencias = s.deficiencias || [];
          if (isSentinelValue(existing.deficienciasRaw) && !isSentinelValue(s.deficienciasRaw)) existing.deficienciasRaw = s.deficienciasRaw;
          if (!existing.transtornos || existing.transtornos.length === 0) existing.transtornos = s.transtornos || [];
          if (isSentinelValue(existing.transtornosRaw) && !isSentinelValue(s.transtornosRaw)) existing.transtornosRaw = s.transtornosRaw;
          if (isSentinelValue(existing.poderPublicoResponsavel) && !isSentinelValue(s.poderPublicoResponsavel)) existing.poderPublicoResponsavel = s.poderPublicoResponsavel;
          if (isSentinelValue(existing.tipoVeiculoTransporte) && !isSentinelValue(s.tipoVeiculoTransporte)) existing.tipoVeiculoTransporte = s.tipoVeiculoTransporte;
        }
      });
      const studentsEnrolled = Array.from(uniqueStudentsMap.values())
        .sort((a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR'));

      const hasComplementar = !isAtividadeComplementar && !isTrulyIntegral && (
        studentsEnrolled.some(st =>
          st.isIntegral ||
          (st.allTurmas && st.allTurmas.some(t => (t.nomeTurma || '').toLowerCase().includes('complementar')))
        )
      );

      // Deduplicated Assigned Teachers using unified matcher (handles turmaCompPairs, codes, and school scope)
      const matchedProfs = matchTeachersToClass(
        {
          ...primary,
          codigoTurma,
          nomeTurma,
          etapaEnsino,
          etapaAgregada,
          tipoTurma,
          schoolName: primary.schoolName || rawGroup.find(r => r.schoolName)?.schoolName
        },
        teachers
      );

      const teachersAssigned = matchedProfs.allProfessionals
        .map(item => ({
          teacher: {
            ...item.teacher,
            funcao: item.funcao || item.teacher.funcao
          },
          componentes: item.componentes
        }))
        .sort((a, b) => (a.teacher.nome || '').localeCompare(b.teacher.nome || '', 'pt-BR'));

      const cargaHorariaTotal = rawGroup.find(r => r.cargaHorariaTotal)?.cargaHorariaTotal;

      result.push({
        id: `${resolvedSchoolName || ''}::${codigoTurma || groupKey}::${nomeTurma}`,
        codigoTurma,
        nomeTurma,
        etapaEnsino,
        etapaAgregada,
        tipoMediacao,
        tipoTurma,
        cargaHorariaSemanal,
        cargaHorariaTotal,
        formaOrganizacao,
        localFuncionamento,
        diasHorarios,
        turno,
        isIntegral: isTrulyIntegral,
        isComplementar: isAtividadeComplementar,
        hasComplementar,
        isAEE,
        isEJA,
        rawRecordsCount: rawGroup.length,
        studentsEnrolled,
        teachersAssigned,
        schoolName: resolvedSchoolName
      });
    });

    return result;
  }, [classes, students, teachers, schoolName]);

  const getClassStageBucket = (cls: UnifiedClassRecord): string => {
    const rank = getStageRank(cls);
    if (rank === 1 || rank === 2) return 'infantil';
    if (rank === 3) return 'fund1';
    if (rank === 4) return 'fund2';
    if (rank === 4.5) return 'medio';
    if (rank === 5) return 'eja';
    if (rank === 6) return 'complementar';
    if (rank === 7) return 'aee';
    return 'outros';
  };

  const activeStageOptions = useMemo(() => {
    const presentBuckets = new Set(unifiedClasses.map(getClassStageBucket));
    return STAGE_OPTIONS.filter(opt => {
      if (opt.id === 'medio' || opt.id === 'outros') {
        return presentBuckets.has(opt.id);
      }
      return true;
    });
  }, [unifiedClasses]);

  const selectedStageCount = activeStageOptions.filter(opt => !excludedStageIds.has(opt.id)).length;

  // 2. Filter & Sort Unified Classes
  const filteredClasses = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return unifiedClasses.filter(cls => {
      // Search filter (matches turma name, code, stage, school, or teacher names)
      const matchesSearch =
        !q ||
        cls.nomeTurma.toLowerCase().includes(q) ||
        cls.codigoTurma.toLowerCase().includes(q) ||
        cls.etapaEnsino.toLowerCase().includes(q) ||
        (cls.schoolName || '').toLowerCase().includes(q) ||
        cls.teachersAssigned.some(t => (t.teacher.nome || '').toLowerCase().includes(q));

      if (!matchesSearch) return false;

      // Filter classes by teacher deficit
      if (teacherDeficitFilter !== 'all') {
        const defInfo = getClassDeficitInfo(cls, schoolName);
        if (teacherDeficitFilter === 'no_teachers' && defInfo.statusType !== 'sem_docente') {
          return false;
        }
        if (teacherDeficitFilter === 'missing_subjects' && defInfo.statusType !== 'materias_faltando') {
          return false;
        }
        if (teacherDeficitFilter === 'any_deficit' && defInfo.statusType === 'ok') {
          return false;
        }
      }

      // Shift filter
      if (selectedShift !== 'all') {
        if (selectedShift === 'Integral' && !cls.isIntegral) return false;
        if (selectedShift !== 'Integral' && cls.turno !== selectedShift) return false;
      }

      // Stage filter (Multi-select via excludedStageIds)
      if (excludedStageIds.size > 0) {
        const bucket = getClassStageBucket(cls);
        if (excludedStageIds.has(bucket)) return false;
      }

      return true;
    }).sort((a, b) => {
      if (sortOrder === 'stage') {
        const rankA = getStageRank(a);
        const rankB = getStageRank(b);
        if (rankA !== rankB) return rankA - rankB;
        return a.nomeTurma.localeCompare(b.nomeTurma, 'pt-BR', { numeric: true });
      } else if (sortOrder === 'alpha') {
        return a.nomeTurma.localeCompare(b.nomeTurma, 'pt-BR', { numeric: true });
      } else if (sortOrder === 'students') {
        return b.studentsEnrolled.length - a.studentsEnrolled.length;
      } else if (sortOrder === 'workload') {
        return parseWorkloadToHours(b.cargaHorariaSemanal) - parseWorkloadToHours(a.cargaHorariaSemanal);
      }
      return 0;
    });
  }, [unifiedClasses, searchTerm, selectedShift, teacherDeficitFilter, excludedStageIds, sortOrder, schoolName]);

  // Executive KPI Totals
  const totalClassesCount = unifiedClasses.length;

  const deficitStats = useMemo(() => {
    let noTeachers = 0;
    let missingSubjects = 0;
    unifiedClasses.forEach(c => {
      const def = getClassDeficitInfo(c, schoolName);
      if (def.statusType === 'sem_docente') noTeachers++;
      else if (def.statusType === 'materias_faltando') missingSubjects++;
    });
    return {
      noTeachers,
      missingSubjects,
      anyDeficit: noTeachers + missingSubjects
    };
  }, [unifiedClasses, schoolName]);

  const noTeachersCount = deficitStats.noTeachers;
  const missingSubjectsCount = deficitStats.missingSubjects;

  const totalEnrolledStudents = useMemo(() => {
    if (unifiedClasses.length === 0) return students.length;
    const uniqueSt = new Set<string>();
    unifiedClasses.forEach(c => c.studentsEnrolled.forEach(s => uniqueSt.add(getStudentDedupKey(s, true))));
    return uniqueSt.size;
  }, [unifiedClasses, students]);

  const pdfFontName = headerConfig?.fontFamily === 'times' ? 'times' : headerConfig?.fontFamily === 'courier' ? 'courier' : 'helvetica';
  const pdfOrgLine = [headerConfig?.line2, headerConfig?.line3].filter(Boolean).join(' · ').trim();
  const resolvePdfSchoolTitle = (fallbackName: string) => (headerConfig?.line5 || '').trim() || fallbackName;
  const resolvePdfFooter = (defaultFooter: string, pageIndex: number, totalPages: number) => {
    const customFooter = (headerConfig?.footerText || '').trim();
    return customFooter
      ? `${customFooter}  |  Página ${pageIndex} de ${totalPages}`
      : `${defaultFooter} - Página ${pageIndex} de ${totalPages}`;
  };

  // Exports
  const handleExportXLSX = () => {
    const wb = XLSX.utils.book_new();
    const usedSheetNames = new Set<string>(['Defasagem Docente', 'Turmas (Consolidado)']);

    // Group by school
    const schoolGroupsMap = new Map<string, UnifiedClassRecord[]>();
    filteredClasses.forEach(c => {
      const sName = c.schoolName || schoolName;
      if (!schoolGroupsMap.has(sName)) schoolGroupsMap.set(sName, []);
      schoolGroupsMap.get(sName)!.push(c);
    });

    // 1. Deficit Sheet (Consolidated)
    const deficitData = filteredClasses
      .map(cls => {
        const def = getClassDeficitInfo(cls, schoolName);
        return { cls, def };
      })
      .filter(item => item.def.statusType !== 'ok')
      .map((item, idx) => ({
        '#': idx + 1,
        'Escola': item.def.schoolName,
        'Código INEP / Censo': item.cls.codigoTurma || '-',
        'Nome da Turma': item.cls.nomeTurma,
        'Etapa de Ensino': cleanMeaningfulText(item.cls.etapaEnsino) || '-',
        'Turno': item.cls.turno,
        'Alunos Matriculados': item.cls.studentsEnrolled.length,
        'Situação Docente': item.def.statusText,
        'Matérias Atendidas': item.def.coveredSubjects.join(', ') || 'Nenhuma',
        'Matérias Faltando (Sem Professor)': item.def.missingSubjects.join(', ') || 'Nenhuma',
        'Docentes Alocados': item.cls.teachersAssigned.map(t => `${t.teacher.nome} (${formatTeacherComponentes(t.componentes, t.teacher.funcao)})`).join('; ') || 'Nenhum'
      }));

    if (deficitData.length > 0) {
      const wsDeficit = XLSX.utils.json_to_sheet(deficitData);
      XLSX.utils.book_append_sheet(wb, wsDeficit, 'Defasagem Docente');
    }

    // 2. All Classes Sheet (Consolidated)
    const allData = filteredClasses.map((cls, idx) => {
      const def = getClassDeficitInfo(cls, schoolName);
      return {
        '#': idx + 1,
        'Escola': def.schoolName,
        'Código INEP / Censo': cls.codigoTurma || '-',
        'Nome da Turma': cls.nomeTurma,
        'Etapa de Ensino': cleanMeaningfulText(cls.etapaEnsino) || '-',
        'Turno': cls.turno,
        'Alunos Matriculados': cls.studentsEnrolled.length,
        'Docentes Regentes': def.teachersCount,
        'Auxiliares / Apoio': def.auxiliaryCount,
        'Status Docência': def.statusText,
        'Matérias Sem Professor': def.missingSubjects.join(', ') || 'Nenhuma',
        'Carga Horária Semanal': cls.cargaHorariaSemanal,
        'Dias e Horários': cls.diasHorarios || '-',
        'Local de Funcionamento': cls.localFuncionamento || '-'
      };
    });

    const wsAll = XLSX.utils.json_to_sheet(allData);
    XLSX.utils.book_append_sheet(wb, wsAll, 'Turmas (Consolidado)');

    // 3. Per-School Sheets if multiple schools present (deduplicating sheet names <= 31 chars)
    if (schoolGroupsMap.size > 1) {
      schoolGroupsMap.forEach((schClasses, schName) => {
        const baseClean = (schName || 'Escola').replace(/[\*\?\/\\\[\]\:]/g, '').trim() || 'Escola';
        let candidate = baseClean.substring(0, 31);
        let suffix = 2;
        while (usedSheetNames.has(candidate)) {
          const tag = `_${suffix++}`;
          candidate = `${baseClean.substring(0, 31 - tag.length)}${tag}`;
        }
        usedSheetNames.add(candidate);

        const schData = schClasses.map((cls, idx) => {
          const def = getClassDeficitInfo(cls, schName);
          return {
            '#': idx + 1,
            'Código INEP': cls.codigoTurma || '-',
            'Nome da Turma': cls.nomeTurma,
            'Etapa': cleanMeaningfulText(cls.etapaEnsino) || '-',
            'Turno': cls.turno,
            'Alunos': cls.studentsEnrolled.length,
            'Status Docência': def.statusText,
            'Matérias Faltando': def.missingSubjects.join(', ') || 'Nenhuma',
            'Docentes Alocados': cls.teachersAssigned.map(t => `${t.teacher.nome} (${formatTeacherComponentes(t.componentes, t.teacher.funcao)})`).join('; ') || 'Nenhum'
          };
        });
        const wsSch = XLSX.utils.json_to_sheet(schData);
        XLSX.utils.book_append_sheet(wb, wsSch, candidate);
      });
    }

    XLSX.writeFile(wb, `relatorio_turmas_docência_${schoolName.toLowerCase().replace(/\s+/g, '_')}_${year}.xlsx`);
    setShowExportMenu(false);
  };

  // Export Dedicated Teacher Deficit Report (PDF)
  const handleExportTeacherDeficitPDF = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const displaySchool = resolvePdfSchoolTitle(schoolName);

    const deficitClasses = filteredClasses.filter(c => getClassDeficitInfo(c, schoolName).statusType !== 'ok');
    const targetList = deficitClasses.length > 0 ? deficitClasses : filteredClasses;

    // Header Banner
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, 297, 26, 'F');

    if (pdfOrgLine) {
      doc.setFontSize(7.5);
      doc.setTextColor(148, 163, 184);
      doc.setFont(pdfFontName, 'bold');
      doc.text(pdfOrgLine.toUpperCase(), 14, 7.5);
    }

    doc.setFontSize(13);
    doc.setTextColor(255, 255, 255);
    doc.setFont(pdfFontName, 'bold');
    doc.text('RELATÓRIO DETALHADO DE DEFASAGEM E QUADRO DOCENTE', 14, pdfOrgLine ? 14 : 12);

    doc.setFontSize(8.5);
    doc.setFont(pdfFontName, 'normal');
    doc.setTextColor(203, 213, 225);
    doc.text(`${displaySchool}  |  Ano Letivo: ${year}  |  Emissão: ${new Date().toLocaleDateString('pt-BR')}`, 14, pdfOrgLine ? 20.5 : 19);

    // Summary Box
    doc.setFillColor(241, 245, 249);
    doc.roundedRect(14, 28, 269, 20, 2, 2, 'F');

    const totalAnalised = filteredClasses.length;
    const countZeradas = filteredClasses.filter(c => getClassDeficitInfo(c, schoolName).statusType === 'sem_docente').length;
    const countMateriasFaltando = filteredClasses.filter(c => getClassDeficitInfo(c, schoolName).statusType === 'materias_faltando').length;
    const totalMissingSubjects = filteredClasses.reduce((sum, c) => sum + getClassDeficitInfo(c, schoolName).missingCount, 0);
    const affectedStudents = filteredClasses
      .filter(c => getClassDeficitInfo(c, schoolName).statusType !== 'ok')
      .reduce((sum, c) => sum + c.studentsEnrolled.length, 0);

    doc.setFontSize(8.5);
    doc.setTextColor(180, 83, 9);
    doc.setFont(pdfFontName, 'bold');
    doc.text('DIAGNÓSTICO CONSOLIDADO DE DEFASAGEM E DISCIPLINAS SEM PROFESSOR:', 18, 34);

    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    doc.setFont(pdfFontName, 'normal');
    doc.text(`• Total de Turmas Analisadas: ${totalAnalised}   |   • Turmas 100% Sem Docente (Zeradas): ${countZeradas}   |   • Turmas com Matérias Faltando: ${countMateriasFaltando}`, 18, 39);
    doc.text(`• Total de Matérias/Disciplinas Sem Professor: ${totalMissingSubjects}   |   • Alunos Afetados na Seleção: ${affectedStudents} alunos`, 18, 44);

    // Section 1: Consolidated Table across selection
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.setFont(pdfFontName, 'bold');
    doc.text('1. QUADRO CONSOLIDADO GERAL DA SELEÇÃO / REDE', 14, 53);

    const consolidatedTableRows = targetList.map((cls, i) => {
      const def = getClassDeficitInfo(cls, schoolName);
      const statusLabel = def.statusType === 'sem_docente' 
        ? 'ZERADA (Sem Docente)' 
        : def.statusType === 'materias_faltando'
        ? `Incompleta (${def.missingCount} mat. faltam)`
        : 'Completa';
      
      const missingStr = def.missingSubjects.length > 0 ? def.missingSubjects.join(', ') : 'Nenhuma';
      const teachersStr = cls.teachersAssigned.length > 0 
        ? cls.teachersAssigned.map(t => `${t.teacher.nome} (${formatTeacherComponentes(t.componentes, t.teacher.funcao)})`).join('; ')
        : 'Nenhum professor vinculado';
      const etapaLimpa = cleanMeaningfulText(cls.etapaEnsino) || 'Não informada';

      return [
        (i + 1).toString(),
        def.schoolName,
        cls.codigoTurma || '-',
        cls.nomeTurma,
        `${etapaLimpa} (${cls.turno})`,
        `${cls.studentsEnrolled.length} aluno(s)`,
        statusLabel,
        missingStr,
        teachersStr
      ];
    });

    autoTable(doc, {
      startY: 56,
      head: [['#', 'Escola', 'INEP', 'Turma', 'Etapa & Turno', 'Alunos', 'Situação Docente', 'Matérias Faltando (Sem Professor)', 'Professores Alocados']],
      body: consolidatedTableRows.length > 0 ? consolidatedTableRows : [['-', '-', '-', 'Nenhuma turma com defasagem encontrada', '-', '-', '-', '-', '-']],
      theme: 'grid',
      styles: { fontSize: 7, cellPadding: 1.8, overflow: 'linebreak', font: pdfFontName },
      headStyles: { fillColor: [180, 83, 9], textColor: [255, 255, 255], fontSize: 7.5, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [254, 252, 232] },
      columnStyles: {
        0: { cellWidth: 7, halign: 'center' },
        1: { cellWidth: 38, fontStyle: 'bold' },
        2: { cellWidth: 20 },
        3: { cellWidth: 32, fontStyle: 'bold' },
        4: { cellWidth: 34 },
        5: { cellWidth: 20, halign: 'center' },
        6: { cellWidth: 28, fontStyle: 'bold' },
        7: { cellWidth: 42, fontStyle: 'bold' },
        8: { cellWidth: 48 }
      },
      margin: { left: 14, right: 14 }
    });

    // Section 2: Grouped by School tables (If multiple schools present)
    const schoolGroupsMap = new Map<string, UnifiedClassRecord[]>();
    targetList.forEach(cls => {
      const sName = cls.schoolName || schoolName;
      if (!schoolGroupsMap.has(sName)) schoolGroupsMap.set(sName, []);
      schoolGroupsMap.get(sName)!.push(cls);
    });

    if (schoolGroupsMap.size > 1) {
      schoolGroupsMap.forEach((schClasses, schName) => {
        doc.addPage();

        doc.setFillColor(15, 23, 42);
        doc.rect(0, 0, 297, 18, 'F');

        doc.setFontSize(11);
        doc.setTextColor(255, 255, 255);
        doc.setFont(pdfFontName, 'bold');
        doc.text(`DETALHAMENTO POR ESCOLA: ${schName.toUpperCase()}`, 14, 11);

        const schZeradas = schClasses.filter(c => getClassDeficitInfo(c, schName).statusType === 'sem_docente').length;
        const schMissingMat = schClasses.filter(c => getClassDeficitInfo(c, schName).statusType === 'materias_faltando').length;
        const schTotalMissingMat = schClasses.reduce((sum, c) => sum + getClassDeficitInfo(c, schName).missingCount, 0);

        doc.setFontSize(8);
        doc.setTextColor(203, 213, 225);
        doc.setFont(pdfFontName, 'normal');
        doc.text(`Turmas nesta unidade: ${schClasses.length}   |   Zeradas: ${schZeradas}   |   Com matérias faltando: ${schMissingMat}   |   Total matérias sem prof: ${schTotalMissingMat}`, 14, 16);

        const schoolRows = schClasses.map((cls, i) => {
          const def = getClassDeficitInfo(cls, schName);
          const statusLabel = def.statusType === 'sem_docente' 
            ? 'ZERADA (Sem Docente)' 
            : def.statusType === 'materias_faltando'
            ? `Incompleta (${def.missingCount} mat. faltam)`
            : 'Completa';

          const missingStr = def.missingSubjects.length > 0 ? def.missingSubjects.join(', ') : 'Nenhuma';
          const teachersStr = cls.teachersAssigned.length > 0 
            ? cls.teachersAssigned.map(t => `${t.teacher.nome} (${formatTeacherComponentes(t.componentes, t.teacher.funcao)})`).join('; ')
            : 'Nenhum professor vinculado';
          const etapaLimpa = cleanMeaningfulText(cls.etapaEnsino) || 'Não informada';

          return [
            (i + 1).toString(),
            cls.codigoTurma || '-',
            cls.nomeTurma,
            `${etapaLimpa} (${cls.turno})`,
            `${cls.studentsEnrolled.length} aluno(s)`,
            statusLabel,
            missingStr,
            teachersStr
          ];
        });

        autoTable(doc, {
          startY: 22,
          head: [['#', 'INEP', 'Turma', 'Etapa & Turno', 'Alunos', 'Situação Docente', 'Matérias Faltando (Sem Professor)', 'Professores Alocados']],
          body: schoolRows,
          theme: 'grid',
          styles: { fontSize: 7, cellPadding: 1.8, overflow: 'linebreak', font: pdfFontName },
          headStyles: { fillColor: [30, 58, 138], textColor: [255, 255, 255], fontSize: 7.5, fontStyle: 'bold' },
          alternateRowStyles: { fillColor: [248, 250, 252] },
          columnStyles: {
            0: { cellWidth: 8, halign: 'center' },
            1: { cellWidth: 22 },
            2: { cellWidth: 42, fontStyle: 'bold' },
            3: { cellWidth: 45 },
            4: { cellWidth: 22, halign: 'center' },
            5: { cellWidth: 32, fontStyle: 'bold' },
            6: { cellWidth: 48, fontStyle: 'bold' },
            7: { cellWidth: 50 }
          },
          margin: { left: 14, right: 14 }
        });
      });
    }

    const totalPages = (doc as any).internal.getNumberOfPages();
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      doc.setFontSize(8);
      doc.setFont(pdfFontName, 'normal');
      doc.setTextColor(148, 163, 184);
      doc.text(resolvePdfFooter(`Relatório de Defasagem de Docentes - ${displaySchool} (${year})`, i, totalPages), 14, 200);
    }

    doc.save(`relatorio_defasagem_docentes_${schoolName.toLowerCase().replace(/\s+/g, '_')}_${year}.pdf`);
    setShowExportMenu(false);
  };

  const handleExportLandscapePDF = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const displaySchool = resolvePdfSchoolTitle(schoolName);

    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, 297, 26, 'F');

    if (pdfOrgLine) {
      doc.setFontSize(7.5);
      doc.setTextColor(148, 163, 184);
      doc.setFont(pdfFontName, 'bold');
      doc.text(pdfOrgLine.toUpperCase(), 14, 7.5);
    }

    doc.setFontSize(14);
    doc.setTextColor(255, 255, 255);
    doc.setFont(pdfFontName, 'bold');
    doc.text('QUADRO DE TURMAS E CAPACIDADE OPERACIONAL', 14, pdfOrgLine ? 14 : 12);

    doc.setFontSize(9);
    doc.setFont(pdfFontName, 'normal');
    doc.setTextColor(203, 213, 225);
    doc.text(`${displaySchool}  |  Ano Letivo: ${year}  |  Emissão: ${new Date().toLocaleDateString('pt-BR')}`, 14, pdfOrgLine ? 20.5 : 19);

    // Summary / Indicators Box
    doc.setFillColor(241, 245, 249);
    doc.roundedRect(14, 28, 269, 18, 2, 2, 'F');

    const totalTurmas = filteredClasses.length;
    const totalAlunos = filteredClasses.reduce((sum, c) => sum + c.studentsEnrolled.length, 0);
    const avgAlunos = totalTurmas > 0 ? (totalAlunos / totalTurmas).toFixed(1) : '0';
    const matutinoCount = filteredClasses.filter(c => c.turno === 'Matutino').length;
    const vespertinoCount = filteredClasses.filter(c => c.turno === 'Vespertino').length;
    const noturnoCount = filteredClasses.filter(c => c.turno === 'Noturno').length;
    const integralCount = filteredClasses.filter(c => c.isIntegral || c.turno === 'Integral').length;
    const aeeCount = filteredClasses.filter(c => c.isAEE).length;
    const compCount = filteredClasses.filter(c => c.isComplementar).length;

    doc.setFontSize(8.5);
    doc.setTextColor(30, 58, 138);
    doc.setFont(pdfFontName, 'bold');
    doc.text('INDICADORES SINTÉTICOS DA ESCOLA / REDE:', 18, 34);

    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    doc.setFont(pdfFontName, 'normal');
    doc.text(`• Total de Turmas: ${totalTurmas}   |   • Total de Alunos Matriculados: ${totalAlunos}   |   • Média por Turma: ${avgAlunos} alunos`, 18, 39);
    doc.text(`• Distribuição de Turnos: Matutino (${matutinoCount}) | Vespertino (${vespertinoCount}) | Noturno (${noturnoCount}) | Integral (${integralCount})   |   • Ativ. Comp. / AEE: ${compCount + aeeCount}`, 18, 44);

    const tableData = filteredClasses.map((cls, i) => [
      (i + 1).toString(),
      cls.schoolName || schoolName,
      cls.codigoTurma || '-',
      cls.nomeTurma,
      cleanMeaningfulText(cls.etapaEnsino),
      cls.turno,
      cls.cargaHorariaSemanal,
      `${cls.studentsEnrolled.length} aluno(s)`,
      cls.diasHorarios || '-'
    ]);

    autoTable(doc, {
      startY: 50,
      head: [['#', 'Escola', 'Código INEP', 'Nome da Turma', 'Etapa de Ensino', 'Turno', 'Carga Horária', 'Alunos Matriculados', 'Dias e Horários de Funcionamento']],
      body: tableData,
      theme: 'grid',
      styles: {
        fontSize: 7,
        cellPadding: 1.8,
        overflow: 'linebreak',
        font: pdfFontName
      },
      headStyles: {
        fillColor: [30, 58, 138],
        textColor: [255, 255, 255],
        fontSize: 7.5,
        fontStyle: 'bold',
        halign: 'left'
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252]
      },
      columnStyles: {
        0: { cellWidth: 7, halign: 'center' },
        1: { cellWidth: 32, fontStyle: 'bold' },
        2: { cellWidth: 22 },
        3: { cellWidth: 38, fontStyle: 'bold' },
        4: { cellWidth: 40 },
        5: { cellWidth: 22 },
        6: { cellWidth: 24 },
        7: { cellWidth: 26, halign: 'center' },
        8: { cellWidth: 58 }
      },
      margin: { left: 14, right: 14 }
    });

    // Per-School tables if multiple schools present
    const schoolGroupsMap = new Map<string, UnifiedClassRecord[]>();
    filteredClasses.forEach(c => {
      const sName = c.schoolName || schoolName;
      if (!schoolGroupsMap.has(sName)) schoolGroupsMap.set(sName, []);
      schoolGroupsMap.get(sName)!.push(c);
    });

    if (schoolGroupsMap.size > 1) {
      schoolGroupsMap.forEach((schClasses, schName) => {
        doc.addPage();

        doc.setFillColor(15, 23, 42);
        doc.rect(0, 0, 297, 18, 'F');

        doc.setFontSize(11);
        doc.setTextColor(255, 255, 255);
        doc.setFont(pdfFontName, 'bold');
        doc.text(`QUADRO DA UNIDADE: ${schName.toUpperCase()}`, 14, 11);

        doc.setFontSize(8);
        doc.setTextColor(203, 213, 225);
        doc.setFont(pdfFontName, 'normal');
        doc.text(`Total de turmas nesta unidade: ${schClasses.length}   |   Total de alunos: ${schClasses.reduce((s, c) => s + c.studentsEnrolled.length, 0)}`, 14, 16);

        const schRows = schClasses.map((cls, i) => [
          (i + 1).toString(),
          cls.codigoTurma || '-',
          cls.nomeTurma,
          cleanMeaningfulText(cls.etapaEnsino),
          cls.turno,
          cls.cargaHorariaSemanal,
          `${cls.studentsEnrolled.length} aluno(s)`,
          cls.diasHorarios || '-'
        ]);

        autoTable(doc, {
          startY: 22,
          head: [['#', 'Código INEP', 'Nome da Turma', 'Etapa de Ensino', 'Turno', 'Carga Horária', 'Alunos Matriculados', 'Dias e Horários']],
          body: schRows,
          theme: 'grid',
          styles: { fontSize: 7, cellPadding: 1.8, overflow: 'linebreak', font: pdfFontName },
          headStyles: { fillColor: [30, 58, 138], textColor: [255, 255, 255], fontSize: 7.5, fontStyle: 'bold' },
          alternateRowStyles: { fillColor: [248, 250, 252] },
          columnStyles: {
            0: { cellWidth: 8, halign: 'center' },
            1: { cellWidth: 26 },
            2: { cellWidth: 46, fontStyle: 'bold' },
            3: { cellWidth: 48 },
            4: { cellWidth: 26 },
            5: { cellWidth: 28 },
            6: { cellWidth: 31, halign: 'center' },
            7: { cellWidth: 56 }
          },
          margin: { left: 14, right: 14 }
        });
      });
    }

    const totalPages = (doc as any).internal.getNumberOfPages();
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      doc.setFontSize(8);
      doc.setFont(pdfFontName, 'normal');
      doc.setTextColor(148, 163, 184);
      doc.text(resolvePdfFooter(`Relatório de Turmas - ${displaySchool} (${year})`, i, totalPages), 14, 200);
    }

    doc.save(`relatorio_turmas_${schoolName.toLowerCase().replace(/\s+/g, '_')}_${year}.pdf`);
    setShowExportMenu(false);
  };

  const formatScheduleCompact = (diasHorarios?: string) => {
    if (!diasHorarios || !diasHorarios.trim()) return 'Não informado';
    const sched = parseSchedule(diasHorarios);
    if (!sched.days || sched.days.length === 0) return diasHorarios;
    if (sched.isUniform) {
      const dayNames = sched.days.map(d => d.shortDay).join(', ');
      return `${dayNames} (${sched.uniformTime})`;
    }
    return sched.days.map(d => `${d.shortDay}: ${d.time}`).join(' | ');
  };

  const renderSingleClassPDFContent = (doc: jsPDF, cls: UnifiedClassRecord, schName: string, yr: string) => {
    const classSchoolHeader = cls.schoolName && !cls.schoolName.toUpperCase().startsWith('REDE MUNICIPAL')
      ? cls.schoolName
      : resolvePdfSchoolTitle(schName);

    // Header Banner
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, 210, 24, 'F');

    if (pdfOrgLine) {
      doc.setFontSize(7.5);
      doc.setTextColor(148, 163, 184);
      doc.setFont(pdfFontName, 'bold');
      doc.text(pdfOrgLine.toUpperCase(), 14, 7);
    }

    doc.setFontSize(13);
    doc.setTextColor(255, 255, 255);
    doc.setFont(pdfFontName, 'bold');
    doc.text('FICHA DA TURMA', 14, pdfOrgLine ? 13 : 12);

    doc.setFontSize(8.5);
    doc.setFont(pdfFontName, 'normal');
    doc.setTextColor(203, 213, 225);
    doc.text(`${classSchoolHeader}  |  Ano Letivo: ${yr}  |  Emissão: ${new Date().toLocaleDateString('pt-BR')}`, 14, 19.5);

    // Class Name & Subtitle
    doc.setFontSize(14);
    doc.setTextColor(15, 23, 42);
    doc.setFont(pdfFontName, 'bold');
    doc.text(cls.nomeTurma, 14, 33);

    doc.setFontSize(9);
    doc.setFont(pdfFontName, 'normal');
    doc.setTextColor(71, 85, 105);
    const displayEtapa = cleanMeaningfulText(cls.etapaEnsino);
    doc.text(`Código Censo: ${cls.codigoTurma || 'Não informado'}${displayEtapa ? `  |  Etapa: ${displayEtapa}` : ''}`, 14, 39);

    // Summary Box
    const schedText = formatScheduleCompact(cls.diasHorarios);
    const locText = cls.localFuncionamento && !isSentinelValue(cls.localFuncionamento) ? `   |   • Local: ${cls.localFuncionamento}` : '';

    doc.setFillColor(241, 245, 249);
    doc.roundedRect(14, 43, 182, 25, 2, 2, 'F');

    doc.setFontSize(8.5);
    doc.setTextColor(30, 58, 138);
    doc.setFont(pdfFontName, 'bold');
    doc.text(`• Turno: ${cls.turno}   |   • Carga Horária: ${cls.cargaHorariaSemanal}   |   • Alunos Matriculados: ${cls.studentsEnrolled.length}`, 18, 49);

    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    doc.setFont(pdfFontName, 'normal');

    const schedLines = doc.splitTextToSize(`• Funcionamento: ${schedText}${locText}`, 174);
    doc.text(schedLines, 18, 55);

    let currentY = 73;

    // Table 1: Teachers List (Split into 3 Blocks: Concursados, Temporários, Não Informados)
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.setFont(pdfFontName, 'bold');
    doc.text('1. CORPO DOCENTE E DISCIPLINAS MINISTRADAS', 14, currentY);

    const concursadosPDF = cls.teachersAssigned
      .filter(t => getTeacherSituacaoCategory(t.teacher, teacherOverrides) === 'concursado')
      .sort((a, b) => a.teacher.nome.localeCompare(b.teacher.nome, 'pt-BR'));

    const temporariosPDF = cls.teachersAssigned
      .filter(t => getTeacherSituacaoCategory(t.teacher, teacherOverrides) === 'temporario')
      .sort((a, b) => a.teacher.nome.localeCompare(b.teacher.nome, 'pt-BR'));

    const naoInformadosPDF = cls.teachersAssigned
      .filter(t => getTeacherSituacaoCategory(t.teacher, teacherOverrides) === 'nao_informado')
      .sort((a, b) => a.teacher.nome.localeCompare(b.teacher.nome, 'pt-BR'));

    // 1.1 Concursados / Efetivos / Estáveis
    doc.setFontSize(8.5);
    doc.setTextColor(30, 58, 138);
    doc.setFont(pdfFontName, 'bold');
    doc.text('1.1 Profissionais Concursados / Efetivos / Estáveis', 14, currentY + 5);

    const concursadosRows = concursadosPDF.map((t, i) => [
      (i + 1).toString(),
      t.teacher.nome,
      formatTeacherFuncao(t.teacher.funcao),
      formatTeacherComponentes(t.componentes, t.teacher.funcao),
      cleanMeaningfulText(t.teacher.situacaoFuncional) || 'Efetivo / Concursado'
    ]);

    autoTable(doc, {
      startY: currentY + 7,
      head: [['#', 'Nome do Profissional', 'Função', 'Disciplinas / Componentes', 'Situação Funcional']],
      body: concursadosRows.length > 0 ? concursadosRows : [['-', 'Nenhum profissional concursado/efetivo vinculado', '-', '-', '-']],
      theme: 'grid',
      styles: { fontSize: 7.5, cellPadding: 1.8, overflow: 'linebreak', font: pdfFontName },
      headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
      margin: { left: 14, right: 14 }
    });

    currentY = (doc as any).lastAutoTable.finalY + 5;

    // 1.2 Contrato Temporário
    doc.setFontSize(8.5);
    doc.setTextColor(180, 83, 9);
    doc.setFont(pdfFontName, 'bold');
    doc.text('1.2 Profissionais com Contrato Temporário', 14, currentY);

    const temporariosRows = temporariosPDF.map((t, i) => [
      (i + 1).toString(),
      t.teacher.nome,
      formatTeacherFuncao(t.teacher.funcao),
      formatTeacherComponentes(t.componentes, t.teacher.funcao),
      cleanMeaningfulText(t.teacher.situacaoFuncional) || 'Contrato Temporário'
    ]);

    autoTable(doc, {
      startY: currentY + 2,
      head: [['#', 'Nome do Profissional', 'Função', 'Disciplinas / Componentes', 'Situação Funcional']],
      body: temporariosRows.length > 0 ? temporariosRows : [['-', 'Nenhum profissional em contrato temporário vinculado', '-', '-', '-']],
      theme: 'grid',
      styles: { fontSize: 7.5, cellPadding: 1.8, overflow: 'linebreak', font: pdfFontName },
      headStyles: { fillColor: [180, 83, 9], textColor: 255, fontStyle: 'bold' },
      margin: { left: 14, right: 14 }
    });

    currentY = (doc as any).lastAutoTable.finalY + 5;

    // 1.3 Situação Funcional Não Informada / A Definir (3º Bloco)
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.setFont(pdfFontName, 'bold');
    doc.text('1.3 Profissionais com Situação Funcional Não Informada / A Definir', 14, currentY);

    const naoInformadosRows = naoInformadosPDF.map((t, i) => [
      (i + 1).toString(),
      t.teacher.nome,
      formatTeacherFuncao(t.teacher.funcao),
      formatTeacherComponentes(t.componentes, t.teacher.funcao),
      'Não Informado'
    ]);

    autoTable(doc, {
      startY: currentY + 2,
      head: [['#', 'Nome do Profissional', 'Função', 'Disciplinas / Componentes', 'Situação Funcional']],
      body: naoInformadosRows.length > 0 ? naoInformadosRows : [['-', 'Nenhum profissional com situação pendente', '-', '-', '-']],
      theme: 'grid',
      styles: { fontSize: 7.5, cellPadding: 1.8, overflow: 'linebreak', font: pdfFontName },
      headStyles: { fillColor: [100, 116, 139], textColor: 255, fontStyle: 'bold' },
      margin: { left: 14, right: 14 }
    });

    currentY = (doc as any).lastAutoTable.finalY + 8;

    // Table 2: Enrolled Students List
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.setFont(pdfFontName, 'bold');
    doc.text(`2. ALUNOS MATRICULADOS NA TURMA (${cls.studentsEnrolled.length} ALUNOS)`, 14, currentY);

    const studentRows = cls.studentsEnrolled.map((s, i) => {
      const zona = cleanMeaningfulText(s.zonaResidencia);
      const locDif = cleanMeaningfulText(s.localizacaoDiferenciada);
      const locZona = [zona, locDif].filter(Boolean).join(' - ') || 'Não informado';
      const tipoAeeClean = cleanMeaningfulText(s.tipoAEE);
      const aeeText = s.hasAEE ? (tipoAeeClean ? `Sim (${tipoAeeClean})` : 'Sim') : 'Não';
      const defsList = [
        ...(s.deficiencias || []).map(d => cleanMeaningfulText(d)).filter(Boolean),
        ...(s.transtornos || []).map(t => cleanMeaningfulText(t)).filter(Boolean),
        ...cleanRawTokens(s.deficienciasRaw),
        ...cleanRawTokens(s.transtornosRaw)
      ].filter(Boolean);
      const defsStr = Array.from(new Set(defsList)).join(', ') || 'Nenhuma';

      return [
        (i + 1).toString(),
        cleanMeaningfulText(s.identificacaoUnica) || '-',
        s.nome,
        cleanMeaningfulText(s.sexo) || '-',
        locZona,
        aeeText,
        defsStr,
        s.transporteEscolar ? 'Sim' : 'Não'
      ];
    });

    autoTable(doc, {
      startY: currentY + 4,
      head: [['#', 'ID Censo', 'Nome do Aluno(a)', 'Sexo', 'Localização / Zona', 'Recebe AEE?', 'Deficiência / Transtorno', 'Transp.']],
      body: studentRows.length > 0 ? studentRows : [['-', '-', 'Nenhum aluno vinculado no relatório', '-', '-', '-', '-', '-']],
      theme: 'grid',
      styles: { fontSize: 7.5, cellPadding: 1.8, overflow: 'linebreak', font: pdfFontName },
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: {
        0: { cellWidth: 7, halign: 'center' },
        1: { cellWidth: 22 },
        2: { cellWidth: 48, fontStyle: 'bold' },
        3: { cellWidth: 20 },
        4: { cellWidth: 22 },
        5: { cellWidth: 18 },
        6: { cellWidth: 32 },
        7: { cellWidth: 13 }
      },
      margin: { left: 14, right: 14 }
    });
  };

  // Export individual class PDF ("Ficha da Turma")
  const handleExportSingleClassPDF = (cls: UnifiedClassRecord) => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const displaySchool = cls.schoolName && !cls.schoolName.toUpperCase().startsWith('REDE MUNICIPAL')
      ? cls.schoolName
      : resolvePdfSchoolTitle(schoolName);
    renderSingleClassPDFContent(doc, cls, schoolName, year);

    const totalPages = (doc as any).internal.getNumberOfPages();
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      doc.setFontSize(8);
      doc.setFont(pdfFontName, 'normal');
      doc.setTextColor(148, 163, 184);
      doc.text(resolvePdfFooter(`Ficha da Turma: ${cls.nomeTurma} - ${displaySchool} (${year})`, i, totalPages), 14, 287);
    }

    doc.save(`ficha_turma_${cls.nomeTurma.toLowerCase().replace(/\s+/g, '_')}_${year}.pdf`);
  };

  // Export ALL classes PDF batch ("Fichas de Todas as Turmas")
  const handleExportAllClassesPDF = () => {
    if (filteredClasses.length === 0) return;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const displaySchool = resolvePdfSchoolTitle(schoolName);

    filteredClasses.forEach((cls, idx) => {
      if (idx > 0) doc.addPage();
      renderSingleClassPDFContent(doc, cls, schoolName, year);
    });

    const totalPages = (doc as any).internal.getNumberOfPages();
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      doc.setFontSize(8);
      doc.setFont(pdfFontName, 'normal');
      doc.setTextColor(148, 163, 184);
      doc.text(resolvePdfFooter(`Fichas de Turma - ${displaySchool} (${year})`, i, totalPages), 14, 287);
    }

    doc.save(`fichas_todas_turmas_${schoolName.toLowerCase().replace(/\s+/g, '_')}_${year}.pdf`);
    setShowExportMenu(false);
  };

  return (
    <div className="space-y-6">
      
      {/* Executive Header & KPI Summary Bar */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 text-white shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2">
            <span className="p-1.5 bg-blue-500/20 text-blue-400 rounded-lg border border-blue-500/30">
              <Layers className="w-5 h-5" />
            </span>
            <h2 className="text-base sm:text-lg font-bold text-slate-100">Quadro Unificado de Turmas & Capacidade</h2>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Total de <strong className="text-blue-400 font-bold">{totalClassesCount} turmas consolidadas</strong> no Censo Escolar ({schoolName} • {year})
          </p>
        </div>

        {/* Quick KPI Counters */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <div className="bg-slate-800/80 border border-slate-700/80 rounded-xl px-3 py-2 text-center">
            <span className="block text-[10px] font-semibold text-slate-400 uppercase">Total Turmas</span>
            <strong className="text-sm sm:text-base font-extrabold text-white">{totalClassesCount}</strong>
          </div>

          <div className="bg-slate-800/80 border border-slate-700/80 rounded-xl px-3 py-2 text-center">
            <span className="block text-[10px] font-semibold text-slate-400 uppercase">Alunos Alocados</span>
            <strong className="text-sm sm:text-base font-extrabold text-blue-400">{totalEnrolledStudents}</strong>
          </div>

          {/* Sem Docentes KPI Button */}
          <button
            onClick={() => setTeacherDeficitFilter(teacherDeficitFilter === 'no_teachers' ? 'all' : 'no_teachers')}
            className={`px-3 py-2 rounded-xl text-center border transition cursor-pointer ${
              teacherDeficitFilter === 'no_teachers'
                ? 'bg-red-600 text-white border-red-500 shadow-md ring-2 ring-red-400/50'
                : noTeachersCount > 0
                ? 'bg-red-950/60 border-red-800/80 hover:bg-red-900/60 text-red-200'
                : 'bg-slate-800/80 border-slate-700/80 text-slate-400'
            }`}
            title="Clique para filtrar apenas turmas 100% sem docente"
          >
            <span className="block text-[10px] font-semibold uppercase flex items-center justify-center space-x-1">
              <UserX className="w-3 h-3 text-red-400" />
              <span>Sem Docente</span>
            </span>
            <strong className={`text-sm sm:text-base font-extrabold ${noTeachersCount > 0 ? 'text-red-400' : 'text-slate-300'}`}>
              {noTeachersCount} {noTeachersCount === 1 ? 'turma' : 'turmas'}
            </strong>
          </button>

          {/* Matérias Faltando KPI Button */}
          <button
            onClick={() => setTeacherDeficitFilter(teacherDeficitFilter === 'missing_subjects' ? 'all' : 'missing_subjects')}
            className={`px-3 py-2 rounded-xl text-center border transition cursor-pointer ${
              teacherDeficitFilter === 'missing_subjects'
                ? 'bg-amber-600 text-white border-amber-500 shadow-md ring-2 ring-amber-400/50'
                : missingSubjectsCount > 0
                ? 'bg-amber-950/60 border-amber-800/80 hover:bg-amber-900/60 text-amber-200'
                : 'bg-slate-800/80 border-slate-700/80 text-slate-400'
            }`}
            title="Clique para filtrar turmas que possuem professor em algumas matérias, mas outras estão sem docente"
          >
            <span className="block text-[10px] font-semibold uppercase flex items-center justify-center space-x-1">
              <AlertCircle className="w-3 h-3 text-amber-400" />
              <span>Matérias Faltando</span>
            </span>
            <strong className={`text-sm sm:text-base font-extrabold ${missingSubjectsCount > 0 ? 'text-amber-400' : 'text-slate-300'}`}>
              {missingSubjectsCount} {missingSubjectsCount === 1 ? 'turma' : 'turmas'}
            </strong>
          </button>

          {/* Export Dropdown Button */}
          <div className="relative">
            <button
              onClick={() => setShowExportMenu(!showExportMenu)}
              className="flex items-center space-x-2 px-3.5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold transition shadow-md cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Exportar</span>
            </button>

            {showExportMenu && (
              <div className="absolute right-0 mt-2 w-72 bg-white rounded-2xl shadow-2xl border border-slate-200 p-2 z-30 text-xs space-y-1 animate-in fade-in duration-150">
                <button
                  onClick={handleExportTeacherDeficitPDF}
                  className="w-full text-left px-3 py-2 hover:bg-amber-50 flex items-center space-x-2 text-slate-800 font-bold rounded-xl cursor-pointer border border-amber-200 bg-amber-50/50"
                >
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  <div>
                    <div className="text-amber-950 font-bold">Relatório de Defasagem (PDF)</div>
                    <div className="text-[10px] font-normal text-amber-800">Tabelas detalhadas de turmas sem professor (Geral + por Escola)</div>
                  </div>
                </button>

                <button
                  onClick={handleExportAllClassesPDF}
                  className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center space-x-2 text-slate-800 font-bold rounded-xl cursor-pointer"
                >
                  <Printer className="w-4 h-4 text-purple-600 shrink-0" />
                  <div>
                    <div className="text-slate-900 font-bold">Fichas de Turmas em Lote (PDF)</div>
                    <div className="text-[10px] font-normal text-slate-500">Imprimir ficha de todas as {filteredClasses.length} turmas</div>
                  </div>
                </button>

                <button
                  onClick={handleExportLandscapePDF}
                  className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center space-x-2 text-slate-800 font-bold border-t border-slate-100 rounded-xl cursor-pointer"
                >
                  <FileText className="w-4 h-4 text-blue-600 shrink-0" />
                  <div>
                    <div className="text-slate-900 font-bold">Relatório Sintético PDF (Tabela)</div>
                    <div className="text-[10px] font-normal text-slate-500">Documento paisagem A4 com separação por escola</div>
                  </div>
                </button>

                <button
                  onClick={handleExportXLSX}
                  className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center space-x-2 text-slate-800 font-bold border-t border-slate-100 rounded-xl cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
                  <div>
                    <div className="text-slate-900 font-bold">Planilha Excel Completa (XLSX)</div>
                    <div className="text-[10px] font-normal text-slate-500">Abas separadas por defasagem, consolidados e por escola</div>
                  </div>
                </button>
              </div>
            )}
          </div>

        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 text-slate-800 shadow-xs space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          
          {/* Search Box */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Buscar turma por nome, código INEP, etapa, escola ou docente..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
            {searchTerm && (
              <button 
                onClick={() => setSearchTerm('')} 
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Shift Filter */}
          <div className="flex items-center space-x-2 overflow-x-auto pb-1 md:pb-0">
            <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            
            <button
              onClick={() => setSelectedShift('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                selectedShift === 'all'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              Todos Turnos
            </button>

            <button
              onClick={() => setSelectedShift('Matutino')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center space-x-1 whitespace-nowrap cursor-pointer ${
                selectedShift === 'Matutino'
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'bg-amber-50 text-amber-700 hover:bg-amber-100 border border-amber-200/60'
              }`}
            >
              <Sun className="w-3 h-3 text-amber-500" />
              <span>Matutino</span>
            </button>

            <button
              onClick={() => setSelectedShift('Vespertino')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center space-x-1 whitespace-nowrap cursor-pointer ${
                selectedShift === 'Vespertino'
                  ? 'bg-orange-600 text-white shadow-xs'
                  : 'bg-orange-50 text-orange-700 hover:bg-orange-100 border border-orange-200/60'
              }`}
            >
              <Sunset className="w-3 h-3 text-orange-500" />
              <span>Vespertino</span>
            </button>

            <button
              onClick={() => setSelectedShift('Noturno')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center space-x-1 whitespace-nowrap cursor-pointer ${
                selectedShift === 'Noturno'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200/60'
              }`}
            >
              <Moon className="w-3 h-3 text-indigo-500" />
              <span>Noturno</span>
            </button>

            <button
              onClick={() => setSelectedShift('Integral')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center space-x-1 whitespace-nowrap cursor-pointer ${
                selectedShift === 'Integral'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200/60'
              }`}
            >
              <Sparkles className="w-3 h-3 text-emerald-500" />
              <span>Integral</span>
            </button>

            <button
              onClick={() => setTeacherDeficitFilter(teacherDeficitFilter === 'no_teachers' ? 'all' : 'no_teachers')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center space-x-1 whitespace-nowrap cursor-pointer border ${
                teacherDeficitFilter === 'no_teachers'
                  ? 'bg-red-600 text-white border-red-500 shadow-xs'
                  : noTeachersCount > 0
                  ? 'bg-red-50 text-red-700 hover:bg-red-100 border-red-200'
                  : 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200'
              }`}
              title="Exibir apenas turmas 100% sem docentes alocados"
            >
              <UserX className={`w-3.5 h-3.5 ${teacherDeficitFilter === 'no_teachers' ? 'text-white' : 'text-red-500'}`} />
              <span>Sem Docentes ({noTeachersCount})</span>
            </button>
          </div>

        </div>

        {/* Secondary Filter & Sort Bar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-3 border-t border-slate-100 text-xs">
          
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="flex items-center space-x-1.5 font-bold text-slate-700 shrink-0">
              <Filter className="w-3.5 h-3.5 text-blue-600" />
              <span>Etapas:</span>
              <span className="text-[10px] text-slate-400 font-normal">
                ({selectedStageCount}/{activeStageOptions.length})
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                onClick={selectAllStages}
                className={`px-2.5 py-1 rounded-lg border text-[10px] font-bold transition-all cursor-pointer ${
                  excludedStageIds.size === 0
                    ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                    : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                }`}
              >
                Todas
              </button>

              {activeStageOptions.map(st => {
                const active = !excludedStageIds.has(st.id);
                return (
                  <button
                    key={st.id}
                    onClick={() => toggleStageId(st.id)}
                    className={`px-2.5 py-1 rounded-lg border text-[10px] font-bold transition-all flex items-center space-x-1 cursor-pointer ${
                      active
                        ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {active && <Check className="w-3 h-3 text-white" />}
                    <span>{st.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center space-x-2 shrink-0">
            <span className="text-slate-400 font-semibold text-[11px] flex items-center space-x-1">
              <ArrowUpDown className="w-3 h-3" />
              <span>Ordenar por:</span>
            </span>
            <select
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as any)}
              className="bg-slate-50 border border-slate-200 text-slate-700 rounded-lg px-2.5 py-1 text-xs font-medium focus:outline-none focus:border-blue-500 cursor-pointer"
            >
              <option value="stage">Etapa (Creche &gt; Pré &gt; Fund I &gt; Fund II &gt; EJA &gt; AEE)</option>
              <option value="alpha">Ordem Alfabética (A-Z)</option>
              <option value="students">Mais Alunos Matriculados</option>
              <option value="workload">Maior Carga Horária</option>
            </select>
          </div>

        </div>
      </div>

      {/* Active Filter Banner for Teacher Deficit */}
      {teacherDeficitFilter !== 'all' && (
        <div className={`border rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs ${
          teacherDeficitFilter === 'no_teachers'
            ? 'bg-red-50 border-red-200 text-red-900'
            : teacherDeficitFilter === 'missing_subjects'
            ? 'bg-amber-50 border-amber-200 text-amber-900'
            : 'bg-orange-50 border-orange-200 text-orange-900'
        }`}>
          <div className="flex items-center space-x-3">
            <span className={`p-2 rounded-xl ${
              teacherDeficitFilter === 'no_teachers'
                ? 'bg-red-100 text-red-600'
                : teacherDeficitFilter === 'missing_subjects'
                ? 'bg-amber-100 text-amber-600'
                : 'bg-orange-100 text-orange-600'
            }`}>
              {teacherDeficitFilter === 'no_teachers' ? <UserX className="w-5 h-5" /> : <AlertCircle className="w-5 h-5" />}
            </span>
            <div>
              <h4 className="text-xs font-bold">
                Filtro Ativo: {
                  teacherDeficitFilter === 'no_teachers'
                    ? `Turmas 100% sem docentes alocados (${filteredClasses.length})`
                    : teacherDeficitFilter === 'missing_subjects'
                    ? `Turmas com matérias sem professor (${filteredClasses.length})`
                    : `Todas as turmas com alguma defasagem docente (${filteredClasses.length})`
                }
              </h4>
              <p className="text-[11px] opacity-80 mt-0.5">
                {teacherDeficitFilter === 'no_teachers' && 'Exibindo apenas turmas que não possuem nenhum professor vinculado no Educacenso.'}
                {teacherDeficitFilter === 'missing_subjects' && 'Exibindo turmas que possuem professor em algumas matérias, mas estão sem docente em outras.'}
                {teacherDeficitFilter === 'any_deficit' && 'Exibindo todas as turmas com faltas parciais ou totais no quadro docente.'}
              </p>
            </div>
          </div>
          <button
            onClick={() => setTeacherDeficitFilter('all')}
            className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl transition cursor-pointer shrink-0 shadow-2xs"
          >
            Limpar Filtro
          </button>
        </div>
      )}

      {/* Class Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredClasses.map((cls, idx) => {
          const actualCount = cls.studentsEnrolled.length;
          const isNotPresencial = cls.tipoMediacao && cls.tipoMediacao.trim().toLowerCase() !== 'presencial';
          const sched = parseSchedule(cls.diasHorarios);
          const displayEtapa = (cls.etapaEnsino || '').toLowerCase().includes('não se aplica') || (cls.etapaEnsino || '').toLowerCase().includes('nao se aplica') ? '' : cls.etapaEnsino;
          const defInfo = getClassDeficitInfo(cls, schoolName);

          return (
            <div
              key={`${cls.id}_${idx}`}
              onClick={() => setSelectedClassForModal(cls)}
              className={`bg-white border rounded-2xl p-4.5 text-slate-800 shadow-xs flex flex-col justify-between transition-all hover:shadow-md cursor-pointer group ${
                defInfo.statusType === 'sem_docente'
                  ? 'border-red-300 hover:border-red-400 bg-red-50/20'
                  : defInfo.statusType === 'materias_faltando'
                  ? 'border-amber-300 hover:border-amber-400 bg-amber-50/20'
                  : cls.isAEE
                  ? 'border-purple-200 hover:border-purple-300 bg-purple-50/10'
                  : cls.isEJA
                  ? 'border-indigo-200 hover:border-indigo-300 bg-indigo-50/10'
                  : cls.isIntegral
                  ? 'border-emerald-200 hover:border-emerald-300 bg-emerald-50/10'
                  : 'border-slate-200 hover:border-blue-300'
              }`}
            >
              <div>
                {/* Header Row */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1">
                    <div className="flex items-center space-x-2">
                      <h3 className="text-base font-bold text-slate-900 group-hover:text-blue-600 transition-colors">
                        {cls.nomeTurma}
                      </h3>
                    </div>
                    <div className="flex items-center space-x-2 text-xs text-slate-500 mt-0.5">
                      {cls.schoolName && cls.schoolName !== schoolName && (
                        <span className="font-semibold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded text-[10px] flex items-center space-x-1 shrink-0">
                          <Building2 className="w-2.5 h-2.5" />
                          <span className="line-clamp-1 max-w-[120px]">{cls.schoolName}</span>
                        </span>
                      )}
                      {displayEtapa && (
                        <span className="line-clamp-1 font-medium">{displayEtapa}</span>
                      )}
                    </div>
                  </div>

                  {/* Shift Badge */}
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    {cls.isAEE ? (
                      <span className="px-2.5 py-0.5 rounded-full bg-purple-50 text-purple-700 font-bold border border-purple-200 text-[10px] whitespace-nowrap">
                        AEE Especial
                      </span>
                    ) : cls.isIntegral ? (
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold border border-emerald-200 text-[10px] flex items-center space-x-1 whitespace-nowrap">
                        <Sparkles className="w-3 h-3 text-emerald-600" />
                        <span>Integral</span>
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-semibold border border-slate-200 flex items-center space-x-1 whitespace-nowrap">
                        {cls.turno === 'Matutino' && <Sun className="w-3 h-3 text-amber-500" />}
                        {cls.turno === 'Vespertino' && <Sunset className="w-3 h-3 text-orange-500" />}
                        {cls.turno === 'Noturno' && <Moon className="w-3 h-3 text-indigo-500" />}
                        {cls.turno === 'Outro' && <Clock className="w-3 h-3 text-slate-500" />}
                        <span>{cls.turno}</span>
                      </span>
                    )}

                    {cls.hasComplementar && (
                      <span className="px-2 py-0.5 rounded-full bg-sky-50 text-sky-800 border border-sky-200 text-[10px] font-semibold flex items-center space-x-1 whitespace-nowrap">
                        <Sparkles className="w-2.5 h-2.5 text-sky-600" />
                        <span>+ Ativ. Complementar</span>
                      </span>
                    )}

                    {isNotPresencial && (
                      <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 font-bold border border-rose-200 text-[10px] flex items-center space-x-1">
                        <AlertTriangle className="w-3 h-3 text-rose-600" />
                        <span>Modo: {cls.tipoMediacao}</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Details Section */}
                <div className="mt-4 pt-3 border-t border-slate-100 space-y-2.5 text-xs">
                  
                  {/* Students count */}
                  <div className="flex items-center justify-between text-slate-700">
                    <span className="flex items-center space-x-1.5 text-slate-500 font-medium">
                      <Users className="w-4 h-4 text-blue-600" />
                      <span>Alunos Matriculados:</span>
                    </span>
                    <strong className="text-sm font-extrabold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-lg border border-blue-100">
                      {actualCount} alunos
                    </strong>
                  </div>

                  {/* Teacher Coverage Status */}
                  {defInfo.statusType === 'sem_docente' ? (
                    <div className="flex items-center justify-between bg-red-50 p-2 rounded-xl border border-red-200">
                      <span className="flex items-center space-x-1.5 text-red-700 font-bold text-xs">
                        <UserX className="w-4 h-4 text-red-600 shrink-0" />
                        <span>{cls.teachersAssigned.length > 0 ? 'Sem Docente Regente' : 'Sem Docente Vinculado'}</span>
                      </span>
                      <span className="text-[10px] font-extrabold text-red-700 bg-red-100 px-2 py-0.5 rounded-md uppercase border border-red-200">
                        {cls.teachersAssigned.length > 0 ? `Só ${cls.teachersAssigned.length} Auxiliar(es)` : 'Zerada'}
                      </span>
                    </div>
                  ) : defInfo.statusType === 'materias_faltando' ? (
                    <div className="bg-amber-50 p-2 rounded-xl border border-amber-200 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="flex items-center space-x-1.5 text-amber-900 font-bold text-xs">
                          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                          <span>Faltam {defInfo.missingCount} matéria(s)</span>
                        </span>
                        <span className="text-[10px] font-bold text-amber-800 bg-amber-100/80 px-2 py-0.5 rounded-md uppercase border border-amber-300">
                          Parcial ({defInfo.teachersCount} prof)
                        </span>
                      </div>
                      <p className="text-[10px] text-amber-800 font-medium pl-5 line-clamp-1">
                        Sem prof: <strong className="font-bold">{defInfo.missingSubjects.join(', ')}</strong>
                      </p>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between text-slate-700 bg-emerald-50/60 p-2 rounded-xl border border-emerald-100">
                      <span className="flex items-center space-x-1.5 text-emerald-800 font-semibold text-xs">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>Quadro Completo</span>
                      </span>
                      <span className="font-bold text-emerald-900 text-[11px]">
                        {defInfo.teachersCount} docente(s){defInfo.auxiliaryCount > 0 ? ` (+${defInfo.auxiliaryCount} aux.)` : ''}
                      </span>
                    </div>
                  )}

                  {/* Schedule Display - Clean, Organized Schedule */}
                  {sched.rawText && (
                    <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100 space-y-1">
                      <div className="flex items-center space-x-1.5 text-[11px] font-bold text-slate-700">
                        <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>Horário de Funcionamento:</span>
                      </div>

                      {sched.isUniform ? (
                        <div className="flex flex-wrap items-center justify-between gap-1 pl-5 pt-0.5">
                          <div className="flex space-x-1">
                            {sched.days.map((d, dIdx) => (
                              <span key={dIdx} className="px-1.5 py-0.5 rounded bg-slate-200/70 text-[10px] font-bold text-slate-700">
                                {d.shortDay}
                              </span>
                            ))}
                          </div>
                          <span className="text-[11px] font-bold text-blue-900 bg-blue-100/60 px-2 py-0.5 rounded-md border border-blue-200/50">
                            {sched.uniformTime}
                          </span>
                        </div>
                      ) : (
                        <div className="pl-5 space-y-0.5 text-[11px] text-slate-600">
                          {sched.days.slice(0, 3).map((d, dIdx) => (
                            <div key={dIdx} className="flex justify-between items-center">
                              <span className="font-medium text-slate-700">{d.day}:</span>
                              <span className="font-bold text-slate-900">{d.time}</span>
                            </div>
                          ))}
                          {sched.days.length > 3 && (
                            <div className="text-[10px] text-slate-400 italic pt-0.5">+ mais horários</div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {cls.localFuncionamento && (
                    <div className="flex items-start space-x-1.5 text-[11px] text-slate-600 bg-slate-50 p-2 rounded-xl border border-slate-100">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                      <span className="line-clamp-1">{cls.localFuncionamento}</span>
                    </div>
                  )}

                </div>
              </div>

              {/* Bottom Card Footer */}
              <div className="mt-4 pt-2.5 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                <span>Carga Semanal: <strong className="text-slate-900 font-bold">{cls.cargaHorariaSemanal}</strong></span>
                <span className="text-blue-600 font-bold group-hover:translate-x-0.5 transition-transform flex items-center space-x-0.5">
                  <span>Ver Ficha</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </span>
              </div>

            </div>
          );
        })}
      </div>

      {filteredClasses.length === 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
          <BookOpen className="w-8 h-8 text-slate-300 mx-auto" />
          <h3 className="text-sm font-bold text-slate-800">Nenhuma turma encontrada</h3>
          <p className="text-xs text-slate-500">Tente ajustar os termos de busca ou remover os filtros de turno/etapa selecionados.</p>
        </div>
      )}

      {/* Class Detail Modal ("Ficha da Turma") */}
      {selectedClassForModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-3xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            
            {/* Modal Header */}
            <div className="bg-slate-900 text-white p-5 flex items-start justify-between shrink-0">
              <div>
                <div className="flex items-center space-x-2">
                  <h2 className="text-lg sm:text-xl font-extrabold text-white">{selectedClassForModal.nomeTurma}</h2>
                  {selectedClassForModal.codigoTurma && (
                    <span className="px-2 py-0.5 bg-slate-800 text-slate-300 text-xs font-mono font-medium rounded-lg border border-slate-700">
                      INEP: {selectedClassForModal.codigoTurma}
                    </span>
                  )}
                </div>
                {selectedClassForModal.etapaEnsino && !(selectedClassForModal.etapaEnsino.toLowerCase().includes('não se aplica') || selectedClassForModal.etapaEnsino.toLowerCase().includes('nao se aplica')) && (
                  <p className="text-xs text-slate-400 mt-1 font-medium">{selectedClassForModal.etapaEnsino}</p>
                )}
              </div>

              <div className="flex items-center space-x-2">
                <button
                  onClick={() => handleExportSingleClassPDF(selectedClassForModal)}
                  className="flex items-center space-x-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold transition shadow-md cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Imprimir Ficha (PDF)</span>
                </button>
                <button
                  onClick={() => setSelectedClassForModal(null)}
                  className="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Modal Content - Scrollable */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6 text-slate-800">
              
              {/* Key KPI Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="bg-slate-50 border border-slate-200/80 p-3 rounded-2xl">
                  <span className="block text-slate-500 text-[10px] font-bold uppercase">Alunos Matriculados</span>
                  <strong className="text-lg font-extrabold text-blue-700">{selectedClassForModal.studentsEnrolled.length}</strong>
                  <span className="block text-[10px] text-slate-500 mt-0.5">no relatório</span>
                </div>

                <div className="bg-slate-50 border border-slate-200/80 p-3 rounded-2xl">
                  <span className="block text-slate-500 text-[10px] font-bold uppercase">Corpo Docente</span>
                  <strong className="text-lg font-extrabold text-purple-700">{selectedClassForModal.teachersAssigned.length}</strong>
                  <span className="block text-[10px] text-slate-500 mt-0.5">docentes alocados</span>
                </div>

                <div className="bg-slate-50 border border-slate-200/80 p-3 rounded-2xl">
                  <span className="block text-slate-500 text-[10px] font-bold uppercase">Turno / Jornada</span>
                  <strong className="text-base font-extrabold text-slate-900">{selectedClassForModal.turno}</strong>
                  <span className="block text-[10px] text-slate-500 mt-0.5">
                    {selectedClassForModal.isIntegral ? 'Tempo Integral' : selectedClassForModal.hasComplementar ? '+ Atividade Complementar' : ''}
                  </span>
                </div>

                <div className="bg-slate-50 border border-slate-200/80 p-3 rounded-2xl">
                  <span className="block text-slate-500 text-[10px] font-bold uppercase">Carga Horária</span>
                  <strong className="text-lg font-extrabold text-slate-900">{selectedClassForModal.cargaHorariaSemanal}</strong>
                  <span className="block text-[10px] text-slate-500 mt-0.5">semanal</span>
                </div>
              </div>

              {/* Schedule and Location info */}
              <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center space-x-1.5">
                  <Clock className="w-4 h-4 text-blue-600" />
                  <span>Funcionamento e Horários de Aula</span>
                </h3>

                {selectedClassForModal.diasHorarios ? (
                  <div className="bg-white border border-slate-200 rounded-xl p-3 text-xs space-y-2">
                    {parseSchedule(selectedClassForModal.diasHorarios).days.map((d, dIdx) => (
                      <div key={dIdx} className="flex justify-between items-center border-b border-slate-100 last:border-none pb-1 last:pb-0">
                        <span className="font-bold text-slate-800">{d.day}</span>
                        <span className="font-extrabold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-lg border border-blue-100">{d.time}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 italic">Horários não detalhados individualmente no relatório importado.</p>
                )}

                {selectedClassForModal.localFuncionamento && (
                  <div className="flex items-center space-x-2 text-xs text-slate-600 pt-1">
                    <MapPin className="w-4 h-4 text-slate-400 shrink-0" />
                    <span><strong>Local:</strong> {selectedClassForModal.localFuncionamento}</span>
                  </div>
                )}
              </div>

              {/* Subject Coverage Diagnostic */}
              {(() => {
                const defInfo = getClassDeficitInfo(selectedClassForModal, schoolName);
                return (
                  <div className={`p-4 rounded-2xl border space-y-2 text-xs ${
                    defInfo.statusType === 'sem_docente'
                      ? 'bg-red-50 border-red-200 text-red-950'
                      : defInfo.statusType === 'materias_faltando'
                      ? 'bg-amber-50 border-amber-200 text-amber-950'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  }`}>
                    <div className="flex items-center justify-between">
                      <h3 className="font-bold text-sm flex items-center space-x-2">
                        {defInfo.statusType === 'sem_docente' && <UserX className="w-4 h-4 text-red-600" />}
                        {defInfo.statusType === 'materias_faltando' && <AlertCircle className="w-4 h-4 text-amber-600" />}
                        {defInfo.statusType === 'ok' && <CheckCircle2 className="w-4 h-4 text-emerald-600" />}
                        <span>Diagnóstico do Quadro de Matérias / Disciplinas</span>
                      </h3>
                      <span className="font-bold px-2 py-0.5 rounded-full text-[11px] bg-white/80 border shadow-2xs">
                        {defInfo.statusText}
                      </span>
                    </div>

                    {defInfo.missingSubjects.length > 0 && (
                      <div className="bg-white/80 p-2.5 rounded-xl border border-amber-200/80 space-y-1">
                        <span className="font-bold text-red-700 block">Matérias Sem Professor ({defInfo.missingSubjects.length}):</span>
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {defInfo.missingSubjects.map((subj, idx) => (
                            <span key={idx} className="px-2 py-0.5 rounded-md bg-red-100 text-red-800 font-bold border border-red-200 text-[11px]">
                              {subj}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {defInfo.coveredSubjects.length > 0 && (
                      <div className="bg-white/80 p-2.5 rounded-xl border border-emerald-200/80 space-y-1">
                        <span className="font-bold text-emerald-800 block">Matérias Cobertas com Professor ({defInfo.coveredSubjects.length}):</span>
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {defInfo.coveredSubjects.map((subj, idx) => (
                            <span key={idx} className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900 font-semibold border border-emerald-200 text-[11px]">
                              {subj}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Teachers Table (Split into Concursados & Temporários) */}
              <div className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center space-x-1.5">
                  <GraduationCap className="w-4 h-4 text-purple-600" />
                  <span>Corpo Docente e Disciplinas Ministradas ({selectedClassForModal.teachersAssigned.length})</span>
                </h3>

                {(() => {
                  const concursadosModal = selectedClassForModal.teachersAssigned
                    .filter(t => getTeacherSituacaoCategory(t.teacher, teacherOverrides) === 'concursado')
                    .sort((a, b) => a.teacher.nome.localeCompare(b.teacher.nome, 'pt-BR'));

                  const temporariosModal = selectedClassForModal.teachersAssigned
                    .filter(t => getTeacherSituacaoCategory(t.teacher, teacherOverrides) === 'temporario')
                    .sort((a, b) => a.teacher.nome.localeCompare(b.teacher.nome, 'pt-BR'));

                  const naoInformadosModal = selectedClassForModal.teachersAssigned
                    .filter(t => getTeacherSituacaoCategory(t.teacher, teacherOverrides) === 'nao_informado')
                    .sort((a, b) => a.teacher.nome.localeCompare(b.teacher.nome, 'pt-BR'));

                  return (
                    <div className="space-y-3">
                      {/* Table 1: Concursado / Efetivo / Estável */}
                      <div className="space-y-1.5">
                        <div className="flex items-center space-x-2 text-xs font-bold text-blue-900 bg-blue-50 px-3 py-1.5 rounded-lg border border-blue-200/60">
                          <span>1. Concursado / Efetivo / Estável</span>
                          <span className="ml-auto bg-blue-200/80 text-blue-900 px-2 py-0.5 rounded-full text-[10px] font-extrabold">
                            {concursadosModal.length}
                          </span>
                        </div>

                        {concursadosModal.length > 0 ? (
                          <div className="border border-slate-200 rounded-xl overflow-hidden text-xs">
                            <table className="w-full text-left border-collapse">
                              <thead>
                                <tr className="bg-slate-100 text-slate-800 font-bold border-b border-slate-200">
                                  <th className="p-2.5">Nome do Profissional</th>
                                  <th className="p-2.5">Disciplinas / Componentes</th>
                                  <th className="p-2.5">Função / Cargo</th>
                                  <th className="p-2.5 text-right">Ações</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {concursadosModal.map((item, tIdx) => (
                                  <tr key={tIdx} className="hover:bg-slate-50">
                                    <td className="p-2.5 font-bold text-slate-900">{item.teacher.nome}</td>
                                    <td className="p-2.5 text-slate-700 font-medium">
                                      {formatTeacherComponentes(item.componentes, item.teacher.funcao)}
                                    </td>
                                    <td className="p-2.5 text-slate-600">
                                      {formatTeacherFuncao(item.teacher.funcao)}
                                    </td>
                                    <td className="p-2.5 text-right whitespace-nowrap">
                                      <button
                                        onClick={() => handleOverrideTeacher(item.teacher.nome, 'temporario')}
                                        className="text-[10px] text-amber-700 hover:text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-2 py-0.5 rounded-md font-bold transition-colors cursor-pointer"
                                        title="Mudar vínculo para Contrato Temporário"
                                      >
                                        Mudar p/ Temporário
                                      </button>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        ) : (
                          <div className="bg-slate-50 p-2.5 rounded-lg text-center text-[11px] text-slate-500 border border-slate-200/80 italic">
                            Nenhum profissional concursado/efetivo/estável vinculado.
                          </div>
                        )}
                      </div>

                      {/* Table 2: Contrato Temporário */}
                      <div className="space-y-1.5">
                        <div className="flex items-center space-x-2 text-xs font-bold text-amber-900 bg-amber-50 px-3 py-1.5 rounded-lg border border-amber-200/60">
                          <span>2. Contrato Temporário</span>
                          <span className="ml-auto bg-amber-200/80 text-amber-900 px-2 py-0.5 rounded-full text-[10px] font-extrabold">
                            {temporariosModal.length}
                          </span>
                        </div>

                        {temporariosModal.length > 0 ? (
                          <div className="border border-slate-200 rounded-xl overflow-hidden text-xs">
                            <table className="w-full text-left border-collapse">
                              <thead>
                                <tr className="bg-slate-100 text-slate-800 font-bold border-b border-slate-200">
                                  <th className="p-2.5">Nome do Profissional</th>
                                  <th className="p-2.5">Disciplinas / Componentes</th>
                                  <th className="p-2.5">Função / Cargo</th>
                                  <th className="p-2.5 text-right">Ações</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {temporariosModal.map((item, tIdx) => (
                                  <tr key={tIdx} className="hover:bg-slate-50">
                                    <td className="p-2.5 font-bold text-slate-900">{item.teacher.nome}</td>
                                    <td className="p-2.5 text-slate-700 font-medium">
                                      {formatTeacherComponentes(item.componentes, item.teacher.funcao)}
                                    </td>
                                    <td className="p-2.5 text-slate-600">
                                      {formatTeacherFuncao(item.teacher.funcao)}
                                    </td>
                                    <td className="p-2.5 text-right whitespace-nowrap">
                                      <button
                                        onClick={() => handleOverrideTeacher(item.teacher.nome, 'concursado')}
                                        className="text-[10px] text-blue-700 hover:text-blue-900 bg-blue-50 hover:bg-blue-100 border border-blue-200 px-2 py-0.5 rounded-md font-bold transition-colors cursor-pointer"
                                        title="Mudar vínculo para Concursado/Efetivo"
                                      >
                                        Mudar p/ Efetivo
                                      </button>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        ) : (
                          <div className="bg-slate-50 p-2.5 rounded-lg text-center text-[11px] text-slate-500 border border-slate-200/80 italic">
                            Nenhum profissional em contrato temporário vinculado.
                          </div>
                        )}
                      </div>

                      {/* Table 3: Situação Funcional Não Informada / A Definir (3º Bloco) */}
                      <div className="space-y-1.5">
                        <div className="flex items-center space-x-2 text-xs font-bold text-slate-800 bg-purple-50/90 text-purple-950 px-3 py-1.5 rounded-lg border border-purple-200">
                          <HelpCircle className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                          <span>3. Situação Funcional Não Informada / A Definir</span>
                          <span className="ml-auto bg-purple-200 text-purple-900 px-2 py-0.5 rounded-full text-[10px] font-extrabold">
                            {naoInformadosModal.length}
                          </span>
                        </div>

                        {naoInformadosModal.length > 0 ? (
                          <div className="border border-purple-200 bg-purple-50/20 rounded-xl overflow-hidden text-xs">
                            <table className="w-full text-left border-collapse">
                              <thead>
                                <tr className="bg-purple-100/60 text-purple-950 font-bold border-b border-purple-200">
                                  <th className="p-2.5">Nome do Profissional</th>
                                  <th className="p-2.5">Disciplinas / Componentes</th>
                                  <th className="p-2.5">Função / Cargo</th>
                                  <th className="p-2.5 text-center">Classificar Vínculo</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-purple-100">
                                {naoInformadosModal.map((item, tIdx) => (
                                  <tr key={tIdx} className="hover:bg-purple-100/40">
                                    <td className="p-2.5 font-bold text-slate-900">{item.teacher.nome}</td>
                                    <td className="p-2.5 text-slate-700 font-medium">
                                      {formatTeacherComponentes(item.componentes, item.teacher.funcao)}
                                    </td>
                                    <td className="p-2.5 text-slate-700 font-semibold">
                                      {formatTeacherFuncao(item.teacher.funcao)}
                                    </td>
                                    <td className="p-2.5 text-center whitespace-nowrap">
                                      <div className="inline-flex items-center gap-1.5">
                                        <button
                                          onClick={() => handleOverrideTeacher(item.teacher.nome, 'concursado')}
                                          className="text-[10px] bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 rounded-lg font-extrabold transition-colors cursor-pointer shadow-2xs"
                                        >
                                          + Efetivo
                                        </button>
                                        <button
                                          onClick={() => handleOverrideTeacher(item.teacher.nome, 'temporario')}
                                          className="text-[10px] bg-amber-600 hover:bg-amber-700 text-white px-2.5 py-1 rounded-lg font-extrabold transition-colors cursor-pointer shadow-2xs"
                                        >
                                          + Contratado
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        ) : (
                          <div className="bg-slate-50 p-2.5 rounded-lg text-center text-[11px] text-slate-500 border border-slate-200/80 italic">
                            Todos os profissionais desta turma possuem situação funcional informada.
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Enrolled Students Table */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center space-x-1.5">
                    <Users className="w-4 h-4 text-blue-600" />
                    <span>Relação de Alunos Matriculados ({selectedClassForModal.studentsEnrolled.length})</span>
                  </h3>
                </div>

                {selectedClassForModal.studentsEnrolled.length > 0 ? (
                  <div className="border border-slate-200 rounded-2xl overflow-hidden text-xs max-h-72 overflow-y-auto">
                    <table className="w-full text-left border-collapse">
                      <thead className="sticky top-0 bg-slate-100 text-slate-800 font-bold border-b border-slate-200">
                        <tr>
                          <th className="p-2.5 w-8 text-center">#</th>
                          <th className="p-2.5">Nome do Aluno</th>
                          <th className="p-2.5">ID Censo</th>
                          <th className="p-2.5 whitespace-nowrap">Sexo</th>
                          <th className="p-2.5">Localização / Zona</th>
                          <th className="p-2.5">Ed. Especial (PCD/TEA)</th>
                          <th className="p-2.5">Transtornos (TDAH/etc)</th>
                          <th className="p-2.5">AEE</th>
                          <th className="p-2.5">Transp.</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {selectedClassForModal.studentsEnrolled.map((st, sIdx) => {
                          const zonaClean = cleanMeaningfulText(st.zonaResidencia);
                          const locDifClean = cleanMeaningfulText(st.localizacaoDiferenciada);
                          const locZona = [zonaClean, locDifClean].filter(Boolean).join(' - ') || 'Não informado';
                          
                          const defsList = [
                            ...(st.deficiencias || []).map(d => cleanMeaningfulText(d)).filter(Boolean),
                            ...cleanRawTokens(st.deficienciasRaw)
                          ].filter(Boolean);
                          const defsStr = Array.from(new Set(defsList)).join(', ');

                          const transList = [
                            ...(st.transtornos || []).map(t => cleanMeaningfulText(t)).filter(Boolean),
                            ...cleanRawTokens(st.transtornosRaw)
                          ].filter(Boolean);
                          const transStr = Array.from(new Set(transList)).join(', ');

                          const tipoAeeClean = cleanMeaningfulText(st.tipoAEE);
                          const transpDetalhes = [
                            cleanMeaningfulText(st.poderPublicoResponsavel),
                            cleanMeaningfulText(st.tipoVeiculoTransporte)
                          ].filter(Boolean);

                          return (
                            <tr key={sIdx} className="hover:bg-slate-50">
                              <td className="p-2.5 text-center text-slate-400 font-bold">{sIdx + 1}</td>
                              <td className="p-2.5 font-bold text-slate-900">{st.nome}</td>
                              <td className="p-2.5 font-mono text-slate-500 text-[11px]">{cleanMeaningfulText(st.identificacaoUnica) || '-'}</td>
                              <td className="p-2.5 text-slate-600 whitespace-nowrap">{cleanMeaningfulText(st.sexo) || '-'}</td>
                              <td className="p-2.5 text-slate-600 font-medium">{locZona}</td>
                              <td className="p-2.5">
                                {defsStr ? (
                                  <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-900 border border-blue-200/60 font-semibold text-[10px] inline-block max-w-xs">
                                    {defsStr}
                                  </span>
                                ) : (
                                  <span className="text-slate-400 text-[11px]">-</span>
                                )}
                              </td>
                              <td className="p-2.5">
                                {transStr ? (
                                  <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-900 border border-indigo-200/60 font-semibold text-[10px] inline-block max-w-xs">
                                    {transStr}
                                  </span>
                                ) : (
                                  <span className="text-slate-400 text-[11px]">-</span>
                                )}
                              </td>
                              <td className="p-2.5">
                                {st.hasAEE ? (
                                  <span className="px-2 py-0.5 rounded bg-purple-100 text-purple-800 font-bold text-[10px] inline-block">
                                    Sim {tipoAeeClean ? `(${tipoAeeClean})` : ''}
                                  </span>
                                ) : (
                                  <span className="text-slate-400 text-[11px]">Não</span>
                                )}
                              </td>
                              <td className="p-2.5">
                                {st.transporteEscolar ? (
                                  <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-bold text-[10px] inline-block">
                                    Sim {transpDetalhes.length > 0 ? `(${transpDetalhes.join(' - ')})` : ''}
                                  </span>
                                ) : (
                                  <span className="text-slate-400 text-[11px]">Não</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="bg-slate-50 p-4 rounded-xl text-center text-xs text-slate-500 border border-slate-200/80">
                    Nenhum aluno cadastrado diretamente nesta turma no relatório importado.
                  </div>
                )}
              </div>

            </div>

          </div>
        </div>
      )}

    </div>
  );
};
