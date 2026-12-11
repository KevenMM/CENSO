import { ClassRecord, StudentRecord, TeacherRecord } from '../types';
import { hasDeficienciaOuAutismo, hasTranstornoAprendizagem } from './pcdUtils';
import { determineShift } from './csvParser';
import { cleanTurmaNameForMatch, getTeacherClassLinks } from './teacherSubjectUtils';
import { isClassAEE } from './integralComplementarUtils';

export interface SupportProfessionalClassLink {
  codigoTurma: string;
  nomeTurma: string;
  etapaEnsino: string;
  turno: 'Matutino' | 'Vespertino' | 'Noturno' | 'Integral' | 'Outro';
  diasHorarios?: string;
  schoolName?: string;
  inclusionStudentsCount: number;
}

export interface SupportProfessionalAuditItem {
  id: string;
  nome: string;
  cpf?: string;
  identificacaoUnica?: string;
  situacaoFuncional: string;
  escolaridadeMax: string;
  funcao: string;
  schoolNames: string[];
  linkedClasses: SupportProfessionalClassLink[];
  alertLevel: 'vermelho_mesmo_horario' | 'laranja_horarios_diferentes' | 'verde_unico';
  alertTitle: string;
  alertDescription: string;
  conflictShifts: string[];
  rawRecords: TeacherRecord[];
}

export interface InclusionClassSupportStatus {
  classRecord: ClassRecord;
  codigoTurma: string;
  nomeTurma: string;
  etapaEnsino: string;
  turno: 'Matutino' | 'Vespertino' | 'Noturno' | 'Integral' | 'Outro';
  diasHorarios?: string;
  schoolName?: string;
  totalStudents: number;
  inclusionStudents: StudentRecord[];
  pcdStudents: StudentRecord[];
  transtornosStudents: StudentRecord[];
  supportProfessionals: SupportProfessionalAuditItem[];
  statusLevel: 'vermelho_sem_apoio' | 'vermelho_conflito_horario' | 'laranja_multi_turno' | 'verde_ok';
  statusLabel: string;
  statusDetail: string;
}

export interface SupportProfessionalsAnalysis {
  totalSupportProfessionals: number;
  allSupportProfessionals: SupportProfessionalAuditItem[];
  professionalsSameShiftConflict: SupportProfessionalAuditItem[]; // RED alert
  professionalsDifferentShiftMulti: SupportProfessionalAuditItem[]; // ORANGE alert
  professionalsSingleClass: SupportProfessionalAuditItem[]; // GREEN

  totalInclusionClasses: number;
  allInclusionClasses: InclusionClassSupportStatus[];
  classesWithoutSupport: InclusionClassSupportStatus[]; // RED alert: turma com PCD/Transtorno sem profissional de apoio
  classesWithSameShiftConflict: InclusionClassSupportStatus[]; // RED alert: profissional em 2+ turmas no mesmo horário
  classesWithMultiShiftSupport: InclusionClassSupportStatus[]; // ORANGE alert: profissional em 2+ turmas em turnos diferentes
  classesCoveredOk: InclusionClassSupportStatus[]; // GREEN
}

function normStr(val?: string): string {
  return (val || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function isSupportProfessionalRole(funcao?: string): boolean {
  const f = normStr(funcao);
  return (
    f.includes('profissional de apoio escolar para aluno') ||
    (f.includes('profissional de apoio escolar') && f.includes('deficiencia'))
  );
}

export function analyzeSupportProfessionals(
  classes: ClassRecord[],
  teachers: TeacherRecord[],
  students: StudentRecord[]
): SupportProfessionalsAnalysis {
  // 1. Deduplicate classes by (codigoTurma) or (schoolName + cleanTurmaName)
  const uniqueClassesMap = new Map<string, ClassRecord>();
  classes.forEach(cls => {
    const schoolPrefix = normStr(cls.schoolName || '');
    const code = (cls.codigoTurma || '').trim();
    const name = cleanTurmaNameForMatch(cls.nomeTurma);
    if (!name && !code) return;

    const key = code
      ? code.length > 4
        ? `code:${code}`
        : `${schoolPrefix}::code:${code}`
      : `${schoolPrefix}::name:${name}`;
    if (!uniqueClassesMap.has(key)) {
      uniqueClassesMap.set(key, cls);
    }
  });

  const uniqueClasses = Array.from(uniqueClassesMap.values());

  // Build fast lookup maps for classes
  const classByCode = new Map<string, ClassRecord>();
  const classBySchoolAndCode = new Map<string, ClassRecord>();
  const classByNameAndSchool = new Map<string, ClassRecord>();
  const classByNameOnly = new Map<string, ClassRecord>();

  uniqueClasses.forEach(cls => {
    const code = (cls.codigoTurma || '').trim();
    const name = cleanTurmaNameForMatch(cls.nomeTurma);
    const school = normStr(cls.schoolName || '');

    if (code) {
      if (school) classBySchoolAndCode.set(`${school}::${code}`, cls);
      if (!classByCode.has(code)) classByCode.set(code, cls);
    }
    if (name) {
      classByNameAndSchool.set(`${school}::${name}`, cls);
      if (!classByNameOnly.has(name)) {
        classByNameOnly.set(name, cls);
      }
    }
  });

  // 2. Identify students with Deficiência/TEA or Transtornos per class (strictly scoped by code or school+name)
  const classStudentsMap = new Map<ClassRecord, StudentRecord[]>();
  uniqueClasses.forEach(cls => classStudentsMap.set(cls, []));

  students.forEach(st => {
    const school = normStr(st.schoolName || '');
    const matchedClasses = new Set<ClassRecord>();

    const tryMatchClass = (cod?: string, nome?: string) => {
      const cleanCode = (cod || '').trim();
      const cleanName = cleanTurmaNameForMatch(nome);
      if (cleanCode) {
        if (school && classBySchoolAndCode.has(`${school}::${cleanCode}`)) {
          matchedClasses.add(classBySchoolAndCode.get(`${school}::${cleanCode}`)!);
          return;
        }
        if ((cleanCode.length > 4 || !school) && classByCode.has(cleanCode)) {
          matchedClasses.add(classByCode.get(cleanCode)!);
          return;
        }
      }
      if (cleanName) {
        const bySchool = classByNameAndSchool.get(`${school}::${cleanName}`);
        if (bySchool) {
          matchedClasses.add(bySchool);
          return;
        }
        if (!school) {
          const byName = classByNameOnly.get(cleanName);
          if (byName) matchedClasses.add(byName);
        }
      }
    };

    tryMatchClass(st.codigoTurma, st.nomeTurma);
    if (st.allTurmas && st.allTurmas.length > 0) {
      st.allTurmas.forEach(t => tryMatchClass(t.codigoTurma, t.nomeTurma));
    }

    matchedClasses.forEach(cls => {
      const list = classStudentsMap.get(cls);
      if (list && !list.includes(st)) {
        list.push(st);
      }
    });
  });

  // 3. Filter and group Support Professionals ("Profissional de apoio escolar para aluno(a)s com deficiência")
  // Check both t.funcao and individual pair.funcao in case a professional has multiple records
  const supportRecords = teachers.filter(
    t =>
      isSupportProfessionalRole(t.funcao) ||
      (t.turmaCompPairs && t.turmaCompPairs.some(p => isSupportProfessionalRole(p.funcao)))
  );

  const profMap = new Map<
    string,
    {
      primary: TeacherRecord;
      schoolNames: Set<string>;
      linkedClassesMap: Map<string, SupportProfessionalClassLink>;
      rawRecords: TeacherRecord[];
    }
  >();

  supportRecords.forEach(t => {
    const key = (t.cpf || t.identificacaoUnica || normStr(t.nome)).trim().toUpperCase();
    if (!key) return;

    if (!profMap.has(key)) {
      profMap.set(key, {
        primary: t,
        schoolNames: new Set<string>(),
        linkedClassesMap: new Map<string, SupportProfessionalClassLink>(),
        rawRecords: []
      });
    }

    const entry = profMap.get(key)!;
    entry.rawRecords.push(t);
    if (t.schoolName) entry.schoolNames.add(t.schoolName);

    const links = getTeacherClassLinks(t);
    links.forEach(link => {
      // If teacher has mixed roles across classes, only include links where they act as support professional (or if primary role is support)
      if (!isSupportProfessionalRole(link.funcao || t.funcao) && !isSupportProfessionalRole(t.funcao)) {
        return;
      }

      const linkSchool = link.schoolName || t.schoolName || '';
      if (linkSchool) entry.schoolNames.add(linkSchool);

      const schoolNorm = normStr(linkSchool);
      const cCode = (link.codigoTurma || '').trim();
      const cName = cleanTurmaNameForMatch(link.turma);
      let matchedCls: ClassRecord | undefined;

      if (cCode) {
        if (schoolNorm && classBySchoolAndCode.has(`${schoolNorm}::${cCode}`)) {
          matchedCls = classBySchoolAndCode.get(`${schoolNorm}::${cCode}`);
        } else if ((cCode.length > 4 || !schoolNorm) && classByCode.has(cCode)) {
          matchedCls = classByCode.get(cCode);
        }
      }
      if (!matchedCls && cName) {
        matchedCls = classByNameAndSchool.get(`${schoolNorm}::${cName}`) || (!schoolNorm ? classByNameOnly.get(cName) : undefined);
      }

      const linkKey = matchedCls
        ? matchedCls.codigoTurma
          ? matchedCls.codigoTurma.trim().length > 4
            ? `code:${matchedCls.codigoTurma.trim()}`
            : `${normStr(matchedCls.schoolName)}::code:${matchedCls.codigoTurma.trim()}`
          : `${normStr(matchedCls.schoolName)}::${cleanTurmaNameForMatch(matchedCls.nomeTurma)}`
        : cCode
        ? cCode.length > 4
          ? `code:${cCode}`
          : `${schoolNorm}::code:${cCode}`
        : `${schoolNorm}::${cName}`;

      if (!entry.linkedClassesMap.has(linkKey)) {
        const shift = matchedCls
          ? matchedCls.turno && matchedCls.turno !== 'Outro'
            ? matchedCls.turno
            : determineShift(matchedCls.diasHorarios, matchedCls.nomeTurma, matchedCls.cargaHorariaTotal)
          : determineShift('', link.turma);

        const clsStudents = matchedCls ? classStudentsMap.get(matchedCls) || [] : [];
        const incCount = clsStudents.filter(
          s => hasDeficienciaOuAutismo(s) || hasTranstornoAprendizagem(s)
        ).length;

        entry.linkedClassesMap.set(linkKey, {
          codigoTurma: matchedCls?.codigoTurma || cCode || '',
          nomeTurma: matchedCls?.nomeTurma || link.turma,
          etapaEnsino: matchedCls?.etapaEnsino || link.etapaEnsino || t.etapaEnsino || '',
          turno: shift,
          diasHorarios: matchedCls?.diasHorarios,
          schoolName: matchedCls?.schoolName || linkSchool,
          inclusionStudentsCount: incCount
        });
      }
    });
  });

  // 4. Evaluate each Support Professional's schedule/shift conflict level
  const allSupportProfessionals: SupportProfessionalAuditItem[] = [];
  const classToSupportProfsMap = new Map<string, SupportProfessionalAuditItem[]>();

  profMap.forEach((entry, key) => {
    const linkedClasses = Array.from(entry.linkedClassesMap.values());
    const shiftCounts = new Map<string, SupportProfessionalClassLink[]>();

    linkedClasses.forEach(lc => {
      const sh = lc.turno || 'Matutino';
      if (!shiftCounts.has(sh)) shiftCounts.set(sh, []);
      shiftCounts.get(sh)!.push(lc);
    });

    const conflictShifts: string[] = [];
    shiftCounts.forEach((list, sh) => {
      if (list.length > 1) {
        conflictShifts.push(`${sh} (${list.length} turmas)`);
      }
    });

    if (
      conflictShifts.length === 0 &&
      linkedClasses.length > 1 &&
      shiftCounts.has('Integral') &&
      (shiftCounts.has('Matutino') || shiftCounts.has('Vespertino'))
    ) {
      conflictShifts.push('Integral + Turno Parcial sobreposto');
    }

    let alertLevel: 'vermelho_mesmo_horario' | 'laranja_horarios_diferentes' | 'verde_unico' = 'verde_unico';
    let alertTitle = 'Alocação em Turma Única';
    let alertDescription = 'Profissional vinculado a apenas 1 turma sem sobreposição de horário.';

    if (conflictShifts.length > 0) {
      alertLevel = 'vermelho_mesmo_horario';
      alertTitle = `Conflito de Horário (${conflictShifts.join(', ')})`;
      alertDescription = `Vinculado a ${linkedClasses.length} turmas com choque no mesmo turno/horário (${linkedClasses.map(c => `${c.nomeTurma} [${c.turno}]`).join(' + ')}).`;
    } else if (linkedClasses.length > 1) {
      alertLevel = 'laranja_horarios_diferentes';
      alertTitle = `Atuação em ${linkedClasses.length} Turmas (Turnos Diferentes)`;
      alertDescription = `Vinculado a ${linkedClasses.length} turmas em horários/turnos distintos (${linkedClasses.map(c => `${c.nomeTurma} [${c.turno}]`).join(' + ')}).`;
    }

    const auditItem: SupportProfessionalAuditItem = {
      id: key,
      nome: entry.primary.nome,
      cpf: entry.primary.cpf,
      identificacaoUnica: entry.primary.identificacaoUnica,
      situacaoFuncional: entry.primary.situacaoFuncional || 'Não informado',
      escolaridadeMax: entry.primary.escolaridadeMax || 'Não informada',
      funcao: 'Profissional de apoio escolar para aluno(a)s com deficiência',
      schoolNames: Array.from(entry.schoolNames),
      linkedClasses,
      alertLevel,
      alertTitle,
      alertDescription,
      conflictShifts,
      rawRecords: entry.rawRecords
    };

    allSupportProfessionals.push(auditItem);

    linkedClasses.forEach(lc => {
      const lcCode = (lc.codigoTurma || '').trim();
      const lcSchool = normStr(lc.schoolName);
      const byCodeKey = lcCode
        ? lcCode.length > 4
          ? `code:${lcCode}`
          : `code:${lcSchool}::${lcCode}`
        : '';
      const byNameKey = `name:${lcSchool}::${cleanTurmaNameForMatch(lc.nomeTurma)}`;

      [byCodeKey, byNameKey].filter(Boolean).forEach(k => {
        if (!classToSupportProfsMap.has(k)) classToSupportProfsMap.set(k, []);
        if (!classToSupportProfsMap.get(k)!.includes(auditItem)) {
          classToSupportProfsMap.get(k)!.push(auditItem);
        }
      });
    });
  });

  // 5. Evaluate every regular class that has students with Deficiência/TEA or Transtornos (excluding pure AEE rooms)
  const allInclusionClasses: InclusionClassSupportStatus[] = [];

  uniqueClasses.forEach(cls => {
    if (isClassAEE(cls)) return;

    const clsStudents = classStudentsMap.get(cls) || [];
    const pcdStudents = clsStudents.filter(s => hasDeficienciaOuAutismo(s));
    const transtornosStudents = clsStudents.filter(s => hasTranstornoAprendizagem(s));
    const inclusionStudents = clsStudents.filter(
      s => hasDeficienciaOuAutismo(s) || hasTranstornoAprendizagem(s)
    );

    if (inclusionStudents.length === 0) return;

    const clsCode = (cls.codigoTurma || '').trim();
    const clsSchool = normStr(cls.schoolName);
    const codeKey = clsCode
      ? clsCode.length > 4
        ? `code:${clsCode}`
        : `code:${clsSchool}::${clsCode}`
      : '';
    const nameKey = `name:${clsSchool}::${cleanTurmaNameForMatch(cls.nomeTurma)}`;

    const matchedProfsSet = new Set<SupportProfessionalAuditItem>();
    [codeKey, nameKey].filter(Boolean).forEach(k => {
      const found = classToSupportProfsMap.get(k);
      if (found) found.forEach(p => matchedProfsSet.add(p));
    });

    const supportProfessionals = Array.from(matchedProfsSet);
    const shift =
      cls.turno && cls.turno !== 'Outro'
        ? cls.turno
        : determineShift(cls.diasHorarios, cls.nomeTurma, cls.cargaHorariaTotal);

    let statusLevel: InclusionClassSupportStatus['statusLevel'] = 'verde_ok';
    let statusLabel = 'Com Profissional de Apoio';
    let statusDetail = `${supportProfessionals.length} profissional(is) de apoio vinculado(s) regularmente.`;

    if (supportProfessionals.length === 0) {
      statusLevel = 'vermelho_sem_apoio';
      statusLabel = 'Sem Profissional de Apoio';
      statusDetail = `Possui ${inclusionStudents.length} aluno(s) com Deficiência/Transtorno (${pcdStudents.length} PCD/TEA, ${transtornosStudents.length} Transtornos) e NENHUM Profissional de Apoio vinculado.`;
    } else if (supportProfessionals.some(p => p.alertLevel === 'vermelho_mesmo_horario')) {
      statusLevel = 'vermelho_conflito_horario';
      statusLabel = 'Conflito: Apoio no Mesmo Horário';
      const profNames = supportProfessionals
        .filter(p => p.alertLevel === 'vermelho_mesmo_horario')
        .map(p => p.nome)
        .join(', ');
      statusDetail = `Profissional de apoio (${profNames}) está vinculado a múltiplas turmas no mesmo turno/horário (${shift}).`;
    } else if (supportProfessionals.some(p => p.alertLevel === 'laranja_horarios_diferentes')) {
      statusLevel = 'laranja_multi_turno';
      statusLabel = 'Apoio em Múltiplas Turmas (Turnos Distintos)';
      const profNames = supportProfessionals
        .filter(p => p.alertLevel === 'laranja_horarios_diferentes')
        .map(p => p.nome)
        .join(', ');
      statusDetail = `Profissional de apoio (${profNames}) atua em mais de uma turma em turnos diferentes.`;
    }

    allInclusionClasses.push({
      classRecord: cls,
      codigoTurma: cls.codigoTurma || '',
      nomeTurma: cls.nomeTurma,
      etapaEnsino: cls.etapaEnsino || 'Etapa não informada',
      turno: shift,
      diasHorarios: cls.diasHorarios,
      schoolName: cls.schoolName,
      totalStudents: clsStudents.length || cls.qtdAlunosInformada || 0,
      inclusionStudents,
      pcdStudents,
      transtornosStudents,
      supportProfessionals,
      statusLevel,
      statusLabel,
      statusDetail
    });
  });

  // Sort by severity then by inclusion student count descending
  const severityWeight: Record<InclusionClassSupportStatus['statusLevel'], number> = {
    vermelho_sem_apoio: 4,
    vermelho_conflito_horario: 3,
    laranja_multi_turno: 2,
    verde_ok: 1
  };

  allInclusionClasses.sort((a, b) => {
    if (severityWeight[b.statusLevel] !== severityWeight[a.statusLevel]) {
      return severityWeight[b.statusLevel] - severityWeight[a.statusLevel];
    }
    return b.inclusionStudents.length - a.inclusionStudents.length;
  });

  return {
    totalSupportProfessionals: allSupportProfessionals.length,
    allSupportProfessionals,
    professionalsSameShiftConflict: allSupportProfessionals.filter(p => p.alertLevel === 'vermelho_mesmo_horario'),
    professionalsDifferentShiftMulti: allSupportProfessionals.filter(p => p.alertLevel === 'laranja_horarios_diferentes'),
    professionalsSingleClass: allSupportProfessionals.filter(p => p.alertLevel === 'verde_unico'),

    totalInclusionClasses: allInclusionClasses.length,
    allInclusionClasses,
    classesWithoutSupport: allInclusionClasses.filter(c => c.statusLevel === 'vermelho_sem_apoio'),
    classesWithSameShiftConflict: allInclusionClasses.filter(c => c.statusLevel === 'vermelho_conflito_horario'),
    classesWithMultiShiftSupport: allInclusionClasses.filter(c => c.statusLevel === 'laranja_multi_turno'),
    classesCoveredOk: allInclusionClasses.filter(c => c.statusLevel === 'verde_ok')
  };
}
