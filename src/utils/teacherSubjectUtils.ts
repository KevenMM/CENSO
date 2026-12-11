import { ClassRecord, TeacherRecord, TeacherTurmaPair, StudentRecord } from '../types';

export interface ClassSubjectStatus {
  codigoTurma: string;
  nomeTurma: string;
  etapaEnsino: string;
  turno?: string;
  schoolName?: string;
  schoolInep?: string;
  assignedTeachersCount: number;
  auxiliaryOnlyCount?: number;
  assignedTeachers: {
    nome: string;
    cpf?: string;
    funcao?: string;
    situacaoFuncional: string;
    componentes: string[];
  }[];
  coveredSubjects: string[];
  missingSubjects: string[];
  expectedSubjects: string[];
  hasMissingTeacher: boolean;
  statusType: 'sem_docente' | 'materias_faltando' | 'ok';
  statusText: string;
  studentsCount: number;
}

const CORE_SUBJECTS_FUND2 = [
  'Língua Portuguesa',
  'Matemática',
  'Ciências',
  'História',
  'Geografia',
  'Educação Física',
  'Arte',
  'Língua Estrangeira (Inglês)'
];

const CORE_SUBJECTS_MEDIO = [
  'Língua Portuguesa',
  'Matemática',
  'Biologia',
  'Física',
  'Química',
  'História',
  'Geografia',
  'Filosofia',
  'Sociologia',
  'Educação Física',
  'Arte',
  'Língua Estrangeira (Inglês)'
];

function norm(str?: string): string {
  return (str || '')
    .replace(/°/g, 'º')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function cleanTurmaNameForMatch(rawTurma?: string): string {
  if (!rawTurma) return '';
  // Remove trailing parenthesized subject list added by display formatting, e.g. "6º ANO A (Matemática, Ciências)"
  let cleaned = rawTurma.replace(/\s*\([^)]*\)\s*$/g, '').trim();
  // Remove trailing stage suffixes if accidentally concatenated
  cleaned = cleaned
    .replace(/(?:,\s*|\s+)(?:Educação\s+Anos\s+Iniciais|Educação\s+Anos\s+Finais|Anos\s+Iniciais|Anos\s+Finais|Ensino\s+Fundamental|Educação\s+Infantil|Educação\s+Especial)/gi, '')
    .replace(/(?:,\s*|\s+)Educação$/gi, '')
    .replace(/,\s*$/g, '')
    .trim();
  // Preserve multi-grade class names with commas (e.g. "1º, 2º E 5º ANO")
  if (cleaned.includes(',') && !/\b[1-9]\s*(?:º|°|ª)?\s*,\s*[1-9]/.test(cleaned)) {
    cleaned = cleaned.split(',')[0].trim();
  }
  return norm(cleaned);
}

/**
 * Checks whether a professional role is strictly an Auxiliary / Support / Monitor role
 * rather than a Regent Teacher ("Docente").
 */
export function isAuxiliaryOrSupportRole(funcao?: string): boolean {
  const f = norm(funcao);
  if (!f) return false;
  if (f.includes('docente') || f.includes('professor')) return false;
  return (
    f.includes('auxiliar') ||
    f.includes('assistente educacional') ||
    f.includes('profissional de apoio') ||
    f.includes('apoio escolar') ||
    f.includes('cuidador') ||
    f.includes('interprete') ||
    f.includes('intérprete') ||
    f.includes('libras') ||
    f.includes('guia-interprete') ||
    f.includes('monitor')
  );
}

/**
 * Extracts all class links from a TeacherRecord (supporting both raw records and deduplicated records).
 */
export function getTeacherClassLinks(t: TeacherRecord): TeacherTurmaPair[] {
  const defaultComps =
    t.componentesCurriculares && t.componentesCurriculares.length > 0
      ? t.componentesCurriculares
      : t.componentesCurricularesRaw
      ? t.componentesCurricularesRaw.split(/[|,;]+/).map(c => c.trim()).filter(Boolean)
      : [];

  if (t.turmaCompPairs && t.turmaCompPairs.length > 0) {
    const canFallbackToTeacherCode = t.turmaCompPairs.length === 1;
    return t.turmaCompPairs.map(p => ({
      turma: p.turma,
      codigoTurma:
        p.codigoTurma ||
        (canFallbackToTeacherCode && cleanTurmaNameForMatch(p.turma) === cleanTurmaNameForMatch(t.nomeTurma)
          ? t.codigoTurma
          : undefined),
      schoolName: p.schoolName || t.schoolName,
      schoolInep: p.schoolInep || t.schoolInep,
      funcao: p.funcao || t.funcao,
      etapaEnsino: p.etapaEnsino || t.etapaEnsino,
      comps: p.comps && p.comps.length > 0 ? p.comps : defaultComps
    }));
  }

  const rawTurma = (t.nomeTurma || '').trim();
  if (!rawTurma || rawTurma.toLowerCase() === 'sem turma atribuída') {
    return [];
  }

  // If already formatted with '; ', split by ';'
  const parts = rawTurma.includes(';') ? rawTurma.split(';') : [rawTurma];
  return parts
    .map(part => {
      const trimmed = part.trim();
      if (!trimmed) return null;
      const parenMatch = trimmed.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
      const baseTurma = parenMatch ? parenMatch[1].trim() : trimmed;
      const parsedComps = parenMatch
        ? parenMatch[2].split(',').map(c => c.trim()).filter(Boolean)
        : defaultComps;
      return {
        turma: baseTurma,
        codigoTurma: parts.length === 1 ? t.codigoTurma : undefined,
        schoolName: t.schoolName,
        schoolInep: t.schoolInep,
        funcao: t.funcao,
        etapaEnsino: t.etapaEnsino,
        comps: parsedComps
      } as TeacherTurmaPair;
    })
    .filter((x): x is TeacherTurmaPair => x !== null);
}

/**
 * Matches all professionals linked to a specific ClassRecord, separating regent teachers from auxiliaries/support.
 */
export function matchTeachersToClass(
  cls: ClassRecord,
  teachers: TeacherRecord[]
): {
  allProfessionals: Array<{ teacher: TeacherRecord; pair: TeacherTurmaPair; componentes: string[]; funcao: string }>;
  regentTeachers: Array<{ teacher: TeacherRecord; pair: TeacherTurmaPair; componentes: string[]; funcao: string }>;
  auxiliaryProfessionals: Array<{ teacher: TeacherRecord; pair: TeacherTurmaPair; componentes: string[]; funcao: string }>;
} {
  const clsCode = (cls.codigoTurma || '').trim().toLowerCase();
  const clsNameNorm = cleanTurmaNameForMatch(cls.nomeTurma);
  const clsSchoolNorm = norm(cls.schoolName);

  const meta = `${norm(cls.nomeTurma)} ${norm(cls.etapaEnsino)} ${norm(cls.tipoTurma)}`;
  const isComplementarClass =
    !meta.includes('aee') &&
    (meta.includes('complementar') || meta.includes('mais educacao') || meta.includes('oficina'));

  const byPersonMap = new Map<
    string,
    {
      teacher: TeacherRecord;
      pair: TeacherTurmaPair;
      componentes: Set<string>;
      roles: Set<string>;
    }
  >();

  teachers.forEach(t => {
    const links = getTeacherClassLinks(t);
    links.forEach(link => {
      const linkCode = (link.codigoTurma || '').trim().toLowerCase();
      const linkNameNorm = cleanTurmaNameForMatch(link.turma);
      const linkSchoolNorm = norm(link.schoolName || t.schoolName);

      const sameSchool = !clsSchoolNorm || !linkSchoolNorm || clsSchoolNorm === linkSchoolNorm;
      let isMatch = false;
      if (clsCode && linkCode && clsCode === linkCode && (sameSchool || clsCode.length > 4)) {
        isMatch = true;
      } else if (clsNameNorm && linkNameNorm && clsNameNorm === linkNameNorm && sameSchool) {
        isMatch = true;
      }

      if (isMatch) {
        const personKey = (t.cpf || t.identificacaoUnica || norm(t.nome)).trim().toUpperCase();
        if (!byPersonMap.has(personKey)) {
          byPersonMap.set(personKey, {
            teacher: t,
            pair: link,
            componentes: new Set<string>(),
            roles: new Set<string>()
          });
        }
        const entry = byPersonMap.get(personKey)!;
        (link.comps || []).forEach(c => {
          if (c && c.trim()) entry.componentes.add(c.trim());
        });
        const roleStr = (link.funcao || t.funcao || 'Docente').trim();
        if (roleStr) entry.roles.add(roleStr);
      }
    });
  });

  const allProfessionals: Array<{ teacher: TeacherRecord; pair: TeacherTurmaPair; componentes: string[]; funcao: string }> = [];
  const regentTeachers: Array<{ teacher: TeacherRecord; pair: TeacherTurmaPair; componentes: string[]; funcao: string }> = [];
  const auxiliaryProfessionals: Array<{ teacher: TeacherRecord; pair: TeacherTurmaPair; componentes: string[]; funcao: string }> = [];

  byPersonMap.forEach(entry => {
    const rolesArr = Array.from(entry.roles);
    const combinedRole = rolesArr.join(' / ') || entry.teacher.funcao || 'Docente';
    const item = {
      teacher: entry.teacher,
      pair: entry.pair,
      componentes: Array.from(entry.componentes),
      funcao: combinedRole
    };
    allProfessionals.push(item);

    // Check if any role of this person in this class is a regent teacher (or monitor in Atividade Complementar, or has curricular components)
    const hasDocenteRole =
      item.componentes.length > 0 ||
      rolesArr.some(r => {
        const rNorm = norm(r);
        if (isComplementarClass && (rNorm.includes('monitor') || rNorm.includes('instrutor') || rNorm.includes('docente') || rNorm.includes('professor'))) {
          return true;
        }
        return !isAuxiliaryOrSupportRole(r);
      });

    if (hasDocenteRole) {
      regentTeachers.push(item);
    } else {
      auxiliaryProfessionals.push(item);
    }
  });

  return { allProfessionals, regentTeachers, auxiliaryProfessionals };
}

export function isSubjectCovered(subjectName: string, assignedComponentsNorm: Set<string>): boolean {
  const isPolivalente = Array.from(assignedComponentsNorm).some(c =>
    c.includes('regencia') || c.includes('polivalente') || c.includes('docente da educacao infantil') || c.includes('professor regente')
  );
  if (isPolivalente) return true;

  const sNorm = norm(subjectName);

  if (sNorm.includes('portuguesa') || sNorm.includes('portugues')) {
    return Array.from(assignedComponentsNorm).some(c => c.includes('portugues') || c.includes('lingua portuguesa') || c.includes('linguagem'));
  }
  if (sNorm.includes('matematica')) {
    return Array.from(assignedComponentsNorm).some(c => c.includes('matematica'));
  }
  if (sNorm.includes('ciencias')) {
    return Array.from(assignedComponentsNorm).some(c => c.includes('ciencia') || c.includes('biologia') || c.includes('fisica') || c.includes('quimica'));
  }
  if (sNorm.includes('biologia')) {
    return Array.from(assignedComponentsNorm).some(c => c.includes('biologia') || c.includes('ciencia'));
  }
  if (sNorm.includes('fisica') && !sNorm.includes('educacao')) {
    return Array.from(assignedComponentsNorm).some(c => (c.includes('fisica') && !c.includes('educacao')) || c.includes('ciencia'));
  }
  if (sNorm.includes('quimica')) {
    return Array.from(assignedComponentsNorm).some(c => c.includes('quimica') || c.includes('ciencia'));
  }
  if (sNorm.includes('historia')) {
    return Array.from(assignedComponentsNorm).some(c => c.includes('historia'));
  }
  if (sNorm.includes('geografia')) {
    return Array.from(assignedComponentsNorm).some(c => c.includes('geografia'));
  }
  if (sNorm.includes('educacao fisica')) {
    return Array.from(assignedComponentsNorm).some(c => c.includes('educacao fisica') || c.includes('ed. fisica') || c.includes('ed fisica'));
  }
  if (sNorm.includes('arte')) {
    return Array.from(assignedComponentsNorm).some(c => c.includes('arte') || c.includes('artes') || c.includes('artistica'));
  }
  if (sNorm.includes('ingles') || sNorm.includes('lingua estrangeira') || sNorm.includes('espanhol')) {
    return Array.from(assignedComponentsNorm).some(c => c.includes('ingles') || c.includes('estrangeira') || c.includes('espanhol') || c.includes('idioma'));
  }
  if (sNorm.includes('filosofia')) {
    return Array.from(assignedComponentsNorm).some(c => c.includes('filosofia') || c.includes('humanas'));
  }
  if (sNorm.includes('sociologia')) {
    return Array.from(assignedComponentsNorm).some(c => c.includes('sociologia') || c.includes('humanas'));
  }

  return Array.from(assignedComponentsNorm).some(c => c.includes(sNorm));
}

export function analyzeClassSubjectTeachers(
  classes: ClassRecord[],
  teachers: TeacherRecord[],
  students: StudentRecord[] = []
): {
  classStatuses: ClassSubjectStatus[];
  classesWithMissingTeachers: ClassSubjectStatus[];
  classesWithoutAnyTeacher: ClassSubjectStatus[];
  classesWithMissingSubjects: ClassSubjectStatus[];
  totalClassesAnalyzed: number;
  totalMissingSubjectCount: number;
} {
  // 1. Count students per class reliably (matching code or school + name)
  const getClassStudentCount = (c: ClassRecord): number => {
    const cCode = (c.codigoTurma || '').trim();
    const cName = cleanTurmaNameForMatch(c.nomeTurma);
    const cSchool = norm(c.schoolName);

    const matched = students.filter(st => {
      const sCode = (st.codigoTurma || '').trim();
      const sName = cleanTurmaNameForMatch(st.nomeTurma);
      const sSchool = norm(st.schoolName);

      const sameSchool = !cSchool || !sSchool || cSchool === sSchool;

      if (cCode && sCode && cCode === sCode && (sameSchool || cCode.length > 4)) return true;
      if (cName && sName && cName === sName && sameSchool) return true;

      return (
        st.allTurmas?.some(alt => {
          const aCode = (alt.codigoTurma || '').trim();
          const aName = cleanTurmaNameForMatch(alt.nomeTurma);
          if (cCode && aCode && cCode === aCode && (sameSchool || cCode.length > 4)) return true;
          if (cName && aName && cName === aName && sameSchool) return true;
          return false;
        }) || false
      );
    });

    return matched.length > 0 ? matched.length : c.qtdAlunosInformada || 0;
  };

  // 2. Unique Classes deduplication (preserving school separation)
  const uniqueClassesMap = new Map<string, ClassRecord>();
  classes.forEach(c => {
    const code = (c.codigoTurma || '').trim();
    const school = norm(c.schoolName);
    const name = cleanTurmaNameForMatch(c.nomeTurma);
    const key = code
      ? code.length > 4
        ? `code:${code}`
        : `code:${school}::${code}`
      : `name:${school}::${name}`;
    if (!uniqueClassesMap.has(key)) {
      uniqueClassesMap.set(key, c);
    }
  });

  const classStatuses: ClassSubjectStatus[] = [];

  uniqueClassesMap.forEach(c => {
    const { regentTeachers, auxiliaryProfessionals } = matchTeachersToClass(c, teachers);

    const assignedTeachersList = regentTeachers.map(rt => ({
      nome: rt.teacher.nome,
      cpf: rt.teacher.cpf,
      funcao: rt.funcao,
      situacaoFuncional: rt.teacher.situacaoFuncional || 'Docente',
      componentes: rt.componentes
    }));

    const assignedComponentsNorm = new Set<string>();
    assignedTeachersList.forEach(t => {
      t.componentes.forEach(comp => assignedComponentsNorm.add(norm(comp)));
    });

    const stCount = getClassStudentCount(c);

    // Detect stage expected subjects
    const stage = norm(c.etapaEnsino || '');
    const tName = norm(c.nomeTurma || '');
    const tType = norm(c.tipoTurma || '');
    const tAgregada = norm(c.etapaAgregada || '');
    const combinedClassMetaRaw = `${stage} ${tName} ${tType} ${tAgregada}`;
    const combinedClassMeta = combinedClassMetaRaw
      .replace(/\bde\s+9\s+anos\b/g, '')
      .replace(/\b9[\s\-]?anos\b/g, '')
      .replace(/\bnao\s+se\s+aplica\b/g, '');

    const isAEE =
      combinedClassMeta.includes('aee') ||
      combinedClassMeta.includes('atendimento educacional especializado') ||
      combinedClassMeta.includes('sala de recurso');

    const isComplementar =
      !isAEE &&
      (combinedClassMeta.includes('complementar') ||
        combinedClassMeta.includes('mais educacao') ||
        combinedClassMeta.includes('oficina'));

    let expectedSubjects: string[] = [];

    if (isAEE) {
      expectedSubjects = ['Atendimento Educacional Especializado (AEE)'];
    } else if (isComplementar) {
      expectedSubjects = ['Docente / Monitor de Atividade Complementar'];
    } else {
      const isMedio = /\bmedio\b/.test(stage) || /\bmedio\b/.test(tName);
      const isEJA =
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
        assignedTeachersList.length === 1 && assignedTeachersList[0].componentes.length >= 4;

      const isFund2Regular =
        !isEJA &&
        (combinedClassMeta.includes('anos finais') ||
          /\bfund(?:amental)?\s*(?:2|ii)\b/.test(combinedClassMeta) ||
          /\b(6|7|8|9)[ºª°]\b/.test(combinedClassMeta) ||
          /\b(6|7|8|9)[ºª°]?\s*(ano|serie)\b/.test(combinedClassMeta));

      if (isMedio) {
        expectedSubjects = [...CORE_SUBJECTS_MEDIO];
      } else if (isFund2Regular || (isEjaFinaisExplicit && !isEjaIniciaisExplicit && !hasPolivalenteTeacherInClass)) {
        expectedSubjects = [...CORE_SUBJECTS_FUND2];
      } else {
        expectedSubjects = ['Docente / Regência Geral'];
      }
    }

    const coveredSubjects: string[] = [];
    const missingSubjects: string[] = [];

    if (assignedTeachersList.length === 0) {
      missingSubjects.push(...expectedSubjects);
    } else {
      expectedSubjects.forEach(subj => {
        if (
          subj === 'Docente / Regência Geral' ||
          subj === 'Docente / Monitor de Atividade Complementar' ||
          subj === 'Atendimento Educacional Especializado (AEE)'
        ) {
          if (assignedTeachersList.length > 0) coveredSubjects.push(subj);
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

    const hasMissingTeacher = assignedTeachersList.length === 0 || missingSubjects.length > 0;
    let statusType: 'sem_docente' | 'materias_faltando' | 'ok' = 'ok';
    let statusText = 'Quadro docente completo';

    if (assignedTeachersList.length === 0) {
      statusType = 'sem_docente';
      if (auxiliaryProfessionals.length > 0) {
        statusText = `Sem docente regente (possui apenas ${auxiliaryProfessionals.length} Auxiliar/Apoio)`;
      } else {
        statusText = 'Sem docente vinculado';
      }
    } else if (missingSubjects.length > 0) {
      statusType = 'materias_faltando';
      statusText = `${missingSubjects.length} matéria(s) sem professor`;
    }

    classStatuses.push({
      codigoTurma: c.codigoTurma || '',
      nomeTurma: c.nomeTurma,
      etapaEnsino: c.etapaEnsino || 'Etapa não informada',
      turno: c.turno,
      schoolName: c.schoolName,
      schoolInep: c.schoolInep,
      assignedTeachersCount: assignedTeachersList.length,
      auxiliaryOnlyCount: auxiliaryProfessionals.length,
      assignedTeachers: assignedTeachersList,
      coveredSubjects,
      missingSubjects,
      expectedSubjects,
      hasMissingTeacher,
      statusType,
      statusText,
      studentsCount: stCount
    });
  });

  const classesWithMissingTeachers = classStatuses.filter(cs => cs.hasMissingTeacher);
  const classesWithoutAnyTeacher = classStatuses.filter(cs => cs.statusType === 'sem_docente');
  const classesWithMissingSubjects = classStatuses.filter(cs => cs.statusType === 'materias_faltando');

  let totalMissingSubjectCount = 0;
  classesWithMissingTeachers.forEach(cs => {
    totalMissingSubjectCount += cs.missingSubjects.length;
  });

  return {
    classStatuses,
    classesWithMissingTeachers,
    classesWithoutAnyTeacher,
    classesWithMissingSubjects,
    totalClassesAnalyzed: classStatuses.length,
    totalMissingSubjectCount
  };
}

export function getDeduplicatedTeachers(teachers: TeacherRecord[]): TeacherRecord[] {
  if (!teachers || teachers.length === 0) return [];

  const map = new Map<
    string,
    {
      primary: TeacherRecord;
      turmaCompPairs: TeacherTurmaPair[];
      allTurmas: Set<string>;
      allComps: Set<string>;
      situacaoFuncional: string;
      escolaridadeMax: string;
      posGraduacao: string;
      cpf: string;
      identificacaoUnica: string;
    }
  >();

  teachers.forEach(t => {
    const rawName = (t.nome || '').trim();
    if (!rawName) return;
    const key = (t.cpf || t.identificacaoUnica || rawName).trim().toUpperCase();

    const comps =
      t.componentesCurriculares && t.componentesCurriculares.length > 0
        ? t.componentesCurriculares
        : t.componentesCurricularesRaw
        ? t.componentesCurricularesRaw.split(/[|,;]+/).map(c => c.trim()).filter(Boolean)
        : [];

    const incomingPairs: TeacherTurmaPair[] = [];
    if (t.isDeduplicated && t.turmaCompPairs && t.turmaCompPairs.length > 0) {
      const canFallbackToTeacherCode = t.turmaCompPairs.length === 1;
      t.turmaCompPairs.forEach(p => {
        incomingPairs.push({
          turma: p.turma,
          codigoTurma:
            p.codigoTurma ||
            (canFallbackToTeacherCode && cleanTurmaNameForMatch(p.turma) === cleanTurmaNameForMatch(t.nomeTurma)
              ? t.codigoTurma
              : undefined),
          schoolName: p.schoolName || t.schoolName,
          schoolInep: p.schoolInep || t.schoolInep,
          funcao: p.funcao || t.funcao,
          etapaEnsino: p.etapaEnsino || t.etapaEnsino,
          comps: p.comps || []
        });
      });
    } else if (t.nomeTurma && t.nomeTurma.trim() && t.nomeTurma.trim().toLowerCase() !== 'sem turma atribuída') {
      // Raw record from CSV: t.nomeTurma is a single class name (do NOT split on commas because class names can contain commas!)
      const trimmedTurma = t.nomeTurma.trim();
      incomingPairs.push({
        turma: trimmedTurma,
        codigoTurma: t.codigoTurma,
        schoolName: t.schoolName,
        schoolInep: t.schoolInep,
        funcao: t.funcao,
        etapaEnsino: t.etapaEnsino,
        comps
      });
    }

    if (!map.has(key)) {
      const allTurmas = new Set<string>();
      incomingPairs.forEach(p => allTurmas.add(p.turma));
      const allComps = new Set<string>(comps);
      incomingPairs.forEach(p => p.comps.forEach(c => allComps.add(c)));

      map.set(key, {
        primary: t,
        turmaCompPairs: [...incomingPairs],
        allTurmas,
        allComps,
        situacaoFuncional: t.situacaoFuncional || '',
        escolaridadeMax: t.escolaridadeMax || '',
        posGraduacao: t.posGraduacao || '',
        cpf: t.cpf || '',
        identificacaoUnica: t.identificacaoUnica || ''
      });
    } else {
      const entry = map.get(key)!;
      incomingPairs.forEach(p => {
        entry.allTurmas.add(p.turma);
        entry.turmaCompPairs.push(p);
        p.comps.forEach(c => entry.allComps.add(c));
      });
      comps.forEach(c => entry.allComps.add(c));

      if (!entry.situacaoFuncional && t.situacaoFuncional) entry.situacaoFuncional = t.situacaoFuncional;
      if (!entry.escolaridadeMax && t.escolaridadeMax) entry.escolaridadeMax = t.escolaridadeMax;
      if (!entry.posGraduacao && t.posGraduacao) entry.posGraduacao = t.posGraduacao;
      if (!entry.cpf && t.cpf) entry.cpf = t.cpf;
      if (!entry.identificacaoUnica && t.identificacaoUnica) entry.identificacaoUnica = t.identificacaoUnica;
    }
  });

  return Array.from(map.values()).map(entry => {
    const turmaDisplayParts: string[] = [];
    const dedupedPairs: TeacherTurmaPair[] = [];

    if (entry.turmaCompPairs.length > 0) {
      const pairMap = new Map<
        string,
        {
          turma: string;
          codigoTurma?: string;
          schoolName?: string;
          schoolInep?: string;
          funcao?: string;
          etapaEnsino?: string;
          compsSet: Set<string>;
        }
      >();

      entry.turmaCompPairs.forEach(p => {
        const pairKey = `name:${norm(p.schoolName)}::${cleanTurmaNameForMatch(p.turma)}::${(p.codigoTurma || '').trim()}`;

        if (!pairMap.has(pairKey)) {
          pairMap.set(pairKey, {
            turma: p.turma,
            codigoTurma: p.codigoTurma,
            schoolName: p.schoolName,
            schoolInep: p.schoolInep,
            funcao: p.funcao,
            etapaEnsino: p.etapaEnsino,
            compsSet: new Set(p.comps)
          });
        } else {
          const existingP = pairMap.get(pairKey)!;
          if (!existingP.codigoTurma && p.codigoTurma) existingP.codigoTurma = p.codigoTurma;
          if (!existingP.schoolName && p.schoolName) existingP.schoolName = p.schoolName;
          if (!existingP.schoolInep && p.schoolInep) existingP.schoolInep = p.schoolInep;
          if (p.funcao && (!existingP.funcao || isAuxiliaryOrSupportRole(existingP.funcao))) {
            existingP.funcao = p.funcao;
          }
          p.comps.forEach(c => existingP.compsSet.add(c));
        }
      });

      pairMap.forEach(val => {
        const compList = Array.from(val.compsSet);
        dedupedPairs.push({
          turma: val.turma,
          codigoTurma: val.codigoTurma,
          schoolName: val.schoolName,
          schoolInep: val.schoolInep,
          funcao: val.funcao,
          etapaEnsino: val.etapaEnsino,
          comps: compList
        });

        if (compList.length > 0) {
          turmaDisplayParts.push(`${val.turma} (${compList.join(', ')})`);
        } else {
          turmaDisplayParts.push(val.turma);
        }
      });
    } else if (entry.allTurmas.size > 0) {
      turmaDisplayParts.push(Array.from(entry.allTurmas).join('; '));
    }

    const consolidatedTurmaStr = turmaDisplayParts.join('; ') || 'Sem turma atribuída';
    const consolidatedComps = Array.from(entry.allComps);

    return {
      ...entry.primary,
      isDeduplicated: true,
      turmaCompPairs: dedupedPairs,
      situacaoFuncional: entry.situacaoFuncional || entry.primary.situacaoFuncional,
      escolaridadeMax: entry.escolaridadeMax || entry.primary.escolaridadeMax,
      posGraduacao: entry.posGraduacao || entry.primary.posGraduacao,
      cpf: entry.cpf || entry.primary.cpf,
      identificacaoUnica: entry.identificacaoUnica || entry.primary.identificacaoUnica,
      nomeTurma: consolidatedTurmaStr,
      componentesCurriculares: consolidatedComps,
      componentesCurricularesRaw: consolidatedComps.join(', ')
    };
  });
}
