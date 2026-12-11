import { ClassRecord, StudentRecord, TeacherRecord } from '../types';
import { determineShift, parseHoursStr } from './csvParser';
import { hasDeficienciaOuAutismo, hasTranstornoAprendizagem, isInclusaoGeral } from './pcdUtils';
import { classifyStage, StageLabel } from './turmaUtils';
import { cleanTurmaNameForMatch, getDeduplicatedTeachers, matchTeachersToClass } from './teacherSubjectUtils';

export interface IntegralSchoolSummary {
  schoolName: string;
  totalSchoolStudents: number;
  totalIntegral: number;
  directIntegralX: number; // Turma Direta >= 35h
  composedIntegralY: number; // Regular + Complementar >= 35h
  integralPct: number;
  integralClassesCount: number;
  studentsList: StudentRecord[];
  directList: StudentRecord[];
  composedList: StudentRecord[];
}

export interface IntegralStageSummary {
  etapa: StageLabel;
  totalStageStudents: number;
  totalIntegral: number;
  directIntegralX: number;
  composedIntegralY: number;
  pctOfStage: number;
  studentsList: StudentRecord[];
  directList: StudentRecord[];
  composedList: StudentRecord[];
}

export interface ComplementarSchoolSummary {
  schoolName: string;
  uniqueStudentsCount: number;
  totalEnrollmentsCount: number;
  reachingIntegralCount: number;
  partialHoursCount: number;
  classesCount: number;
  teachersCount: number;
  studentsList: StudentRecord[];
  classesList: ClassRecord[];
}

export interface ComplementarClassDetail {
  classRecord: ClassRecord;
  codigoTurma: string;
  nomeTurma: string;
  schoolName: string;
  turno: 'Matutino' | 'Vespertino' | 'Noturno' | 'Integral' | 'Outro';
  diasHorarios: string;
  cargaHoraria: string;
  horasNumericas: number;
  students: StudentRecord[];
  teachers: TeacherRecord[];
  hasTeacher: boolean;
}

export interface IntegralAndComplementarAnalysis {
  // Curricular vs Exclusive AEE / Exclusive Complementar
  curricularRegularStudents: StudentRecord[];
  exclusiveAeeStudents: StudentRecord[];
  exclusiveComplementarStudents: StudentRecord[];
  exclusiveAeeOrComplementarStudents: StudentRecord[];

  // ==========================================
  // 1. TEMPO INTEGRAL (>= 35h)
  // ==========================================
  totalIntegralStudents: StudentRecord[];
  totalIntegralCount: number;
  totalIntegralPct: number;

  // Turma Regular Única Direta (>= 35h)
  directIntegralStudentsX: StudentRecord[];
  directIntegralCountX: number;

  // Turma Regular + Atividade Complementar (>= 35h)
  composedIntegralStudentsY: StudentRecord[];
  composedIntegralCountY: number;

  // Smart Audit: "Quase Integral" (Students with Regular + Complementar or multi-links between 25h and 34.9h)
  almostIntegralStudents: StudentRecord[];

  // Cross-tabulations for Integral
  integralRuralStudents: StudentRecord[];
  integralUrbanStudents: StudentRecord[];
  integralWithTransport: StudentRecord[];
  integralWithoutTransport: StudentRecord[];
  integralInclusionStudents: StudentRecord[];
  integralPcdStudents: StudentRecord[];
  integralTranstornosStudents: StudentRecord[];

  integralDirectClasses: ClassRecord[];
  integralTeachers: TeacherRecord[];
  integralBySchool: IntegralSchoolSummary[];
  integralByStage: IntegralStageSummary[];
  studentWeeklyHoursMap: Map<StudentRecord, number>;

  // ==========================================
  // 2. ATIVIDADE COMPLEMENTAR
  // ==========================================
  complementarUniqueStudents: StudentRecord[];
  complementarUniqueCount: number;
  complementarTotalEnrollments: number; // Total seats in complementary classes (1 student may attend 2+ distinct workshops)
  complementarMultiWorkshopStudents: StudentRecord[]; // Students in 2+ distinct complementary classes

  complementarReachingIntegral: StudentRecord[]; // >= 35h
  complementarRemainingPartial: StudentRecord[]; // < 35h
  complementarOnlyNoRegularClass: StudentRecord[]; // Students only in Complementar without regular class in the school

  // Smart Audits for Atividade Complementar
  complementarSameShiftConflictStudents: Array<{
    student: StudentRecord;
    regularTurma: string;
    regularShift: string;
    complementarTurma: string;
    complementarShift: string;
  }>;
  complementarClassesWithoutTeacher: ComplementarClassDetail[];

  // Cross-tabulations for Atividade Complementar
  complementarRuralStudents: StudentRecord[];
  complementarUrbanStudents: StudentRecord[];
  complementarWithTransport: StudentRecord[];
  complementarWithoutTransport: StudentRecord[];
  complementarInclusionStudents: StudentRecord[];
  complementarByOriginStage: Array<{
    etapa: StageLabel;
    count: number;
    reachingIntegral: number;
    partial: number;
    students: StudentRecord[];
  }>;

  complementarClassesDetails: ComplementarClassDetail[];
  complementarClassesRaw: ClassRecord[];
  complementarTeachers: TeacherRecord[];
  complementarBySchool: ComplementarSchoolSummary[];
}

function norm(val?: string): string {
  return (val || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function isClassAEE(cls?: Partial<ClassRecord>, extraText?: string): boolean {
  const combined = norm(`${cls?.nomeTurma || ''} ${cls?.etapaEnsino || ''} ${cls?.tipoTurma || ''} ${cls?.etapaAgregada || ''} ${extraText || ''}`);
  return (
    combined.includes('aee') ||
    combined.includes('atendimento educacional especializado') ||
    combined.includes('sala de recurso')
  );
}

const isStageRegularText = (txt?: string): boolean => {
  const t = norm(txt);
  if (!t || t.includes('nao se aplica')) return false;
  return (
    t.includes('creche') ||
    t.includes('pre-escola') ||
    t.includes('pre escola') ||
    t.includes('educacao infantil') ||
    t.includes('ensino fundamental') ||
    t.includes('anos iniciais') ||
    t.includes('anos finais') ||
    t.includes('eja') ||
    t.includes('jovens e adultos') ||
    t.includes('multi') ||
    /\b[1-9]\s*(º|°|ª|o|a)?\s*(ano|serie|periodo)\b/.test(t)
  );
};

export function isClassComplementar(cls?: Partial<ClassRecord>, extraText?: string): boolean {
  if (isClassAEE(cls, extraText)) return false;
  const tipoNorm = norm(cls?.tipoTurma || '');
  const etapaNorm = norm(`${cls?.etapaEnsino || ''} ${cls?.etapaAgregada || ''}`);
  const combined = norm(`${cls?.nomeTurma || ''} ${cls?.etapaEnsino || ''} ${cls?.tipoTurma || ''} ${cls?.etapaAgregada || ''} ${extraText || ''}`);

  // Explicit Educacenso / Censo complementar indicators always win
  if (
    tipoNorm.includes('complementar') ||
    etapaNorm.includes('complementar') ||
    etapaNorm.includes('nao se aplica') ||
    norm(extraText).includes('complementar') ||
    norm(extraText).includes('nao se aplica')
  ) {
    return true;
  }

  // If the class explicitly has a regular curricular stage (e.g., 5º Ano), don't classify as complementar just because its nickname contains 'oficina'
  const hasExplicitRegularStage = isStageRegularText(cls?.etapaEnsino) || isStageRegularText(cls?.etapaAgregada);
  if (!hasExplicitRegularStage) {
    if (
      combined.includes('complementar') ||
      combined.includes('mais educacao') ||
      combined.includes('oficina') ||
      combined.includes('contraturno')
    ) {
      return true;
    }
  }
  return false;
}

export function isClassDirectIntegral(cls: ClassRecord): boolean {
  if (isClassAEE(cls) || isClassComplementar(cls)) return false;
  if (cls.isIntegral || cls.turno === 'Integral') return true;
  const hrs = parseHoursStr(cls.cargaHorariaSemanal) ?? parseHoursStr(cls.cargaHorariaTotal);
  if (hrs !== undefined && hrs >= 35) return true;
  const sh = determineShift(cls.diasHorarios, cls.nomeTurma, cls.cargaHorariaTotal || cls.cargaHorariaSemanal);
  return sh === 'Integral';
}

export function analyzeIntegralAndComplementar(
  students: StudentRecord[] = [],
  classes: ClassRecord[] = [],
  teachers: TeacherRecord[] = []
): IntegralAndComplementarAnalysis {
  // 1. Deduplicate classes by (codigoTurma) or (schoolName + cleanTurmaName)
  const uniqueClassesMap = new Map<string, ClassRecord>();
  classes.forEach(cls => {
    const schoolPrefix = norm(cls.schoolName || '');
    const code = (cls.codigoTurma || '').trim();
    const name = cleanTurmaNameForMatch(cls.nomeTurma);
    if (!name && !code) return;
    const key = code
      ? (schoolPrefix && code.length <= 4 ? `code:${schoolPrefix}|${code}` : `code:${code}`)
      : `${schoolPrefix}::name:${name}`;
    if (!uniqueClassesMap.has(key)) {
      uniqueClassesMap.set(key, cls);
    }
  });

  const uniqueClasses = Array.from(uniqueClassesMap.values());

  const classByCode = new Map<string, ClassRecord>();
  const classBySchoolAndCode = new Map<string, ClassRecord>();
  const classBySchoolAndName = new Map<string, ClassRecord>();
  const classByNameOnly = new Map<string, ClassRecord>();

  uniqueClasses.forEach(cls => {
    const code = (cls.codigoTurma || '').trim();
    const name = cleanTurmaNameForMatch(cls.nomeTurma);
    const school = norm(cls.schoolName || '');
    if (code) {
      if (school) classBySchoolAndCode.set(`${school}::${code}`, cls);
      if (!classByCode.has(code)) classByCode.set(code, cls);
    }
    if (name) {
      classBySchoolAndName.set(`${school}::${name}`, cls);
      if (!classByNameOnly.has(name)) classByNameOnly.set(name, cls);
    }
  });

  const findClass = (schoolName?: string, cod?: string, nome?: string): ClassRecord | undefined => {
    const cCode = (cod || '').trim();
    const sNorm = norm(schoolName || '');
    if (cCode) {
      if (sNorm && classBySchoolAndCode.has(`${sNorm}::${cCode}`)) {
        return classBySchoolAndCode.get(`${sNorm}::${cCode}`);
      }
      if (cCode.length > 4 && classByCode.has(cCode)) {
        return classByCode.get(cCode);
      }
      if (!sNorm && classByCode.has(cCode)) {
        return classByCode.get(cCode);
      }
    }
    const cName = cleanTurmaNameForMatch(nome);
    if (!cName) return undefined;
    if (sNorm) {
      return classBySchoolAndName.get(`${sNorm}::${cName}`);
    }
    return classByNameOnly.get(cName);
  };

  // 2. Analyze each student's enrollments (Regular vs Complementar vs AEE)
  const curricularRegularStudents: StudentRecord[] = [];
  const rawExclusiveAeeStudents: StudentRecord[] = [];
  const exclusiveComplementarStudents: StudentRecord[] = [];
  const exclusiveAeeOrComplementarStudents: StudentRecord[] = [];

  const totalIntegralStudents: StudentRecord[] = [];
  const directIntegralStudentsX: StudentRecord[] = [];
  const composedIntegralStudentsY: StudentRecord[] = [];
  const almostIntegralStudents: StudentRecord[] = [];
  const studentWeeklyHoursMap = new Map<StudentRecord, number>();

  const complementarUniqueStudents: StudentRecord[] = [];
  const complementarMultiWorkshopStudents: StudentRecord[] = [];
  const complementarReachingIntegral: StudentRecord[] = [];
  const complementarRemainingPartial: StudentRecord[] = [];
  const complementarOnlyNoRegularClass: StudentRecord[] = [];
  let complementarTotalEnrollments = 0;

  const complementarSameShiftConflictStudents: Array<{
    student: StudentRecord;
    regularTurma: string;
    regularShift: string;
    complementarTurma: string;
    complementarShift: string;
  }> = [];

  const studentCompEnrollmentsMap = new Map<StudentRecord, number>();
  const complementarClassToStudentsMap = new Map<ClassRecord, StudentRecord[]>();
  uniqueClasses.forEach(cls => {
    if (isClassComplementar(cls)) {
      complementarClassToStudentsMap.set(cls, []);
    }
  });

  const isRegularCurricularStageText = isStageRegularText;

  students.forEach(st => {
    const rawLinks =
      st.allTurmas && st.allTurmas.length > 0
        ? st.allTurmas
        : [{ codigoTurma: st.codigoTurma, nomeTurma: st.nomeTurma, etapaEnsino: st.etapaEnsino, tipoAEE: st.tipoAEE }];

    // Deduplicate links of the same student so the exact same class is never counted twice
    const seenLinkKeys = new Set<string>();
    const links: typeof rawLinks = [];
    rawLinks.forEach(lnk => {
      const matchedCls = findClass(st.schoolName, lnk.codigoTurma, lnk.nomeTurma);
      const key = matchedCls?.codigoTurma
        ? `code:${matchedCls.codigoTurma.trim()}`
        : lnk.codigoTurma && lnk.codigoTurma.trim()
        ? `code:${lnk.codigoTurma.trim()}`
        : `name:${cleanTurmaNameForMatch(matchedCls?.nomeTurma || lnk.nomeTurma)}`;
      if (!seenLinkKeys.has(key)) {
        seenLinkKeys.add(key);
        links.push(lnk);
      }
    });

    const regularLinks: Array<{ link: typeof links[0]; cls?: ClassRecord; hours: number; shift: string }> = [];
    const complementarLinks: Array<{ link: typeof links[0]; cls?: ClassRecord; hours: number; shift: string }> = [];
    const aeeLinks: Array<{ link: typeof links[0]; cls?: ClassRecord }> = [];

    links.forEach(lnk => {
      const matchedCls = findClass(st.schoolName, lnk.codigoTurma, lnk.nomeTurma);
      const classAndLinkStage = `${matchedCls?.etapaEnsino || ''} ${lnk.etapaEnsino || ''}`;
      const classAndLinkName = `${matchedCls?.nomeTurma || ''} ${lnk.nomeTurma || ''}`;
      const hasRegularStage =
        isRegularCurricularStageText(classAndLinkStage) &&
        !isClassAEE(matchedCls, classAndLinkName) &&
        !isClassComplementar(matchedCls, classAndLinkName);

      const isAee =
        !hasRegularStage &&
        isClassAEE(matchedCls, `${lnk.nomeTurma || ''} ${lnk.etapaEnsino || ''} ${lnk.tipoAEE || ''}`);
      const isComp = !hasRegularStage && !isAee && isClassComplementar(matchedCls, `${lnk.nomeTurma || ''} ${lnk.etapaEnsino || ''}`);

      if (isAee) {
        aeeLinks.push({ link: lnk, cls: matchedCls });
      } else if (isComp) {
        const hrs =
          parseHoursStr(matchedCls?.cargaHorariaSemanal) ??
          parseHoursStr(matchedCls?.cargaHorariaTotal) ??
          lnk.totalHorasVinculo ??
          15;
        const sh = matchedCls
          ? matchedCls.turno && matchedCls.turno !== 'Outro'
            ? matchedCls.turno
            : determineShift(matchedCls.diasHorarios, matchedCls.nomeTurma, matchedCls.cargaHorariaTotal || matchedCls.cargaHorariaSemanal)
          : determineShift('', lnk.nomeTurma);
        complementarLinks.push({ link: lnk, cls: matchedCls, hours: hrs, shift: sh });

        if (matchedCls && complementarClassToStudentsMap.has(matchedCls)) {
          const list = complementarClassToStudentsMap.get(matchedCls)!;
          if (!list.includes(st)) list.push(st);
        }
      } else {
        const directInt = matchedCls ? isClassDirectIntegral(matchedCls) : false;
        const hrs =
          parseHoursStr(matchedCls?.cargaHorariaSemanal) ??
          parseHoursStr(matchedCls?.cargaHorariaTotal) ??
          lnk.totalHorasVinculo ??
          (directInt ? 35 : 20);
        const sh = matchedCls
          ? matchedCls.turno && matchedCls.turno !== 'Outro'
            ? matchedCls.turno
            : determineShift(matchedCls.diasHorarios, matchedCls.nomeTurma, matchedCls.cargaHorariaTotal || matchedCls.cargaHorariaSemanal)
          : determineShift('', lnk.nomeTurma);
        regularLinks.push({ link: lnk, cls: matchedCls, hours: hrs, shift: sh });
      }
    });

    if (regularLinks.length > 0) {
      curricularRegularStudents.push(st);
    } else {
      exclusiveAeeOrComplementarStudents.push(st);
      if (aeeLinks.length > 0 && complementarLinks.length === 0) {
        rawExclusiveAeeStudents.push(st);
      } else if (complementarLinks.length > 0 && aeeLinks.length === 0) {
        exclusiveComplementarStudents.push(st);
      } else if (aeeLinks.length > 0) {
        rawExclusiveAeeStudents.push(st);
      }
    }

    const hasComplementar = complementarLinks.length > 0;
    const hasRegular = regularLinks.length > 0;

    const regularMaxHours = regularLinks.reduce((max, r) => Math.max(max, r.hours), 0);
    const complementarSumHours = complementarLinks.reduce((sum, c) => sum + c.hours, 0);
    const totalCalculatedHours = Math.max(st.totalHorasVinculo || 0, regularMaxHours + complementarSumHours);

    const hasDirectIntegralRegularClass = regularLinks.some(
      r => r.hours >= 35 || r.shift === 'Integral' || (r.cls && isClassDirectIntegral(r.cls))
    );

    const hasKnownUnder35Hours =
      (st.totalHorasVinculo !== undefined && st.totalHorasVinculo > 0 && st.totalHorasVinculo < 35) ||
      (totalCalculatedHours > 0 && totalCalculatedHours < 35);

    const isStudentIntegral =
      totalCalculatedHours >= 35 ||
      hasDirectIntegralRegularClass ||
      (hasRegular && hasComplementar && regularMaxHours + complementarSumHours >= 35) ||
      (!!st.isIntegral && !hasKnownUnder35Hours);

    const resolvedDisplayHours = totalCalculatedHours > 0 ? totalCalculatedHours : (isStudentIntegral ? 35 : 0);
    studentWeeklyHoursMap.set(st, resolvedDisplayHours);

    if (isStudentIntegral) {
      totalIntegralStudents.push(st);
      if (hasComplementar && !hasDirectIntegralRegularClass) {
        composedIntegralStudentsY.push(st);
      } else if (hasDirectIntegralRegularClass) {
        directIntegralStudentsX.push(st);
      } else if (hasComplementar) {
        composedIntegralStudentsY.push(st);
      } else {
        directIntegralStudentsX.push(st);
      }
    } else if ((hasComplementar || links.length > 1) && totalCalculatedHours >= 25 && totalCalculatedHours < 35) {
      almostIntegralStudents.push(st);
    }

    // Atividade Complementar Metrics
    if (hasComplementar) {
      complementarUniqueStudents.push(st);
      complementarTotalEnrollments += complementarLinks.length;
      studentCompEnrollmentsMap.set(st, complementarLinks.length);

      if (complementarLinks.length > 1) {
        complementarMultiWorkshopStudents.push(st);
      }

      if (isStudentIntegral) {
        complementarReachingIntegral.push(st);
      } else {
        complementarRemainingPartial.push(st);
      }

      if (!hasRegular) {
        complementarOnlyNoRegularClass.push(st);
      } else {
        let addedConflict = false;
        for (const reg of regularLinks) {
          if (addedConflict) break;
          for (const comp of complementarLinks) {
            if (
              reg.shift !== 'Outro' &&
              comp.shift !== 'Outro' &&
              reg.shift === comp.shift &&
              reg.shift !== 'Integral'
            ) {
              complementarSameShiftConflictStudents.push({
                student: st,
                regularTurma: reg.link.nomeTurma,
                regularShift: reg.shift,
                complementarTurma: comp.link.nomeTurma,
                complementarShift: comp.shift
              });
              addedConflict = true;
              break;
            }
          }
        }
      }
    }
  });

  // 3. Map Teachers to Classes using unified matcher (supports turmaCompPairs, class codes, and school scope)
  const classTeachersMap = new Map<ClassRecord, TeacherRecord[]>();
  uniqueClasses.forEach(cls => {
    const matched = matchTeachersToClass(cls, teachers);
    classTeachersMap.set(
      cls,
      matched.allProfessionals.map(p => p.teacher)
    );
  });

  // 4. Integral Direct Classes & Teachers
  const integralDirectClasses = uniqueClasses.filter(cls => isClassDirectIntegral(cls));
  const integralTeachersRaw: TeacherRecord[] = [];
  integralDirectClasses.forEach(cls => {
    const tList = classTeachersMap.get(cls) || [];
    tList.forEach(t => integralTeachersRaw.push(t));
  });
  const integralTeachers = getDeduplicatedTeachers(integralTeachersRaw);

  // 5. Complementar Classes & Teachers
  const complementarClassesRaw = uniqueClasses.filter(cls => isClassComplementar(cls));
  const complementarTeachersRaw: TeacherRecord[] = [];
  const complementarClassesDetails: ComplementarClassDetail[] = complementarClassesRaw.map(cls => {
    const stList = complementarClassToStudentsMap.get(cls) || [];
    const rawT = classTeachersMap.get(cls) || [];
    rawT.forEach(t => complementarTeachersRaw.push(t));
    const dedupT = getDeduplicatedTeachers(rawT);
    const hrs = parseHoursStr(cls.cargaHorariaSemanal) ?? parseHoursStr(cls.cargaHorariaTotal) ?? 15;
    const shift =
      cls.turno && cls.turno !== 'Outro'
        ? cls.turno
        : determineShift(cls.diasHorarios, cls.nomeTurma, cls.cargaHorariaTotal || cls.cargaHorariaSemanal);

    const totalMins = Math.round(hrs * 60);
    const hInt = Math.floor(totalMins / 60);
    const mInt = totalMins % 60;
    const formattedHrs = mInt > 0 ? `${hInt}h${mInt < 10 ? '0' : ''}${mInt}` : `${hInt}h`;

    return {
      classRecord: cls,
      codigoTurma: cls.codigoTurma || '',
      nomeTurma: cls.nomeTurma,
      schoolName: cls.schoolName || 'Escola Selecionada',
      turno: shift,
      diasHorarios: cls.diasHorarios && cls.diasHorarios !== '--' ? cls.diasHorarios : 'Horário não informado',
      cargaHoraria: formattedHrs,
      horasNumericas: hrs,
      students: stList,
      teachers: dedupT,
      hasTeacher: dedupT.length > 0 || (cls.qtdProfissionaisInformada !== undefined && cls.qtdProfissionaisInformada > 0)
    };
  });

  const complementarTeachers = getDeduplicatedTeachers(complementarTeachersRaw);
  const complementarClassesWithoutTeacher = complementarClassesDetails.filter(d => !d.hasTeacher);

  // 6. Group Integral by School
  const schoolMapIntegral = new Map<
    string,
    {
      allStudents: StudentRecord[];
      integralStudents: StudentRecord[];
      directList: StudentRecord[];
      composedList: StudentRecord[];
      integralClassesCount: number;
    }
  >();

  students.forEach(st => {
    const sName = st.schoolName || 'Rede / Escola Selecionada';
    if (!schoolMapIntegral.has(sName)) {
      schoolMapIntegral.set(sName, {
        allStudents: [],
        integralStudents: [],
        directList: [],
        composedList: [],
        integralClassesCount: 0
      });
    }
    schoolMapIntegral.get(sName)!.allStudents.push(st);
  });

  directIntegralStudentsX.forEach(st => {
    const sName = st.schoolName || 'Rede / Escola Selecionada';
    const entry = schoolMapIntegral.get(sName);
    if (entry) {
      entry.integralStudents.push(st);
      entry.directList.push(st);
    }
  });

  composedIntegralStudentsY.forEach(st => {
    const sName = st.schoolName || 'Rede / Escola Selecionada';
    const entry = schoolMapIntegral.get(sName);
    if (entry) {
      entry.integralStudents.push(st);
      entry.composedList.push(st);
    }
  });

  integralDirectClasses.forEach(cls => {
    const sName = cls.schoolName || 'Rede / Escola Selecionada';
    const entry = schoolMapIntegral.get(sName);
    if (entry) entry.integralClassesCount++;
  });

  const integralBySchool: IntegralSchoolSummary[] = Array.from(schoolMapIntegral.entries())
    .map(([schoolName, val]) => ({
      schoolName,
      totalSchoolStudents: val.allStudents.length,
      totalIntegral: val.integralStudents.length,
      directIntegralX: val.directList.length,
      composedIntegralY: val.composedList.length,
      integralPct: val.allStudents.length ? Math.round((val.integralStudents.length / val.allStudents.length) * 100) : 0,
      integralClassesCount: val.integralClassesCount,
      studentsList: val.integralStudents,
      directList: val.directList,
      composedList: val.composedList
    }))
    .filter(item => item.totalIntegral > 0)
    .sort((a, b) => b.totalIntegral - a.totalIntegral);

  // 7. Group Integral by Stage
  const stageLabels: StageLabel[] = [
    'Ed. Infantil',
    'Anos Iniciais',
    'Anos Finais',
    'Ensino Médio',
    'EJA',
    'Atividade Complementar',
    'AEE / Ed. Especial',
    'Outros'
  ];

  const integralByStage: IntegralStageSummary[] = stageLabels
    .map(etapa => {
      const stageAll = students.filter(s => classifyStage(s.etapaEnsino, s.nomeTurma, s.allTurmas, s.etapaVinculoMulti) === etapa);
      const directList = directIntegralStudentsX.filter(
        s => classifyStage(s.etapaEnsino, s.nomeTurma, s.allTurmas, s.etapaVinculoMulti) === etapa
      );
      const composedList = composedIntegralStudentsY.filter(
        s => classifyStage(s.etapaEnsino, s.nomeTurma, s.allTurmas, s.etapaVinculoMulti) === etapa
      );
      const totalList = [...directList, ...composedList];

      return {
        etapa,
        totalStageStudents: stageAll.length,
        totalIntegral: totalList.length,
        directIntegralX: directList.length,
        composedIntegralY: composedList.length,
        pctOfStage: stageAll.length ? Math.round((totalList.length / stageAll.length) * 100) : 0,
        studentsList: totalList,
        directList,
        composedList
      };
    })
    .filter(item => item.totalIntegral > 0);

  // 8. Group Atividade Complementar by School
  const totalIntegralSet = new Set<StudentRecord>(totalIntegralStudents);
  const schoolMapComp = new Map<
    string,
    {
      students: StudentRecord[];
      enrollments: number;
      reachingIntegral: number;
      partial: number;
      classes: ClassRecord[];
      teachersRaw: TeacherRecord[];
    }
  >();

  complementarUniqueStudents.forEach(st => {
    const sName = st.schoolName || 'Rede / Escola Selecionada';
    if (!schoolMapComp.has(sName)) {
      schoolMapComp.set(sName, {
        students: [],
        enrollments: 0,
        reachingIntegral: 0,
        partial: 0,
        classes: [],
        teachersRaw: []
      });
    }
    const entry = schoolMapComp.get(sName)!;
    entry.students.push(st);
    entry.enrollments += studentCompEnrollmentsMap.get(st) ?? 1;
    if (totalIntegralSet.has(st)) entry.reachingIntegral++;
    else entry.partial++;
  });

  complementarClassesDetails.forEach(cd => {
    const sName = cd.schoolName || 'Rede / Escola Selecionada';
    if (!schoolMapComp.has(sName)) {
      schoolMapComp.set(sName, {
        students: [],
        enrollments: 0,
        reachingIntegral: 0,
        partial: 0,
        classes: [],
        teachersRaw: []
      });
    }
    const entry = schoolMapComp.get(sName)!;
    entry.classes.push(cd.classRecord);
    cd.teachers.forEach(t => entry.teachersRaw.push(t));
  });

  const complementarBySchool: ComplementarSchoolSummary[] = Array.from(schoolMapComp.entries())
    .map(([schoolName, val]) => ({
      schoolName,
      uniqueStudentsCount: val.students.length,
      totalEnrollmentsCount: val.enrollments || val.students.length,
      reachingIntegralCount: val.reachingIntegral,
      partialHoursCount: val.partial,
      classesCount: val.classes.length,
      teachersCount: getDeduplicatedTeachers(val.teachersRaw).length,
      studentsList: val.students,
      classesList: val.classes
    }))
    .filter(item => item.uniqueStudentsCount > 0 || item.classesCount > 0)
    .sort((a, b) => b.uniqueStudentsCount - a.uniqueStudentsCount);

  // 9. Group Atividade Complementar by Origin Regular Stage
  const complementarByOriginStage = stageLabels
    .map(etapa => {
      const list = complementarUniqueStudents.filter(
        s => classifyStage(s.etapaEnsino, s.nomeTurma, s.allTurmas, s.etapaVinculoMulti) === etapa
      );
      const reaching = list.filter(s => totalIntegralSet.has(s)).length;
      return {
        etapa,
        count: list.length,
        reachingIntegral: reaching,
        partial: list.length - reaching,
        students: list
      };
    })
    .filter(item => item.count > 0);

  // Filter out from rawExclusiveAeeStudents any student who already has a regular curricular enrollment in another school in the current selection
  const regularStudentIds = new Set<string>();
  const regularStudentCpfs = new Set<string>();
  const regularStudentNamesDob = new Set<string>();
  curricularRegularStudents.forEach(regSt => {
    const inep = (regSt.identificacaoUnica || '').trim();
    if (inep) regularStudentIds.add(inep);
    const cpf = (regSt.cpf || '').replace(/\D/g, '');
    if (cpf.length === 11) regularStudentCpfs.add(cpf);
    const nm = norm(regSt.nome);
    const dob = (regSt.dataNascimento || '').trim();
    if (nm) regularStudentNamesDob.add(`${nm}|${dob}`);
  });

  const exclusiveAeeStudents = rawExclusiveAeeStudents.filter(st => {
    const inep = (st.identificacaoUnica || '').trim();
    if (inep && regularStudentIds.has(inep)) return false;
    const cpf = (st.cpf || '').replace(/\D/g, '');
    if (cpf.length === 11 && regularStudentCpfs.has(cpf)) return false;
    const nm = norm(st.nome);
    const dob = (st.dataNascimento || '').trim();
    if (nm && regularStudentNamesDob.has(`${nm}|${dob}`)) return false;
    return true;
  });

  return {
    curricularRegularStudents,
    exclusiveAeeStudents,
    exclusiveComplementarStudents,
    exclusiveAeeOrComplementarStudents,

    totalIntegralStudents,
    totalIntegralCount: totalIntegralStudents.length,
    totalIntegralPct: students.length ? Math.round((totalIntegralStudents.length / students.length) * 100) : 0,

    directIntegralStudentsX,
    directIntegralCountX: directIntegralStudentsX.length,

    composedIntegralStudentsY,
    composedIntegralCountY: composedIntegralStudentsY.length,

    almostIntegralStudents,

    integralRuralStudents: totalIntegralStudents.filter(s => norm(s.zonaResidencia).includes('rural')),
    integralUrbanStudents: totalIntegralStudents.filter(s => !norm(s.zonaResidencia).includes('rural')),
    integralWithTransport: totalIntegralStudents.filter(s => s.transporteEscolar),
    integralWithoutTransport: totalIntegralStudents.filter(s => !s.transporteEscolar),
    integralInclusionStudents: totalIntegralStudents.filter(s => isInclusaoGeral(s)),
    integralPcdStudents: totalIntegralStudents.filter(s => hasDeficienciaOuAutismo(s)),
    integralTranstornosStudents: totalIntegralStudents.filter(s => hasTranstornoAprendizagem(s)),

    integralDirectClasses,
    integralTeachers,
    integralBySchool,
    integralByStage,
    studentWeeklyHoursMap,

    complementarUniqueStudents,
    complementarUniqueCount: complementarUniqueStudents.length,
    complementarTotalEnrollments,
    complementarMultiWorkshopStudents,
    complementarReachingIntegral,
    complementarRemainingPartial,
    complementarOnlyNoRegularClass,
    complementarSameShiftConflictStudents,
    complementarClassesWithoutTeacher,

    complementarRuralStudents: complementarUniqueStudents.filter(s => norm(s.zonaResidencia).includes('rural')),
    complementarUrbanStudents: complementarUniqueStudents.filter(s => !norm(s.zonaResidencia).includes('rural')),
    complementarWithTransport: complementarUniqueStudents.filter(s => s.transporteEscolar),
    complementarWithoutTransport: complementarUniqueStudents.filter(s => !s.transporteEscolar),
    complementarInclusionStudents: complementarUniqueStudents.filter(s => isInclusaoGeral(s)),
    complementarByOriginStage,

    complementarClassesDetails,
    complementarClassesRaw,
    complementarTeachers,
    complementarBySchool
  };
}
