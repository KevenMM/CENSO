import React, { useState, useMemo } from 'react';
import { SchoolDataset, StudentRecord, TeacherRecord, ClassRecord, ReportHeaderConfig, ActiveTab } from '../../types';
import { getSaebApplicantsCount, isSaebEligibleStudent } from '../../utils/saebUtils';
import { getPcdBreakdown, getDetailedDiagnosticCategories, getSaebResourceBreakdown } from '../../utils/pcdUtils';
import { determineShift, fixMojibake, fixMojibakeDeep } from '../../utils/csvParser';
import { classifyStage, StageLabel } from '../../utils/turmaUtils';
import { analyzeClassSubjectTeachers, ClassSubjectStatus, cleanTurmaNameForMatch, getDeduplicatedTeachers } from '../../utils/teacherSubjectUtils';
import { analyzeSupportProfessionals } from '../../utils/supportProfessionalUtils';
import { analyzeIntegralAndComplementar, isClassAEE, isClassComplementar, isClassDirectIntegral } from '../../utils/integralComplementarUtils';
import { InteractiveDrilldownModal } from '../InteractiveDrilldownModal';
import { OfficialStageModalitiesPanel } from '../OfficialStageModalitiesPanel';
import { SeriesNumericReportPanel } from '../SeriesNumericReportPanel';
import { 
  Users, 
  GraduationCap, 
  School, 
  Bus, 
  HeartHandshake, 
  ShieldCheck, 
  PieChart as PieIcon, 
  Sparkles,
  MapPin,
  Clock,
  BookOpen,
  Award,
  Accessibility,
  UserCheck,
  GitFork,
  ArrowRightLeft,
  Filter,
  CheckCircle2,
  Briefcase,
  GraduationCap as GradIcon,
  AlertTriangle,
  AlertCircle,
  HelpCircle,
  Info,
  Layers,
  UserX,
  Activity,
  Brain,
  ClipboardList,
  Building,
  ArrowUpRight,
  Sun,
  Puzzle,
  ShieldAlert
} from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, PieChart, Pie, Cell, Legend, CartesianGrid } from 'recharts';

interface OverviewTabProps {
  dataset: SchoolDataset;
  schoolName: string;
  headerConfig?: ReportHeaderConfig;
  onSelectStudentDetail?: (student: StudentRecord) => void;
  onNavigateTab?: (tab: ActiveTab) => void;
}

export const OverviewTab: React.FC<OverviewTabProps> = ({
  dataset: rawDataset,
  schoolName: rawSchoolName,
  headerConfig,
  onSelectStudentDetail,
  onNavigateTab
}) => {
  const dataset = useMemo(() => fixMojibakeDeep(rawDataset), [rawDataset]);
  const schoolName = useMemo(() => fixMojibake(rawSchoolName), [rawSchoolName]);
  const [overviewTeacherMode, setOverviewTeacherMode] = useState<'por_escola' | 'cpf_unico'>('por_escola');

  // Modal drilldown state
  const [drilldownModal, setDrilldownModal] = useState<{
    isOpen: boolean;
    title: string;
    subtitle?: string;
    type: 'alunos' | 'profissionais' | 'turmas';
    students?: StudentRecord[];
    teachers?: TeacherRecord[];
    initialTeacherMode?: 'por_escola' | 'cpf_unico' | 'compartilhados';
    classes?: ClassRecord[];
    classStatuses?: ClassSubjectStatus[];
  }>({
    isOpen: false,
    title: '',
    type: 'alunos',
    students: []
  });

  // Calculate teacher allocations by class & missing subject teachers
  const teacherSubjectAnalysis = useMemo(() => {
    return analyzeClassSubjectTeachers(dataset.classes, dataset.teachers, dataset.students);
  }, [dataset.classes, dataset.teachers, dataset.students]);

  // Calculate Support Professionals audit (Profissional de apoio escolar para aluno(a)s com deficiência)
  const supportAnalysis = useMemo(() => {
    return analyzeSupportProfessionals(dataset.classes, dataset.teachers, dataset.students);
  }, [dataset.classes, dataset.teachers, dataset.students]);

  // Calculate Integral (35h+ = X + Y) and Atividade Complementar analysis
  const integralCompAnalysis = useMemo(() => {
    return analyzeIntegralAndComplementar(dataset.students, dataset.classes, dataset.teachers);
  }, [dataset.students, dataset.classes, dataset.teachers]);

  const uniqueStudentsCount = dataset.students.length;
  const rawEnrollmentsCount = dataset.studentEnrollmentsCount || uniqueStudentsCount;
  const duplicateSeats = Math.max(0, rawEnrollmentsCount - uniqueStudentsCount);

  // ==========================================
  // 1. ZONA DE RESIDÊNCIA & TRANSPORTE ESCOLAR (CRUZAMENTOS COMPLETOS)
  // ==========================================
  const urbanList = dataset.students.filter(s => !(s.zonaResidencia || '').toLowerCase().includes('rural'));
  const ruralList = dataset.students.filter(s => (s.zonaResidencia || '').toLowerCase().includes('rural'));

  const transportYesList = dataset.students.filter(s => s.transporteEscolar);
  const transportNoList = dataset.students.filter(s => !s.transporteEscolar);

  // Cross 4 Groups: Zona x Transporte
  const ruralWithTransp = ruralList.filter(s => s.transporteEscolar);
  const ruralWithoutTransp = ruralList.filter(s => !s.transporteEscolar);
  const urbanWithTransp = urbanList.filter(s => s.transporteEscolar);
  const urbanWithoutTransp = urbanList.filter(s => !s.transporteEscolar);

  const ruralStudents = ruralList.length;
  const urbanStudents = urbanList.length;

  const ruralPct = uniqueStudentsCount ? Math.round((ruralStudents / uniqueStudentsCount) * 100) : 0;
  const urbanPct = uniqueStudentsCount ? Math.round((urbanStudents / uniqueStudentsCount) * 100) : 0;

  const transpYesPct = uniqueStudentsCount ? Math.round((transportYesList.length / uniqueStudentsCount) * 100) : 0;
  const transpNoPct = uniqueStudentsCount ? Math.round((transportNoList.length / uniqueStudentsCount) * 100) : 0;

  // Chart Data: Stacked Bar for Zona x Transporte
  const zoneTransportStackedData = [
    {
      zona: 'Zona Rural',
      comTransporte: ruralWithTransp.length,
      semTransporte: ruralWithoutTransp.length,
      total: ruralStudents,
      comTranspList: ruralWithTransp,
      semTranspList: ruralWithoutTransp
    },
    {
      zona: 'Zona Urbana',
      comTransporte: urbanWithTransp.length,
      semTransporte: urbanWithoutTransp.length,
      total: urbanStudents,
      comTranspList: urbanWithTransp,
      semTranspList: urbanWithoutTransp
    }
  ];

  // Stage classification for all students
  const stageStudentsMap: Record<StageLabel, StudentRecord[]> = {
    'Ed. Infantil': [],
    'Anos Iniciais': [],
    'Anos Finais': [],
    'Ensino Médio': [],
    'EJA': [],
    'Atividade Complementar': [],
    'AEE / Ed. Especial': [],
    'Outros': []
  };

  dataset.students.forEach(st => {
    const stage = classifyStage(st.etapaEnsino, st.nomeTurma, st.allTurmas, st.etapaVinculoMulti);
    stageStudentsMap[stage].push(st);
  });

  const activeStagesList = (Object.keys(stageStudentsMap) as StageLabel[])
    .filter(st => stageStudentsMap[st].length > 0);

  // Transport by Stage Data
  const transportByStageData = activeStagesList.map(stLabel => {
    const list = stageStudentsMap[stLabel];
    const comTransp = list.filter(s => s.transporteEscolar);
    const semTransp = list.filter(s => !s.transporteEscolar);
    return {
      etapa: stLabel,
      comTransporte: comTransp.length,
      semTransporte: semTransp.length,
      total: list.length,
      comTranspList: comTransp,
      semTranspList: semTransp,
      allList: list
    };
  });

  // Shift assignment map (school-aware + code-aware to prevent homonymous class collisions)
  const classShiftMap = new Map<string, 'Matutino' | 'Vespertino' | 'Noturno' | 'Integral' | 'Outro'>();
  dataset.classes.forEach(cls => {
    let s = determineShift(cls.diasHorarios, cls.nomeTurma, cls.cargaHorariaTotal);
    if (s === 'Outro' && cls.turno && cls.turno !== 'Outro') {
      s = cls.turno;
    }
    if (isClassDirectIntegral(cls) || (cls.cargaHorariaNumerica && cls.cargaHorariaNumerica >= 35) || cls.turno === 'Integral') {
      s = 'Integral';
    }
    const clsCode = (cls.codigoTurma || '').trim();
    const clsSchool = (cls.schoolName || '').trim().toLowerCase();
    const clsName = cleanTurmaNameForMatch(cls.nomeTurma);
    if (clsCode) classShiftMap.set(`code:${clsCode}`, s);
    if (clsName) {
      if (clsSchool) {
        classShiftMap.set(`school:${clsSchool}::${clsName}`, s);
      }
      if (!classShiftMap.has(`name:${clsName}`)) {
        classShiftMap.set(`name:${clsName}`, s);
      }
    }
  });

  const integralStudentIdSet = new Set(integralCompAnalysis.totalIntegralStudents.map(s => s.id));

  const shiftStudentsMap: Record<'Matutino' | 'Vespertino' | 'Noturno' | 'Integral', StudentRecord[]> = {
    Matutino: [],
    Vespertino: [],
    Noturno: [],
    Integral: []
  };

  const lookupClassShift = (school?: string, code?: string, nome?: string) => {
    const cCode = (code || '').trim();
    if (cCode && classShiftMap.has(`code:${cCode}`)) {
      return classShiftMap.get(`code:${cCode}`);
    }
    const cName = cleanTurmaNameForMatch(nome);
    if (!cName) return undefined;
    const cSchool = (school || '').trim().toLowerCase();
    if (cSchool && classShiftMap.has(`school:${cSchool}::${cName}`)) {
      return classShiftMap.get(`school:${cSchool}::${cName}`);
    }
    if (!cSchool && classShiftMap.has(`name:${cName}`)) {
      return classShiftMap.get(`name:${cName}`);
    }
    return classShiftMap.get(`name:${cName}`);
  };

  dataset.students.forEach(st => {
    let assignedShift: 'Matutino' | 'Vespertino' | 'Noturno' | 'Integral' = 'Matutino';
    if (integralStudentIdSet.has(st.id)) {
      assignedShift = 'Integral';
    } else {
      let studentShift = lookupClassShift(st.schoolName, st.codigoTurma, st.nomeTurma);

      if ((!studentShift || studentShift === 'Outro') && st.allTurmas) {
        for (const alt of st.allTurmas) {
          if (isClassAEE({ nomeTurma: alt.nomeTurma, etapaEnsino: alt.etapaEnsino })) continue;
          const matchS = lookupClassShift(alt.schoolName || st.schoolName, alt.codigoTurma, alt.nomeTurma);
          if (matchS && matchS !== 'Outro') {
            studentShift = matchS;
            break;
          }
        }
      }

      if (!studentShift || studentShift === 'Outro') {
        studentShift = determineShift(undefined, st.nomeTurma);
      }

      if (studentShift === 'Vespertino') assignedShift = 'Vespertino';
      else if (studentShift === 'Noturno') assignedShift = 'Noturno';
      else if (studentShift === 'Integral') assignedShift = 'Integral';
      else if (studentShift === 'Matutino') assignedShift = 'Matutino';
      else {
        const n = (st.nomeTurma || '').toUpperCase();
        if (n.includes('EJA') || n.includes('NOTURNO') || n.includes('NOITE')) assignedShift = 'Noturno';
        else if (
          n.includes('VESPERTINO') ||
          n.includes('TARDE') ||
          /\bPR[EÉ]\b/.test(n) ||
          n.includes('PRÉ-ESCOLA') ||
          n.includes('PRE-ESCOLA') ||
          n.includes('SOCIALIZACAO') ||
          n.includes('SOCIALIZAÇÃO')
        ) assignedShift = 'Vespertino';
        else assignedShift = 'Matutino';
      }
    }

    if (assignedShift in shiftStudentsMap) {
      shiftStudentsMap[assignedShift].push(st);
    }
  });

  // Transport by Shift Data
  const transportByShiftData = (['Matutino', 'Vespertino', 'Noturno', 'Integral'] as const).map(shKey => {
    const list = shiftStudentsMap[shKey];
    const comTransp = list.filter(s => s.transporteEscolar);
    const semTransp = list.filter(s => !s.transporteEscolar);
    return {
      turno: shKey,
      comTransporte: comTransp.length,
      semTransporte: semTransp.length,
      total: list.length,
      comTranspList: comTransp,
      semTranspList: semTransp,
      allList: list
    };
  }).filter(d => d.total > 0);

  // ==========================================
  // 2. EDUCAÇÃO ESPECIAL & INCLUSÃO (CRUZAMENTOS E AUDITORIA COMPLETA)
  // ==========================================
  const pcdBreakdown = getPcdBreakdown(dataset.students);
  const deficienciasCount = pcdBreakdown.educacaoEspecialCount;
  const transtornosCount = pcdBreakdown.transtornosCount;
  const aeeStudentsCount = pcdBreakdown.aeeCount;
  const uniqueInclusionCount = pcdBreakdown.uniqueInclusionCount;
  const uniqueInclusionList = pcdBreakdown.uniqueInclusionStudents;

  const deficienciasList = pcdBreakdown.educacaoEspecialStudents;
  const transtornosList = pcdBreakdown.transtornosStudents;
  const aeeList = pcdBreakdown.aeeStudents;
  const recursosSaebList = dataset.students.filter(s => s.recursosSaeb && s.recursosSaeb.length > 0);

  // Cross Audits & Data Consistency
  const aeeStudentSet = new Set(aeeList);
  const pcdWithoutSaeb = deficienciasList.filter(s => !s.recursosSaeb || s.recursosSaeb.length === 0);
  const pcdWithoutAee = deficienciasList.filter(s => !aeeStudentSet.has(s));
  const saebWithoutPcd = recursosSaebList.filter(s => !deficienciasList.includes(s));
  const saebWithTranstornoOnly = saebWithoutPcd.filter(s => transtornosList.includes(s));
  const saebWithoutAnyCondition = saebWithoutPcd.filter(s => !transtornosList.includes(s));
  const aeeWithoutPcd = aeeList.filter(s => !deficienciasList.includes(s));

  // Diagnostic Breakdown & SAEB Resource Breakdown
  const diagnosticBreakdown = getDetailedDiagnosticCategories(uniqueInclusionList);
  const saebResourcesBreakdown = getSaebResourceBreakdown(dataset.students);

  // Top Classes by Inclusion Demand (Deduplicated by codigoTurma or schoolName+nomeTurma)
  const deduplicatedClassesForInclusion = useMemo(() => {
    const map = new Map<string, ClassRecord>();
    dataset.classes.forEach(cls => {
      const key = cls.codigoTurma && cls.codigoTurma.trim() !== ''
        ? `code:${cls.codigoTurma.trim()}`
        : `name:${(cls.schoolName || '').trim().toLowerCase()}|${cls.nomeTurma.trim().toLowerCase()}`;
      if (!map.has(key)) {
        map.set(key, cls);
      }
    });
    return Array.from(map.values());
  }, [dataset.classes]);

  const aeeClassesCount = useMemo(() => {
    return deduplicatedClassesForInclusion.filter(cls => {
      const stage = classifyStage(cls.etapaEnsino, cls.nomeTurma);
      return stage === 'AEE / Ed. Especial' || isClassAEE(cls);
    }).length;
  }, [deduplicatedClassesForInclusion]);

  const soPcdWithoutTranstornosCount = useMemo(() => {
    const transIds = new Set(transtornosList.map(s => s.id));
    return uniqueInclusionList.filter(s => !transIds.has(s.id)).length;
  }, [uniqueInclusionList, transtornosList]);

  const classInclusionList = deduplicatedClassesForInclusion
    .filter(cls => {
      const stage = classifyStage(cls.etapaEnsino, cls.nomeTurma);
      if (
        stage === 'AEE / Ed. Especial' ||
        stage === 'Atividade Complementar' ||
        isClassAEE(cls) ||
        isClassComplementar(cls)
      ) {
        return false;
      }
      return true;
    })
    .map(cls => {
      const clsSchool = (cls.schoolName || '').trim().toLowerCase();
      const clsCode = (cls.codigoTurma || '').trim();
      const clsNameClean = cleanTurmaNameForMatch(cls.nomeTurma);
      const classStudents = dataset.students.filter(s => {
        const sSchool = (s.schoolName || '').trim().toLowerCase();
        const sameSchool = !clsSchool || !sSchool || clsSchool === sSchool;
        const codeMatch = Boolean(s.codigoTurma && clsCode && s.codigoTurma.trim() === clsCode);
        const nameMatch = Boolean(sameSchool && clsNameClean && cleanTurmaNameForMatch(s.nomeTurma) === clsNameClean);
        const altMatch = s.allTurmas?.some(t => {
          const tSchool = (t.schoolName || s.schoolName || '').trim().toLowerCase();
          const sameAltSchool = !clsSchool || !tSchool || clsSchool === tSchool;
          return (
            Boolean(t.codigoTurma && clsCode && t.codigoTurma.trim() === clsCode) ||
            Boolean(sameAltSchool && clsNameClean && cleanTurmaNameForMatch(t.nomeTurma) === clsNameClean)
          );
        });
        return codeMatch || nameMatch || altMatch;
      });
      const pcdInClass = classStudents.filter(s => deficienciasList.includes(s));
      const transInClass = classStudents.filter(s => transtornosList.includes(s));
      const aeeInClass = classStudents.filter(s => aeeList.includes(s));
      const saebInClass = classStudents.filter(s => recursosSaebList.includes(s));
      const uniqueIncInClass = classStudents.filter(s => uniqueInclusionList.includes(s));

      return {
        classRecord: cls,
        nomeTurma: cls.nomeTurma,
        schoolName: cls.schoolName,
        etapa: cls.etapaEnsino,
        turno: cls.turno || 'Matutino',
        totalAlunos: classStudents.length || cls.qtdAlunosInformada || 0,
        pcdCount: pcdInClass.length,
        transCount: transInClass.length,
        aeeCount: aeeInClass.length,
        saebCount: saebInClass.length,
        uniqueInclusionCount: uniqueIncInClass.length,
        inclusionList: uniqueIncInClass,
        classStudents
      };
    })
    .filter(c => c.uniqueInclusionCount > 0)
    .sort((a, b) => b.uniqueInclusionCount - a.uniqueInclusionCount);

  // Inclusão x Zona
  const pcdRural = uniqueInclusionList.filter(s => (s.zonaResidencia || '').toLowerCase().includes('rural'));
  const pcdUrban = uniqueInclusionList.filter(s => !(s.zonaResidencia || '').toLowerCase().includes('rural'));

  const pcdByZoneData = [
    { name: 'Zona Rural', qtd: pcdRural.length, list: pcdRural, fill: '#16a34a' },
    { name: 'Zona Urbana', qtd: pcdUrban.length, list: pcdUrban, fill: '#0284c7' }
  ];

  // Inclusão x Etapa
  const pcdByStageData = activeStagesList.map(stLabel => {
    const list = stageStudentsMap[stLabel].filter(s => uniqueInclusionList.includes(s));
    return {
      etapa: stLabel,
      qtd: list.length,
      totalEtapa: stageStudentsMap[stLabel].length,
      pctEtapa: stageStudentsMap[stLabel].length ? Math.round((list.length / stageStudentsMap[stLabel].length) * 100) : 0,
      list
    };
  }).filter(d => d.qtd > 0);

  // Inclusão x Turno
  const pcdByShiftData = (['Matutino', 'Vespertino', 'Noturno', 'Integral'] as const).map(shKey => {
    const list = shiftStudentsMap[shKey].filter(s => uniqueInclusionList.includes(s));
    return {
      turno: shKey,
      qtd: list.length,
      totalTurno: shiftStudentsMap[shKey].length,
      pctTurno: shiftStudentsMap[shKey].length ? Math.round((list.length / shiftStudentsMap[shKey].length) * 100) : 0,
      list
    };
  }).filter(d => d.totalTurno > 0);

  // SAEB Applicants & Resources
  const saebInfo = getSaebApplicantsCount(dataset.students, dataset.year);
  const comRecursos = recursosSaebList.length;

  // ==========================================
  // 3. ORGANIZAÇÃO PEDAGÓGICA (STAGE x SHIFT x ZONE)
  // ==========================================
  const stageShiftData = activeStagesList.map(stLabel => {
    const list = stageStudentsMap[stLabel];
    const mat = list.filter(s => shiftStudentsMap.Matutino.includes(s));
    const vesp = list.filter(s => shiftStudentsMap.Vespertino.includes(s));
    const not = list.filter(s => shiftStudentsMap.Noturno.includes(s));
    const teg = list.filter(s => shiftStudentsMap.Integral.includes(s));
    return {
      etapa: stLabel,
      Matutino: mat.length,
      Vespertino: vesp.length,
      Noturno: not.length,
      Integral: teg.length,
      total: list.length,
      matList: mat,
      vespList: vesp,
      notList: not,
      tegList: teg,
      allList: list
    };
  });

  const stageZoneData = activeStagesList.map(stLabel => {
    const list = stageStudentsMap[stLabel];
    const rural = list.filter(s => (s.zonaResidencia || '').toLowerCase().includes('rural'));
    const urban = list.filter(s => !(s.zonaResidencia || '').toLowerCase().includes('rural'));
    return {
      etapa: stLabel,
      Rural: rural.length,
      Urbana: urban.length,
      total: list.length,
      ruralList: rural,
      urbanList: urban,
      allList: list
    };
  });

  // Full time / Integral metrics (strict 35h+)
  const integralStudents = integralCompAnalysis.totalIntegralCount;
  const integralPct = uniqueStudentsCount ? Math.round((integralStudents / uniqueStudentsCount) * 100) : 0;

  // ==========================================
  // 4. DEMOGRAFIA (GÊNERO x ETAPA, ZONA, TURNO)
  // ==========================================
  const femalesList = dataset.students.filter(s => (s.sexo || '').toLowerCase().startsWith('f'));
  const malesList = dataset.students.filter(s => (s.sexo || '').toLowerCase().startsWith('m'));

  const genderByStageData = activeStagesList.map(stLabel => {
    const list = stageStudentsMap[stLabel];
    const fem = list.filter(s => (s.sexo || '').toLowerCase().startsWith('f'));
    const masc = list.filter(s => (s.sexo || '').toLowerCase().startsWith('m'));
    return {
      etapa: stLabel,
      Feminino: fem.length,
      Masculino: masc.length,
      total: list.length,
      femList: fem,
      mascList: masc,
      allList: list
    };
  });

  const femaleRural = femalesList.filter(s => (s.zonaResidencia || '').toLowerCase().includes('rural'));
  const femaleUrban = femalesList.filter(s => !(s.zonaResidencia || '').toLowerCase().includes('rural'));
  const maleRural = malesList.filter(s => (s.zonaResidencia || '').toLowerCase().includes('rural'));
  const maleUrban = malesList.filter(s => !(s.zonaResidencia || '').toLowerCase().includes('rural'));

  const genderByZoneData = [
    { name: 'Feminino - Zona Rural', qtd: femaleRural.length, fill: '#ec4899', list: femaleRural },
    { name: 'Feminino - Zona Urbana', qtd: femaleUrban.length, fill: '#f472b6', list: femaleUrban },
    { name: 'Masculino - Zona Rural', qtd: maleRural.length, fill: '#0284c7', list: maleRural },
    { name: 'Masculino - Zona Urbana', qtd: maleUrban.length, fill: '#38bdf8', list: maleUrban }
  ];

  const genderByShiftData = (['Matutino', 'Vespertino', 'Noturno', 'Integral'] as const).map(shKey => {
    const list = shiftStudentsMap[shKey];
    const fem = list.filter(s => (s.sexo || '').toLowerCase().startsWith('f'));
    const masc = list.filter(s => (s.sexo || '').toLowerCase().startsWith('m'));
    return {
      turno: shKey,
      Feminino: fem.length,
      Masculino: masc.length,
      total: list.length,
      femList: fem,
      mascList: masc,
      allList: list
    };
  }).filter(d => d.total > 0);

  // ==========================================
  // 5. CORPO DOCENTE (VÍNCULO x TODAS AS ESCOLARIDADES - POR ESCOLA 236 vs CPF ÚNICO 206)
  // ==========================================
  const uniqueTeachers = useMemo(() => getDeduplicatedTeachers(dataset.teachers), [dataset.teachers]);
  const teachersBySchoolList = useMemo(
    () => (dataset.teachersBySchool && dataset.teachersBySchool.length > 0 ? dataset.teachersBySchool : uniqueTeachers),
    [dataset.teachersBySchool, uniqueTeachers]
  );
  const activeOverviewTeachers = overviewTeacherMode === 'por_escola' ? teachersBySchoolList : uniqueTeachers;
  const teachersCount = uniqueTeachers.length;
  const teachersBySchoolCount = dataset.teachersSchoolEnrollmentsCount || teachersBySchoolList.length || teachersCount;

  const isEfetivoTeacher = (t: TeacherRecord) => {
    const sit = (t.situacaoFuncional || '').toLowerCase();
    return sit.includes('concursado') || sit.includes('efetivo') || sit.includes('estável') || sit.includes('estavel');
  };

  const efetivosTeachersList = activeOverviewTeachers.filter(isEfetivoTeacher);
  const temporariosTeachersList = activeOverviewTeachers.filter(t => !isEfetivoTeacher(t));
  const efetivosBySchoolCount = teachersBySchoolList.filter(isEfetivoTeacher).length;
  const temporariosBySchoolCount = teachersBySchoolList.length - efetivosBySchoolCount;

  // Helper function to extract teachers for each education level (respecting Superior Incompleto)
  const getTeacherEducationLevels = (teachersList: TeacherRecord[]) => {
    const normEsc = (val?: string) =>
      (val || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

    const isSuperiorIncomplete = (esc: string) =>
      (esc.includes('superior') || esc.includes('gradua')) &&
      (esc.includes('incompleto') || esc.includes('cursando') || esc.includes('nao conclui'));

    const fundamentalList = teachersList.filter(t => {
      const esc = normEsc(t.escolaridadeMax);
      return (esc.includes('fundamental') || esc.includes('basico') || esc.includes('1º grau') || esc.includes('1o grau')) &&
        !esc.includes('medio') && !esc.includes('superior') && !esc.includes('gradua');
    });

    const medioList = teachersList.filter(t => {
      const esc = normEsc(t.escolaridadeMax);
      if (isSuperiorIncomplete(esc)) return true;
      return (esc.includes('medio') || esc.includes('magisterio') || esc.includes('tecnico') || esc.includes('2º grau') || esc.includes('2o grau')) &&
        !esc.includes('superior') && !esc.includes('gradua');
    });

    const superiorList = teachersList.filter(t => {
      const esc = normEsc(t.escolaridadeMax);
      if (isSuperiorIncomplete(esc)) return false;
      return (
        esc.includes('superior') ||
        esc.includes('gradua') ||
        esc.includes('licenciat') ||
        esc.includes('bacharel') ||
        esc.includes('3º grau') ||
        esc.includes('3o grau') ||
        esc.includes('mestrado') ||
        esc.includes('doutorado') ||
        esc.includes('especializ')
      );
    });

    const posList = teachersList.filter(t => {
      const p = normEsc(t.posGraduacao);
      const esc = normEsc(t.escolaridadeMax);
      const hasPosCol = p.trim() !== '' && !p.includes('nao') && !p.includes('nenhum') && p.trim() !== '-';
      const hasPosEsc = esc.includes('pos-gradua') || esc.includes('pos gradua') || esc.includes('especializ') || esc.includes('mestrado') || esc.includes('doutorado');
      return hasPosCol || hasPosEsc;
    });

    return { fundamentalList, medioList, superiorList, posList };
  };

  const getBarDatum = <T,>(data: unknown, index: number | undefined, source: T[]): T | undefined => {
    const payload = (data as { payload?: T } | null | undefined)?.payload;
    if (payload) return payload;
    if (typeof index === 'number' && index >= 0 && index < source.length) return source[index];
    return undefined;
  };

  const efetivosEdu = getTeacherEducationLevels(efetivosTeachersList);
  const temporariosEdu = getTeacherEducationLevels(temporariosTeachersList);
  const totalEdu = getTeacherEducationLevels(activeOverviewTeachers);

  // Education breakdown data for charts
  const teacherEducationChartData = [
    {
      nivel: 'Ensino Fundamental',
      efetivos: efetivosEdu.fundamentalList.length,
      temporarios: temporariosEdu.fundamentalList.length,
      total: totalEdu.fundamentalList.length,
      efetivosList: efetivosEdu.fundamentalList,
      temporariosList: temporariosEdu.fundamentalList,
      totalList: totalEdu.fundamentalList
    },
    {
      nivel: 'Ensino Médio / Magistério',
      efetivos: efetivosEdu.medioList.length,
      temporarios: temporariosEdu.medioList.length,
      total: totalEdu.medioList.length,
      efetivosList: efetivosEdu.medioList,
      temporariosList: temporariosEdu.medioList,
      totalList: totalEdu.medioList
    },
    {
      nivel: 'Ensino Superior Completo',
      efetivos: efetivosEdu.superiorList.length,
      temporarios: temporariosEdu.superiorList.length,
      total: totalEdu.superiorList.length,
      efetivosList: efetivosEdu.superiorList,
      temporariosList: temporariosEdu.superiorList,
      totalList: totalEdu.superiorList
    },
    {
      nivel: 'Pós-Graduação / Especialização',
      efetivos: efetivosEdu.posList.length,
      temporarios: temporariosEdu.posList.length,
      total: totalEdu.posList.length,
      efetivosList: efetivosEdu.posList,
      temporariosList: temporariosEdu.posList,
      totalList: totalEdu.posList
    }
  ];

  // Drilldown Opening Helpers
  const openStudentsDrilldown = (title: string, subtitle: string, list: StudentRecord[]) => {
    setDrilldownModal({
      isOpen: true,
      title,
      subtitle,
      type: 'alunos',
      students: list
    });
  };

  const openTeachersDrilldown = (
    title: string,
    subtitle: string,
    list: TeacherRecord[],
    initialTeacherMode: 'por_escola' | 'cpf_unico' | 'compartilhados' = 'por_escola'
  ) => {
    setDrilldownModal({
      isOpen: true,
      title,
      subtitle,
      type: 'profissionais',
      teachers: list,
      initialTeacherMode
    });
  };

  const openClassesDrilldown = (title: string, subtitle: string, list: ClassRecord[], classStatuses?: ClassSubjectStatus[]) => {
    setDrilldownModal({
      isOpen: true,
      title,
      subtitle,
      type: 'turmas',
      classes: list,
      classStatuses
    });
  };

  return (
    <div className="space-y-8">
      
      {/* Header Banner */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 text-slate-800 shadow-xs relative overflow-hidden space-y-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-blue-50 text-blue-600 rounded-xl border border-blue-100 shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h2 className="text-lg font-extrabold text-slate-900 tracking-tight">
                  {schoolName.startsWith('SELEÇÃO ') ? schoolName.replace('SELEÇÃO ', '') : schoolName} - Censo Escolar {dataset.year}
                </h2>
              </div>
            </div>
          </div>

          {/* SAEB Year Status Pill */}
          <div
            onClick={() => {
              if (saebInfo.isSaebYear) {
                const eligible = saebInfo.eligibleStudents || dataset.students.filter(s => isSaebEligibleStudent(s));
                openStudentsDrilldown(`Alunos Elegíveis para SAEB (${dataset.year})`, `Turmas de 2º, 5º e 9º anos avaliáveis no Censo ${dataset.year}`, eligible);
              } else {
                const nextYear = Number(dataset.year) + 1;
                openStudentsDrilldown(
                  `Projeção SAEB ${nextYear} (${saebInfo.projectedCount} Alunos)`,
                  `Alunos de 1º, 4º e 8º ano no Censo ${dataset.year} que farão o SAEB em ${nextYear} (nos 2º, 5º e 9º anos)`,
                  saebInfo.projectedStudents || []
                );
              }
            }}
            className={`px-3 py-1.5 rounded-xl border text-xs font-extrabold flex items-center space-x-1.5 shrink-0 cursor-pointer hover:shadow-xs transition-all ${
              saebInfo.isSaebYear 
                ? 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-200' 
                : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border-indigo-200'
            }`}
            title={
              saebInfo.isSaebYear 
                ? "Clique para ver os alunos elegíveis para a Prova do SAEB no ano vigente" 
                : `Clique para ver a projeção de alunos de 1º, 4º e 8º ano que realizarão o SAEB em ${Number(dataset.year) + 1}`
            }
          >
            <Sparkles className={`w-4 h-4 ${saebInfo.isSaebYear ? 'text-amber-600' : 'text-indigo-600'}`} />
            <span>
              {saebInfo.isSaebYear 
                ? `Ano SAEB ${dataset.year}: ${saebInfo.count} Alunos Avaliáveis` 
                : `Ano ${dataset.year}: Sem SAEB (Ano Par) • Projeção SAEB ${Number(dataset.year) + 1}: ${saebInfo.projectedCount} Alunos (1º, 4º e 8º ano)`}
            </span>
          </div>
        </div>

        {/* Top KPI Cards (Interactive - 6 Cards) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
          
          {/* 1. Total Unique Students */}
          <div
            onClick={() => openStudentsDrilldown(`Todos os Alunos Únicos (${dataset.students.length})`, `${schoolName} — Censo ${dataset.year}`, dataset.students)}
            className="bg-slate-50/80 border border-slate-200/90 rounded-2xl p-3.5 text-slate-800 shadow-2xs hover:border-blue-500 hover:bg-blue-50/30 transition-all cursor-pointer group flex flex-col justify-between"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider group-hover:text-blue-700">Alunos Únicos</span>
              <div className="p-1.5 bg-blue-100/70 text-blue-700 rounded-xl group-hover:bg-blue-600 group-hover:text-white transition-colors">
                <Users className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2">
              <span className="text-2xl sm:text-3xl font-black text-slate-900 group-hover:text-blue-700">
                {uniqueStudentsCount}
              </span>
              <p className="text-[10px] text-slate-600 mt-0.5 font-semibold">
                Curricular (Etapa):{' '}
                <strong className="text-blue-700">
                  {integralCompAnalysis.curricularRegularStudents.length + integralCompAnalysis.exclusiveComplementarStudents.length}
                </strong>
                {integralCompAnalysis.exclusiveAeeStudents.length > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openStudentsDrilldown(
                        `Alunos Apenas no AEE (${integralCompAnalysis.exclusiveAeeStudents.length})`,
                        `Estudantes matriculados exclusivamente em turma de AEE (sem turma regular na rede)`,
                        integralCompAnalysis.exclusiveAeeStudents
                      );
                    }}
                    className="ml-1 text-purple-700 font-extrabold underline hover:text-purple-900 cursor-pointer"
                    title="Clique para ver os alunos matriculados apenas no AEE"
                  >
                    (+{integralCompAnalysis.exclusiveAeeStudents.length} apenas AEE)
                  </button>
                )}
              </p>
              <p className="text-[10px] text-slate-400">
                {rawEnrollmentsCount} matrículas brutas
              </p>
            </div>
          </div>

          {/* 2. Total Teachers */}
          <div
            onClick={() =>
              openTeachersDrilldown(
                `Quadro de Profissionais em Sala (${teachersBySchoolCount} em sala • ${teachersCount} CPFs únicos)`,
                `${schoolName} — Censo ${dataset.year}`,
                teachersBySchoolList,
                'por_escola'
              )
            }
            className="bg-slate-50/80 border border-slate-200/90 rounded-2xl p-3.5 text-slate-800 shadow-2xs hover:border-emerald-500 hover:bg-emerald-50/30 transition-all cursor-pointer group flex flex-col justify-between"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider group-hover:text-emerald-700">Corpo Docente</span>
              <div className="p-1.5 bg-emerald-100/70 text-emerald-700 rounded-xl group-hover:bg-emerald-600 group-hover:text-white transition-colors">
                <GraduationCap className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2">
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl sm:text-3xl font-black text-slate-900 group-hover:text-emerald-700">
                  {teachersBySchoolCount}
                </span>
                <span className="text-[10px] font-bold text-emerald-700">em sala</span>
              </div>
              <div className="flex flex-wrap items-center gap-1 mt-1">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openTeachersDrilldown(
                      `Profissionais Por Escola — Critério Censo (${teachersBySchoolCount} em sala)`,
                      `${schoolName} — Censo ${dataset.year}`,
                      teachersBySchoolList,
                      'por_escola'
                    );
                  }}
                  className="px-1.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[9.5px] font-extrabold cursor-pointer transition"
                  title={`Abrir lista de ${teachersBySchoolCount} profissionais Por Escola (Critério Censo)`}
                >
                  Por Escola: {teachersBySchoolCount}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openTeachersDrilldown(
                      `Profissionais por CPF Único na Rede (${teachersCount})`,
                      `${schoolName} — Censo ${dataset.year}`,
                      teachersBySchoolList,
                      'cpf_unico'
                    );
                  }}
                  className="px-1.5 py-0.5 rounded bg-blue-600 hover:bg-blue-700 text-white text-[9.5px] font-extrabold cursor-pointer transition"
                  title={`Abrir lista de ${teachersCount} profissionais por CPF Único`}
                >
                  CPF Único: {teachersCount}
                </button>
              </div>
              <p className="text-[10px] text-slate-400 mt-1">
                <strong className="text-emerald-700">{efetivosBySchoolCount}</strong> efet. | <strong className="text-amber-700">{temporariosBySchoolCount}</strong> temp.
              </p>
            </div>
          </div>

          {/* 3. Classes Count */}
          <div
            onClick={() => openClassesDrilldown(`Quadro de Turmas Ativas (${deduplicatedClassesForInclusion.length})`, `${schoolName} — Censo ${dataset.year}`, deduplicatedClassesForInclusion)}
            className="bg-slate-50/80 border border-slate-200/90 rounded-2xl p-3.5 text-slate-800 shadow-2xs hover:border-indigo-500 hover:bg-indigo-50/30 transition-all cursor-pointer group flex flex-col justify-between"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider group-hover:text-indigo-700">Turmas</span>
              <div className="p-1.5 bg-indigo-100/70 text-indigo-700 rounded-xl group-hover:bg-indigo-600 group-hover:text-white transition-colors">
                <School className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2">
              <span className="text-2xl sm:text-3xl font-black text-slate-900 group-hover:text-indigo-700">{deduplicatedClassesForInclusion.length}</span>
              <p className="text-[10px] text-slate-600 mt-0.5 font-semibold">
                Turmas ativas no Censo
              </p>
              <p className="text-[10px] text-slate-500 font-semibold">
                {integralCompAnalysis.integralDirectClasses.length} Integral | {integralCompAnalysis.complementarClassesRaw.length} Comp. | {aeeClassesCount} AEE
              </p>
            </div>
          </div>

          {/* 4. Inclusion & Special Ed (Main = 101 Educ. Especial, Subtitle = 106 Geral) */}
          <div
            onClick={() => {
              openStudentsDrilldown(`Educação Especial (${deficienciasCount} Alunos) • Inclusão Geral (${uniqueInclusionCount})`, `Estudantes com Deficiência, TEA ou Altas Habilidades (${deficienciasCount})`, deficienciasList);
            }}
            className="bg-slate-50/80 border border-slate-200/90 rounded-2xl p-3.5 text-slate-800 shadow-2xs hover:border-purple-500 hover:bg-purple-50/30 transition-all cursor-pointer group flex flex-col justify-between"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider group-hover:text-purple-700">Educação Especial</span>
              <div className="p-1.5 bg-purple-100/70 text-purple-700 rounded-xl group-hover:bg-purple-600 group-hover:text-white transition-colors">
                <HeartHandshake className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2">
              <div className="flex items-baseline space-x-1.5">
                <span className="text-2xl sm:text-3xl font-black text-slate-900 group-hover:text-purple-700">{deficienciasCount}</span>
                <span className="text-[10px] font-bold text-purple-700">
                  Educ. Especial
                </span>
              </div>
              <p className="text-[10px] text-slate-600 mt-0.5 font-semibold">
                <strong className="text-purple-800">{uniqueInclusionCount}</strong> Geral
              </p>
              <p className="text-[9.5px] text-slate-500 leading-tight mt-0.5">
                <strong className="text-purple-700">{aeeStudentsCount}</strong> em AEE | <strong className="text-amber-700">{comRecursos}</strong> SAEB | <strong className="text-indigo-700">{transtornosCount}</strong> Transt. | <strong className="text-blue-700">{soPcdWithoutTranstornosCount}</strong> Só PCD
              </p>
            </div>
          </div>

          {/* 5. Tempo Integral (35h+ = X + Y) */}
          <div
            onClick={() => {
              if (onNavigateTab) {
                onNavigateTab('integral');
              } else {
                openStudentsDrilldown(`Alunos em Tempo Integral ≥ 35h (${integralCompAnalysis.totalIntegralCount})`, `${integralCompAnalysis.directIntegralCountX} Direto + ${integralCompAnalysis.composedIntegralCountY} via Ativ. Complementar`, integralCompAnalysis.totalIntegralStudents);
              }
            }}
            className="bg-emerald-50/70 border border-emerald-200/90 rounded-2xl p-3.5 text-slate-800 shadow-2xs hover:border-emerald-600 hover:bg-emerald-100/50 transition-all cursor-pointer group flex flex-col justify-between"
            title="Clique para abrir a análise completa de Tempo Integral (35h+)"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-extrabold text-emerald-800 uppercase tracking-wider">Tempo Integral</span>
              <div className="p-1.5 bg-emerald-200/80 text-emerald-800 rounded-xl group-hover:bg-emerald-600 group-hover:text-white transition-colors">
                <Sun className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2">
              <div className="flex items-baseline space-x-1.5">
                <span className="text-2xl sm:text-3xl font-black text-emerald-900">{integralCompAnalysis.totalIntegralCount}</span>
                <span className="text-[10px] font-bold text-emerald-700">
                  ({integralCompAnalysis.totalIntegralPct}%)
                </span>
              </div>
              <p className="text-[10px] text-emerald-800 mt-0.5 font-bold">
                <span className="text-sky-800">{integralCompAnalysis.directIntegralCountX} Direto</span> + <span className="text-indigo-800">{integralCompAnalysis.composedIntegralCountY} c/ Comp.</span>
              </p>
              <p className="text-[10px] text-emerald-700/80 flex items-center gap-0.5">
                <span>Jornada ≥ 35h semanais</span>
                <ArrowUpRight className="w-3 h-3" />
              </p>
            </div>
          </div>

          {/* 6. Atividade Complementar */}
          <div
            onClick={() => {
              if (onNavigateTab) {
                onNavigateTab('complementar');
              } else {
                openStudentsDrilldown(`Alunos em Atividade Complementar (${integralCompAnalysis.complementarUniqueCount})`, `${integralCompAnalysis.complementarTotalEnrollments} matrículas em oficinas`, integralCompAnalysis.complementarUniqueStudents);
              }
            }}
            className="bg-violet-50/70 border border-violet-200/90 rounded-2xl p-3.5 text-slate-800 shadow-2xs hover:border-violet-600 hover:bg-violet-100/50 transition-all cursor-pointer group flex flex-col justify-between"
            title="Clique para abrir a análise completa de Atividade Complementar"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-extrabold text-violet-800 uppercase tracking-wider">Ativ. Complementar</span>
              <div className="p-1.5 bg-violet-200/80 text-violet-800 rounded-xl group-hover:bg-violet-600 group-hover:text-white transition-colors">
                <Puzzle className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2">
              <div className="flex items-baseline space-x-1.5">
                <span className="text-2xl sm:text-3xl font-black text-violet-900">{integralCompAnalysis.complementarUniqueCount}</span>
                <span className="text-[10px] font-bold text-violet-700">Alunos</span>
              </div>
              <p className="text-[10px] text-violet-800 mt-0.5 font-bold">
                {integralCompAnalysis.complementarTotalEnrollments} matrículas • {integralCompAnalysis.complementarClassesRaw.length} turmas
              </p>
              <p className="text-[10px] text-violet-700/80 flex items-center gap-0.5">
                <span>{integralCompAnalysis.complementarReachingIntegral.length} somam 35h+ (Integral)</span>
                <ArrowUpRight className="w-3 h-3" />
              </p>
            </div>
          </div>

        </div>
      </div>

      {/* ========================================== */}
      {/* QUADRO RESUMO OFICIAL POR ETAPA E MODALIDADE (TURMAS | ALUNOS) */}
      {/* ========================================== */}
      <OfficialStageModalitiesPanel
        classes={dataset.classes}
        students={dataset.students}
        teachers={dataset.teachers}
        schoolName={schoolName}
        year={dataset.year}
        headerConfig={headerConfig}
        onOpenStudentsDrilldown={(title, subtitle, list) => openStudentsDrilldown(title, subtitle, list)}
        onOpenClassesDrilldown={(title, subtitle, list) => openClassesDrilldown(title, subtitle, list)}
      />

      {/* ========================================== */}
      {/* QUANTITATIVO NUMÉRICO POR SÉRIE / ANO (VERTICAL E HORIZONTAL, INCLUINDO MULTI) */}
      {/* ========================================== */}
      <SeriesNumericReportPanel
        classes={dataset.classes}
        students={dataset.students}
        teachers={dataset.teachers}
        schoolName={schoolName}
        year={dataset.year}
        headerConfig={headerConfig}
        onOpenStudentsDrilldown={(title, subtitle, list) => openStudentsDrilldown(title, subtitle, list)}
      />

      {/* ========================================== */}
      {/* SECTION 1: LOGÍSTICA DE TRANSPORTE E ZONA DE RESIDÊNCIA (TODOS OS GRÁFICOS VISÍVEIS) */}
      {/* ========================================== */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 text-slate-800 shadow-xs space-y-5">
        
        <div className="flex items-center space-x-2.5 pb-3 border-b border-slate-100">
          <div className="p-2 bg-amber-50 text-amber-600 rounded-xl border border-amber-200">
            <Bus className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-extrabold text-slate-900">
              1. Logística: Transporte Escolar & Zona de Residência
            </h3>
            <p className="text-xs text-slate-500">
              Cruzamentos completos em tempo real: Zona de Residência, Uso de Transporte, Etapa de Ensino e Turno.
            </p>
          </div>
        </div>

        {/* COMPREHENSIVE SUMMARY KPI CARDS */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5 text-xs">
          
          <div
            onClick={() => openStudentsDrilldown(`Alunos da Zona Rural (${ruralStudents})`, `Residentes em área rural`, ruralList)}
            className="p-3 bg-emerald-50/80 hover:bg-emerald-100 border border-emerald-200 rounded-xl cursor-pointer transition-all"
          >
            <p className="text-[10px] font-bold text-emerald-800 uppercase tracking-tight">Total Zona Rural</p>
            <p className="text-xl font-black text-emerald-700 mt-1">{ruralStudents}</p>
            <p className="text-[10px] text-emerald-600 font-semibold">{ruralPct}% do total</p>
          </div>

          <div
            onClick={() => openStudentsDrilldown(`Alunos da Zona Urbana (${urbanStudents})`, `Residentes em área urbana`, urbanList)}
            className="p-3 bg-sky-50/80 hover:bg-sky-100 border border-sky-200 rounded-xl cursor-pointer transition-all"
          >
            <p className="text-[10px] font-bold text-sky-800 uppercase tracking-tight">Total Zona Urbana</p>
            <p className="text-xl font-black text-sky-700 mt-1">{urbanStudents}</p>
            <p className="text-[10px] text-sky-600 font-semibold">{urbanPct}% do total</p>
          </div>

          <div
            onClick={() => openStudentsDrilldown(`Alunos que Utilizam Transporte Escolar (${transportYesList.length})`, `Utilizam transporte garantido pelo município/estado`, transportYesList)}
            className="p-3 bg-amber-50/80 hover:bg-amber-100 border border-amber-200 rounded-xl cursor-pointer transition-all"
          >
            <p className="text-[10px] font-bold text-amber-900 uppercase tracking-tight">Total Usa Transp.</p>
            <p className="text-xl font-black text-amber-700 mt-1">{transportYesList.length}</p>
            <p className="text-[10px] text-amber-600 font-semibold">{transpYesPct}% do total</p>
          </div>

          <div
            onClick={() => openStudentsDrilldown(`Alunos que Não Utilizam Transporte Escolar (${transportNoList.length})`, `Não dependem ou não usam transporte público escolar`, transportNoList)}
            className="p-3 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-xl cursor-pointer transition-all"
          >
            <p className="text-[10px] font-bold text-slate-700 uppercase tracking-tight">Total Não Usa</p>
            <p className="text-xl font-black text-slate-800 mt-1">{transportNoList.length}</p>
            <p className="text-[10px] text-slate-500 font-semibold">{transpNoPct}% do total</p>
          </div>

          <div
            onClick={() => openStudentsDrilldown(`Zona Rural com Transporte Escolar (${ruralWithTransp.length})`, `Alunos residentes na Zona Rural que UTILIZAM transporte`, ruralWithTransp)}
            className="p-3 bg-emerald-100/90 hover:bg-emerald-200 border border-emerald-300 rounded-xl cursor-pointer transition-all"
          >
            <p className="text-[10px] font-extrabold text-emerald-900 uppercase tracking-tight">Rural c/ Transp.</p>
            <p className="text-xl font-black text-emerald-800 mt-1">{ruralWithTransp.length}</p>
            <p className="text-[10px] text-emerald-700 font-bold">{ruralStudents ? Math.round((ruralWithTransp.length / ruralStudents) * 100) : 0}% dos rurais</p>
          </div>

          <div
            onClick={() => openStudentsDrilldown(`Zona Rural sem Transporte Escolar (${ruralWithoutTransp.length})`, `Alunos residentes na Zona Rural que NÃO utilizam transporte`, ruralWithoutTransp)}
            className="p-3 bg-emerald-50/60 hover:bg-emerald-100 border border-emerald-200 rounded-xl cursor-pointer transition-all"
          >
            <p className="text-[10px] font-bold text-emerald-800 uppercase tracking-tight">Rural s/ Transp.</p>
            <p className="text-xl font-black text-emerald-700 mt-1">{ruralWithoutTransp.length}</p>
            <p className="text-[10px] text-emerald-600 font-medium">{ruralStudents ? Math.round((ruralWithoutTransp.length / ruralStudents) * 100) : 0}% dos rurais</p>
          </div>

          <div
            onClick={() => openStudentsDrilldown(`Zona Urbana com Transporte Escolar (${urbanWithTransp.length})`, `Alunos residentes na Zona Urbana que UTILIZAM transporte`, urbanWithTransp)}
            className="p-3 bg-sky-100/90 hover:bg-sky-200 border border-sky-300 rounded-xl cursor-pointer transition-all"
          >
            <p className="text-[10px] font-extrabold text-sky-900 uppercase tracking-tight">Urbana c/ Transp.</p>
            <p className="text-xl font-black text-sky-800 mt-1">{urbanWithTransp.length}</p>
            <p className="text-[10px] text-sky-700 font-bold">{urbanStudents ? Math.round((urbanWithTransp.length / urbanStudents) * 100) : 0}% dos urbanos</p>
          </div>

          <div
            onClick={() => openStudentsDrilldown(`Zona Urbana sem Transporte Escolar (${urbanWithoutTransp.length})`, `Alunos residentes na Zona Urbana que NÃO utilizam transporte`, urbanWithoutTransp)}
            className="p-3 bg-sky-50/60 hover:bg-sky-100 border border-sky-200 rounded-xl cursor-pointer transition-all"
          >
            <p className="text-[10px] font-bold text-sky-800 uppercase tracking-tight">Urbana s/ Transp.</p>
            <p className="text-xl font-black text-sky-700 mt-1">{urbanWithoutTransp.length}</p>
            <p className="text-[10px] text-sky-600 font-medium">{urbanStudents ? Math.round((urbanWithoutTransp.length / urbanStudents) * 100) : 0}% dos urbanos</p>
          </div>

        </div>

        {/* ALL 3 CARDS PERMANENTLY DISPLAYED */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          
          {/* Card 1: Zona x Transporte */}
          <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200 space-y-3 flex flex-col justify-between">
            <div>
              <h4 className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5 mb-1">
                <GitFork className="w-4 h-4 text-amber-600" />
                <span>Cruzamento Zona x Transporte</span>
              </h4>
              <p className="text-[11px] text-slate-500 mb-2">Compara alunos rurais e urbanos que usam ou não transporte.</p>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={zoneTransportStackedData} margin={{ top: 10, right: 10, left: -15, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="zona" stroke="#475569" fontSize={11} fontWeight={600} />
                    <YAxis stroke="#475569" fontSize={10} />
                    <Tooltip contentStyle={{ backgroundColor: '#ffffff', borderColor: '#cbd5e1', borderRadius: '12px', fontSize: '11px' }} />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Bar
                      dataKey="comTransporte"
                      name="Com Transporte"
                      fill="#f59e0b"
                      radius={[6, 6, 0, 0]}
                      onClick={(data, index) => {
                        const item = getBarDatum(data, index, zoneTransportStackedData);
                        if (item) openStudentsDrilldown(`Alunos com Transporte (${item.zona})`, `Alunos de ${item.zona} com transporte`, item.comTranspList);
                      }}
                      className="cursor-pointer hover:opacity-80"
                    />
                    <Bar
                      dataKey="semTransporte"
                      name="Sem Transporte"
                      fill="#94a3b8"
                      radius={[6, 6, 0, 0]}
                      onClick={(data, index) => {
                        const item = getBarDatum(data, index, zoneTransportStackedData);
                        if (item) openStudentsDrilldown(`Alunos sem Transporte (${item.zona})`, `Alunos de ${item.zona} sem transporte`, item.semTranspList);
                      }}
                      className="cursor-pointer hover:opacity-80"
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Value Legend underneath chart */}
            <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-slate-200">
              {zoneTransportStackedData.map((item, idx) => (
                <div key={idx} className="p-2 bg-white border border-slate-200 rounded-lg space-y-1">
                  <p className="font-extrabold text-slate-900 text-[11px]">{item.zona} ({item.comTransporte + item.semTransporte})</p>
                  <div className="flex flex-col text-[10px] gap-0.5">
                    <span className="text-amber-700 font-bold">c/ Transp: {item.comTransporte}</span>
                    <span className="text-slate-600 font-medium">s/ Transp: {item.semTransporte}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Card 2: Transporte por Etapa de Ensino */}
          <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200 space-y-3 flex flex-col justify-between">
            <div>
              <h4 className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5 mb-1">
                <BookOpen className="w-4 h-4 text-blue-600" />
                <span>Transporte por Etapa de Ensino</span>
              </h4>
              <p className="text-[11px] text-slate-500 mb-2">Uso de transporte distribuído entre as etapas educacionais.</p>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={transportByStageData} margin={{ top: 10, right: 10, left: -15, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="etapa" stroke="#475569" fontSize={10} />
                    <YAxis stroke="#475569" fontSize={10} />
                    <Tooltip contentStyle={{ backgroundColor: '#ffffff', borderColor: '#cbd5e1', borderRadius: '12px', fontSize: '11px' }} />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Bar
                      dataKey="comTransporte"
                      name="Com Transporte"
                      fill="#f59e0b"
                      stackId="stg"
                      onClick={(data, index) => {
                        const item = getBarDatum(data, index, transportByStageData);
                        if (item) openStudentsDrilldown(`Alunos com Transporte (${item.etapa})`, `Alunos da etapa ${item.etapa} com transporte`, item.comTranspList);
                      }}
                      className="cursor-pointer hover:opacity-80"
                    />
                    <Bar
                      dataKey="semTransporte"
                      name="Sem Transporte"
                      fill="#cbd5e1"
                      stackId="stg"
                      radius={[6, 6, 0, 0]}
                      onClick={(data, index) => {
                        const item = getBarDatum(data, index, transportByStageData);
                        if (item) openStudentsDrilldown(`Alunos sem Transporte (${item.etapa})`, `Alunos da etapa ${item.etapa} sem transporte`, item.semTranspList);
                      }}
                      className="cursor-pointer hover:opacity-80"
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Value Legend underneath chart */}
            <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-200">
              {transportByStageData.map((item, idx) => (
                <div key={idx} className="p-1.5 bg-white border border-slate-200 rounded-lg text-center flex-1 min-w-[75px]">
                  <p className="font-bold text-slate-800 text-[10px] truncate">{item.etapa}</p>
                  <p className="text-[11px] font-black text-amber-700">{item.comTransporte} <span className="text-[9px] font-normal text-slate-400">c/ transp</span></p>
                  <p className="text-[10px] text-slate-500 font-medium">{item.semTransporte} s/ transp</p>
                </div>
              ))}
            </div>
          </div>

          {/* Card 3: Transporte por Turno de Estudo */}
          <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200 space-y-3 flex flex-col justify-between">
            <div>
              <h4 className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5 mb-1">
                <Clock className="w-4 h-4 text-indigo-600" />
                <span>Transporte por Turno de Estudo</span>
              </h4>
              <p className="text-[11px] text-slate-500 mb-2">Demanda de frota por turno escolar (Matutino, Vespertino, etc.).</p>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={transportByShiftData} margin={{ top: 10, right: 10, left: -15, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="turno" stroke="#475569" fontSize={11} />
                    <YAxis stroke="#475569" fontSize={10} />
                    <Tooltip contentStyle={{ backgroundColor: '#ffffff', borderColor: '#cbd5e1', borderRadius: '12px', fontSize: '11px' }} />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Bar
                      dataKey="comTransporte"
                      name="Com Transporte"
                      fill="#d97706"
                      stackId="shf"
                      onClick={(data, index) => {
                        const item = getBarDatum(data, index, transportByShiftData);
                        if (item) openStudentsDrilldown(`Alunos com Transporte (${item.turno})`, `Alunos do turno ${item.turno} que utilizam transporte`, item.comTranspList);
                      }}
                      className="cursor-pointer hover:opacity-80"
                    />
                    <Bar
                      dataKey="semTransporte"
                      name="Sem Transporte"
                      fill="#94a3b8"
                      stackId="shf"
                      radius={[6, 6, 0, 0]}
                      onClick={(data, index) => {
                        const item = getBarDatum(data, index, transportByShiftData);
                        if (item) openStudentsDrilldown(`Alunos sem Transporte (${item.turno})`, `Alunos do turno ${item.turno} sem transporte`, item.semTranspList);
                      }}
                      className="cursor-pointer hover:opacity-80"
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Value Legend underneath chart */}
            <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-200">
              {transportByShiftData.map((item, idx) => (
                <div key={idx} className="p-1.5 bg-white border border-slate-200 rounded-lg text-center flex-1 min-w-[70px]">
                  <p className="font-bold text-slate-800 text-[10px] truncate">{item.turno}</p>
                  <p className="text-[11px] font-black text-amber-700">{item.comTransporte} <span className="text-[9px] font-normal text-slate-400">c/ transp</span></p>
                  <p className="text-[10px] text-slate-500 font-medium">{item.semTransporte} s/ transp</p>
                </div>
              ))}
            </div>
          </div>

        </div>

      </div>

      {/* ========================================== */}
      {/* SECTION 2: EDUCAÇÃO ESPECIAL, INCLUSÃO & AUDITORIA DE ACESSIBILIDADE */}
      {/* ========================================== */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 text-slate-800 shadow-xs space-y-6">
        
        {/* Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-purple-50 text-purple-600 rounded-xl border border-purple-200 shrink-0">
              <Accessibility className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900 tracking-tight">
                2. Educação Especial, Inclusão & Auditoria de Acessibilidade
              </h3>
              <p className="text-xs text-slate-500">
                Detalhamento nominativo, diagnósticos laudados, solicitações de apoio SAEB e auditoria de vínculos Censo {dataset.year}.
              </p>
            </div>
          </div>

          <div 
            onClick={() => openStudentsDrilldown(`Total de Alunos Únicos em Inclusão (${uniqueInclusionCount})`, `Todos os ${uniqueInclusionCount} estudantes atípicos sem duplicidade de contagem`, uniqueInclusionList)}
            className="px-3.5 py-1.5 bg-purple-50 hover:bg-purple-100 border border-purple-200 text-purple-900 rounded-xl text-xs font-extrabold flex items-center space-x-2 cursor-pointer transition-all shadow-2xs"
            title="Clique para ver todos os alunos em Inclusão"
          >
            <HeartHandshake className="w-4 h-4 text-purple-600 shrink-0" />
            <span>{uniqueInclusionCount} Alunos Únicos em Inclusão ({uniqueStudentsCount ? Math.round((uniqueInclusionCount / uniqueStudentsCount) * 100) : 0}% da Escola)</span>
          </div>
        </div>

        {/* 1. TOP SUMMARY METRIC CARDS (INTERACTIVE DRILLDOWN) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3 text-center">
          
          <div
            onClick={() => openStudentsDrilldown(`Ed. Especial / Deficiência / TEA (${deficienciasCount})`, `Alunos com laudo de deficiência (Física, Intelectual, Visual, Auditiva, Múltipla), Autismo ou Altas Habilidades`, deficienciasList)}
            className="bg-blue-50/80 hover:bg-blue-100/90 p-3.5 rounded-2xl border border-blue-200 cursor-pointer transition-all text-left group shadow-2xs"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-blue-900 uppercase tracking-tight">Deficiência (PCD/TEA)</span>
              <Activity className="w-4 h-4 text-blue-600 group-hover:scale-110 transition-transform" />
            </div>
            <p className="text-3xl font-black text-blue-800 mt-1">{deficienciasCount}</p>
            <p className="text-[10px] text-blue-600 font-medium mt-0.5">Com laudo de PCD/TEA</p>
          </div>

          <div
            onClick={() => openStudentsDrilldown(`Transtornos Específicos (${transtornosCount})`, `Alunos com diagnósticos de TDAH, Dislexia, TOD, TPAC, etc.`, transtornosList)}
            className="bg-indigo-50/80 hover:bg-indigo-100/90 p-3.5 rounded-2xl border border-indigo-200 cursor-pointer transition-all text-left group shadow-2xs"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-indigo-900 uppercase tracking-tight">Transtornos (TDAH/TOD)</span>
              <Brain className="w-4 h-4 text-indigo-600 group-hover:scale-110 transition-transform" />
            </div>
            <p className="text-3xl font-black text-indigo-800 mt-1">{transtornosCount}</p>
            <p className="text-[10px] text-indigo-600 font-medium mt-0.5">TDAH, Dislexia, TOD</p>
          </div>

          <div
            onClick={() => openStudentsDrilldown(`Atendimento AEE (${aeeStudentsCount})`, `Estudantes matriculados ou atendidos em Salas de Recursos / AEE`, aeeList)}
            className="bg-purple-50/80 hover:bg-purple-100/90 p-3.5 rounded-2xl border border-purple-200 cursor-pointer transition-all text-left group shadow-2xs"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-purple-900 uppercase tracking-tight">Atendimento AEE</span>
              <Users className="w-4 h-4 text-purple-600 group-hover:scale-110 transition-transform" />
            </div>
            <p className="text-3xl font-black text-purple-800 mt-1">{aeeStudentsCount}</p>
            <p className="text-[10px] text-purple-600 font-medium mt-0.5">Salas de Recursos AEE</p>
          </div>

          <div
            onClick={() => openStudentsDrilldown(`Recursos de Acessibilidade SAEB (${comRecursos})`, `Solicitações de tempo adicional, ledor, transcritor, prova ampliada, etc.`, recursosSaebList)}
            className="bg-amber-50/80 hover:bg-amber-100/90 p-3.5 rounded-2xl border border-amber-200 cursor-pointer transition-all text-left group shadow-2xs"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-amber-900 uppercase tracking-tight">Recursos SAEB</span>
              <ClipboardList className="w-4 h-4 text-amber-600 group-hover:scale-110 transition-transform" />
            </div>
            <p className="text-3xl font-black text-amber-800 mt-1">{comRecursos}</p>
            <p className="text-[10px] text-amber-700 font-medium mt-0.5">Ledor, tempo extra, etc.</p>
          </div>

          <div
            onClick={() => openStudentsDrilldown(`Alunos com Dupla/Tripla Condição (${pcdBreakdown.doubleConditionCount})`, `Estudantes que possuem mais de uma condição (ex: Autismo + TDAH, ou PCD + AEE)`, pcdBreakdown.doubleConditionStudents)}
            className="col-span-2 sm:col-span-1 bg-slate-50 hover:bg-slate-100 p-3.5 rounded-2xl border border-slate-200 cursor-pointer transition-all text-left group shadow-2xs"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-700 uppercase tracking-tight">Dupla Condição</span>
              <Layers className="w-4 h-4 text-slate-500 group-hover:scale-110 transition-transform" />
            </div>
            <p className="text-3xl font-black text-slate-800 mt-1">{pcdBreakdown.doubleConditionCount}</p>
            <p className="text-[10px] text-slate-500 font-medium mt-0.5">Múltiplos vínculos</p>
          </div>

        </div>

        {/* 2. AUDIT & CONSISTENCY CARDS (CRUZAMENTOS CRUCIAIS DE DADOS) */}
        <div className="bg-slate-50/90 rounded-2xl p-4.5 border border-slate-200/90 space-y-3">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
            <div className="flex items-center space-x-2">
              <div className="p-1.5 bg-amber-100 text-amber-800 rounded-lg">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <h4 className="text-xs font-black text-slate-900 uppercase tracking-wider">
                Auditoria de Vínculos & Consistência de Dados (SAEB x Censo Escolar)
              </h4>
            </div>
            <span className="text-[11px] text-slate-500 italic">
              Identificação automática de inconsistências, ausência de recursos ou faltas de matrícula AEE
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            
            {/* Alert Card 1: PCD/TEA sem Recursos SAEB */}
            <div
              onClick={() => openStudentsDrilldown(
                `PCD/TEA sem Recursos no SAEB (${pcdWithoutSaeb.length})`, 
                `Estudantes com laudo de Educação Especial/TEA que constam SEM recursos de acessibilidade cadastrados`, 
                pcdWithoutSaeb
              )}
              className={`p-3.5 rounded-xl border transition-all cursor-pointer group flex flex-col justify-between ${
                pcdWithoutSaeb.length > 0 
                  ? 'bg-amber-50/90 hover:bg-amber-100/90 border-amber-300 text-amber-950' 
                  : 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
              }`}
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold flex items-center gap-1.5">
                    {pcdWithoutSaeb.length > 0 ? (
                      <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    )}
                    <span>PCD/TEA sem Recursos SAEB</span>
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-black ${
                    pcdWithoutSaeb.length > 0 ? 'bg-amber-200 text-amber-900' : 'bg-emerald-200 text-emerald-900'
                  }`}>
                    {pcdWithoutSaeb.length} {pcdWithoutSaeb.length === 1 ? 'Aluno' : 'Alunos'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 mt-2 leading-tight">
                  {pcdWithoutSaeb.length > 0 ? (
                    <>
                      <strong>{pcdWithoutSaeb.length} de {deficienciasCount}</strong> PCD/TEA não possuem recursos de acessibilidade vinculados no SAEB. Clique para ver quem é.
                    </>
                  ) : (
                    <>Todos os {deficienciasCount} alunos com PCD/TEA possuem recursos cadastrados para a prova.</>
                  )}
                </p>
              </div>
              <div className="mt-3 pt-2 border-t border-slate-200/60 flex items-center justify-between text-[11px] font-bold text-amber-800 group-hover:underline">
                <span>Ver aluno sem recurso</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </div>
            </div>

            {/* Alert Card 2: PCD/TEA sem Vínculo AEE */}
            <div
              onClick={() => openStudentsDrilldown(
                `PCD/TEA sem Vínculo no AEE (${pcdWithoutAee.length})`, 
                `Estudantes com laudo de Educação Especial/TEA que NÃO estão matriculados em Sala de Recursos / AEE`, 
                pcdWithoutAee
              )}
              className={`p-3.5 rounded-xl border transition-all cursor-pointer group flex flex-col justify-between ${
                pcdWithoutAee.length > 0
                  ? 'bg-rose-50/90 hover:bg-rose-100/90 border-rose-300 text-rose-950'
                  : 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
              }`}
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className={`text-xs font-extrabold flex items-center gap-1.5 ${
                    pcdWithoutAee.length > 0 ? 'text-rose-900' : 'text-emerald-900'
                  }`}>
                    {pcdWithoutAee.length > 0 ? (
                      <UserX className="w-4 h-4 text-rose-700 shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    )}
                    <span>PCD/TEA sem Vínculo AEE</span>
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-black ${
                    pcdWithoutAee.length > 0 ? 'bg-rose-200 text-rose-900' : 'bg-emerald-200 text-emerald-900'
                  }`}>
                    {pcdWithoutAee.length} {pcdWithoutAee.length === 1 ? 'Aluno' : 'Alunos'}
                  </span>
                </div>
                <p className={`text-[11px] mt-2 leading-tight ${
                  pcdWithoutAee.length > 0 ? 'text-rose-800' : 'text-emerald-800'
                }`}>
                  {pcdWithoutAee.length > 0 ? (
                    <>
                      <strong>{pcdWithoutAee.length} de {deficienciasCount}</strong> alunos com laudo de PCD/TEA não têm atendimento AEE registrado no Censo.
                    </>
                  ) : (
                    <>Todos os {deficienciasCount} alunos com laudo de PCD/TEA possuem vínculo em Sala de Recursos / AEE.</>
                  )}
                </p>
              </div>
              <div className={`mt-3 pt-2 border-t flex items-center justify-between text-[11px] font-bold group-hover:underline ${
                pcdWithoutAee.length > 0 ? 'border-rose-200 text-rose-900' : 'border-emerald-200 text-emerald-900'
              }`}>
                <span>Ver lista sem AEE</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </div>
            </div>

            {/* Alert Card 3: Recursos SAEB sem PCD (TDAH/Transtornos Legítimos vs Sem Condição) */}
            <div
              onClick={() => openStudentsDrilldown(
                `Recursos SAEB em Alunos com TDAH/Transtornos ou Sem PCD (${saebWithoutPcd.length})`, 
                `${saebWithTranstornoOnly.length} com TDAH/Transtornos (elegíveis pelo INEP) e ${saebWithoutAnyCondition.length} sem deficiência ou transtorno declarado`, 
                saebWithoutPcd
              )}
              className="bg-sky-50/90 hover:bg-sky-100/90 border border-sky-300 text-sky-950 p-3.5 rounded-xl transition-all cursor-pointer group flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold flex items-center gap-1.5 text-sky-900">
                    <Info className="w-4 h-4 text-sky-700 shrink-0" />
                    <span>Recursos SAEB (TDAH / Outros)</span>
                  </span>
                  <span className="px-2 py-0.5 bg-sky-200 text-sky-900 rounded-full text-[11px] font-black">
                    {saebWithoutPcd.length} Alunos
                  </span>
                </div>
                <p className="text-[11px] text-sky-800 mt-2 leading-tight">
                  {saebWithoutAnyCondition.length === 0 ? (
                    <>
                      <strong>{saebWithTranstornoOnly.length} aluno(s) com TDAH/Transtornos</strong> solicitaram tempo extra ou ledor (direito garantido pelo INEP). Nenhuma inconsistência!
                    </>
                  ) : (
                    <>
                      <strong>{saebWithTranstornoOnly.length}</strong> têm TDAH/Transtorno (legítimo) e <strong>{saebWithoutAnyCondition.length}</strong> não têm deficiência nem transtorno registrado.
                    </>
                  )}
                </p>
              </div>
              <div className="mt-3 pt-2 border-t border-sky-200 flex items-center justify-between text-[11px] font-bold text-sky-900 group-hover:underline">
                <span>Ver alunos ({saebWithTranstornoOnly.length} TDAH)</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </div>
            </div>

            {/* Alert Card 4: Turmas com Faltas de Docente por Matéria */}
            <div
              onClick={() => {
                const affectedClasses = teacherSubjectAnalysis.classesWithMissingTeachers.map(cs => {
                  const csSchool = (cs.schoolName || '').trim().toLowerCase();
                  const csNameClean = cleanTurmaNameForMatch(cs.nomeTurma);
                  const found = dataset.classes.find(c => {
                    if (c.codigoTurma && cs.codigoTurma && c.codigoTurma.trim() === cs.codigoTurma.trim()) {
                      return true;
                    }
                    const cSchool = (c.schoolName || '').trim().toLowerCase();
                    const sameSchool = !csSchool || !cSchool || csSchool === cSchool;
                    return sameSchool && csNameClean !== '' && csNameClean === cleanTurmaNameForMatch(c.nomeTurma);
                  });
                  return found || ({
                    id: cs.codigoTurma || cs.nomeTurma,
                    codigoTurma: cs.codigoTurma,
                    nomeTurma: cs.nomeTurma,
                    etapaEnsino: cs.etapaEnsino,
                    turno: cs.turno,
                    schoolName: cs.schoolName,
                    schoolInep: cs.schoolInep,
                    qtdAlunosInformada: cs.studentsCount
                  } as ClassRecord);
                });
                openClassesDrilldown(
                  `Turmas com Matérias sem Professor Vinculado (${teacherSubjectAnalysis.classesWithMissingTeachers.length})`,
                  `Turmas que apresentam disciplinas/componentes curriculares da matriz sem docente alocado no Censo`,
                  affectedClasses,
                  teacherSubjectAnalysis.classesWithMissingTeachers
                );
              }}
              className={`p-3.5 rounded-xl border transition-all cursor-pointer group flex flex-col justify-between ${
                teacherSubjectAnalysis.classesWithMissingTeachers.length > 0
                  ? 'bg-amber-50/90 hover:bg-amber-100/90 border-amber-300 text-amber-950'
                  : 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
              }`}
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold flex items-center gap-1.5">
                    {teacherSubjectAnalysis.classesWithMissingTeachers.length > 0 ? (
                      <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    )}
                    <span>Matérias sem Professor</span>
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-black ${
                    teacherSubjectAnalysis.classesWithMissingTeachers.length > 0 ? 'bg-amber-200 text-amber-900' : 'bg-emerald-200 text-emerald-900'
                  }`}>
                    {teacherSubjectAnalysis.classesWithMissingTeachers.length} Turmas
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 mt-2 leading-tight">
                  {teacherSubjectAnalysis.classesWithMissingTeachers.length > 0 ? (
                    <>
                      <strong>{teacherSubjectAnalysis.classesWithMissingTeachers.length} turma(s)</strong> possuem um total de <strong>{teacherSubjectAnalysis.totalMissingSubjectCount} matéria(s)</strong> sem docente vinculado.
                    </>
                  ) : (
                    <>Todas as turmas estão com quadro docente e componentes preenchidos no Censo.</>
                  )}
                </p>
              </div>
              <div className="mt-3 pt-2 border-t border-slate-200/60 flex items-center justify-between text-[11px] font-bold text-amber-800 group-hover:underline">
                <span>Ver turmas com matérias pendentes</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </div>
            </div>

          </div>
        </div>

        {/* 3. DISAGGREGATED DIAGNOSTICS & SAEB RESOURCES BREAKDOWN */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          
          {/* Box 1: Detalhamento de Diagnósticos / Tipos de Deficiência */}
          <div className="bg-slate-50/70 p-4 rounded-2xl border border-slate-200 space-y-3 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                <h4 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                  <Brain className="w-4 h-4 text-purple-600" />
                  <span>Detalhamento por Diagnóstico & Laudo</span>
                </h4>
                <span className="text-[10px] font-bold text-purple-700 bg-purple-100 px-2 py-0.5 rounded-full">
                  {diagnosticBreakdown.length} Diagnósticos Mapeados
                </span>
              </div>
              <p className="text-[11px] text-slate-500 my-2">
                Clique sobre qualquer condição para abrir a listagem nominativa com idades, turmas e históricos.
              </p>

              {/* Diagnostic Categories Table / List */}
              <div className="space-y-2 mt-3 max-h-72 overflow-y-auto pr-1">
                {diagnosticBreakdown.map((cat) => {
                  const pct = uniqueInclusionCount ? Math.round((cat.students.length / uniqueInclusionCount) * 100) : 0;
                  return (
                    <div
                      key={cat.key}
                      onClick={() => openStudentsDrilldown(`Diagnóstico: ${cat.label} (${cat.students.length})`, cat.description, cat.students)}
                      className="bg-white border border-slate-200 hover:border-purple-400 p-2.5 rounded-xl cursor-pointer transition-all flex items-center justify-between group shadow-2xs"
                    >
                      <div className="flex items-center space-x-2.5 min-w-0">
                        <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: cat.color }} />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 group-hover:text-purple-700 truncate">
                            {cat.label}
                          </p>
                          <p className="text-[10px] text-slate-500 truncate">{cat.description}</p>
                        </div>
                      </div>

                      <div className="flex items-center space-x-3 shrink-0">
                        <div className="text-right">
                          <span className="text-sm font-black text-slate-900" style={{ color: cat.color }}>
                            {cat.students.length}
                          </span>
                          <span className="block text-[9px] text-slate-400 font-bold">{pct}% inclusão</span>
                        </div>
                        <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-purple-600 transition-colors" />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Box 2: Detalhamento dos Recursos de Acessibilidade Solicitados no SAEB */}
          <div className="bg-slate-50/70 p-4 rounded-2xl border border-slate-200 space-y-3 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                <h4 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                  <ClipboardList className="w-4 h-4 text-amber-600" />
                  <span>Detalhamento dos Recursos de Acessibilidade SAEB</span>
                </h4>
                <span className="text-[10px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">
                  {comRecursos} Solicitantes ({saebResourcesBreakdown.length} tipos)
                </span>
              </div>
              <p className="text-[11px] text-slate-500 my-2">
                Apoios operacionais requeridos para garantir equidade na aplicação do SAEB / Censo.
              </p>

              {/* SAEB Resources List */}
              <div className="space-y-2 mt-3 max-h-72 overflow-y-auto pr-1">
                {saebResourcesBreakdown.length > 0 ? (
                  saebResourcesBreakdown.map((res, idx) => {
                    const pct = comRecursos ? Math.round((res.count / comRecursos) * 100) : 0;
                    return (
                      <div
                        key={`saeb-res-${idx}`}
                        onClick={() => openStudentsDrilldown(`Recurso SAEB: ${res.resourceName} (${res.count})`, `Alunos que solicitaram "${res.resourceName}" no SAEB`, res.students)}
                        className="bg-white border border-slate-200 hover:border-amber-400 p-2.5 rounded-xl cursor-pointer transition-all flex items-center justify-between group shadow-2xs"
                      >
                        <div className="flex items-center space-x-2.5 min-w-0">
                          <div className="p-1.5 bg-amber-100 text-amber-800 rounded-lg shrink-0">
                            <Sparkles className="w-3.5 h-3.5" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 group-hover:text-amber-800 truncate">
                              {res.resourceName}
                            </p>
                            <p className="text-[10px] text-slate-500">Recurso de acessibilidade cadastrado</p>
                          </div>
                        </div>

                        <div className="flex items-center space-x-3 shrink-0">
                          <div className="text-right">
                            <span className="text-sm font-black text-amber-700">{res.count}</span>
                            <span className="block text-[9px] text-slate-400 font-bold">{pct}% dos recursos</span>
                          </div>
                          <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-amber-600 transition-colors" />
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="p-6 text-center text-slate-400 text-xs">
                    Nenhum recurso específico cadastrado na base.
                  </div>
                )}
              </div>
            </div>
          </div>

        </div>

        {/* 4. CROSS TABLES: INCLUSÃO POR ZONA, ETAPA E TURMAS COM MAIOR CONCENTRAÇÃO */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          
          {/* Card 1: Inclusão x Zona */}
          <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200 space-y-3 flex flex-col justify-between">
            <div>
              <h4 className="text-xs font-extrabold text-slate-800 mb-1">Inclusão por Zona de Residência</h4>
              <p className="text-[11px] text-slate-500 mb-2">Distribuição entre estudantes rurais e urbanos.</p>
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={pcdByZoneData} margin={{ top: 10, right: 10, left: -15, bottom: 0 }}>
                    <XAxis dataKey="name" stroke="#475569" fontSize={11} fontWeight={600} />
                    <YAxis stroke="#475569" fontSize={10} />
                    <Tooltip contentStyle={{ backgroundColor: '#ffffff', borderColor: '#cbd5e1', borderRadius: '12px', fontSize: '11px' }} />
                    <Bar
                      dataKey="qtd"
                      name="Alunos em Inclusão"
                      radius={[6, 6, 0, 0]}
                      onClick={(data, index) => {
                        const item = getBarDatum(data, index, pcdByZoneData);
                        if (item) openStudentsDrilldown(`Alunos em Inclusão (${item.name})`, `Estudantes da ${item.name}`, item.list);
                      }}
                      className="cursor-pointer hover:opacity-80"
                    >
                      {pcdByZoneData.map((entry, idx) => (
                        <Cell key={`pcdz-${idx}`} fill={entry.fill} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-slate-200">
              <div
                onClick={() => openStudentsDrilldown(`Inclusão - Zona Rural (${pcdRural.length})`, `Alunos de Inclusão da Zona Rural`, pcdRural)}
                className="p-2 bg-emerald-50 border border-emerald-200 rounded-lg cursor-pointer hover:bg-emerald-100 transition-all text-center"
              >
                <p className="font-bold text-emerald-900 text-[11px]">Rural</p>
                <p className="text-base font-black text-emerald-700">{pcdRural.length}</p>
              </div>
              <div
                onClick={() => openStudentsDrilldown(`Inclusão - Zona Urbana (${pcdUrban.length})`, `Alunos de Inclusão da Zona Urbana`, pcdUrban)}
                className="p-2 bg-sky-50 border border-sky-200 rounded-lg cursor-pointer hover:bg-sky-100 transition-all text-center"
              >
                <p className="font-bold text-sky-900 text-[11px]">Urbana</p>
                <p className="text-base font-black text-sky-700">{pcdUrban.length}</p>
              </div>
            </div>
          </div>

          {/* Card 2: Inclusão x Etapa */}
          <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200 space-y-3 flex flex-col justify-between">
            <div>
              <h4 className="text-xs font-extrabold text-slate-800 mb-1">Inclusão por Etapa de Ensino</h4>
              <p className="text-[11px] text-slate-500 mb-2">Proporção de estudantes atípicos por etapa.</p>
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={pcdByStageData} margin={{ top: 10, right: 10, left: -15, bottom: 0 }}>
                    <XAxis dataKey="etapa" stroke="#475569" fontSize={10} />
                    <YAxis stroke="#475569" fontSize={10} />
                    <Tooltip contentStyle={{ backgroundColor: '#ffffff', borderColor: '#cbd5e1', borderRadius: '12px', fontSize: '11px' }} />
                    <Bar
                      dataKey="qtd"
                      name="Alunos em Inclusão"
                      fill="#8b5cf6"
                      radius={[6, 6, 0, 0]}
                      onClick={(data, index) => {
                        const item = getBarDatum(data, index, pcdByStageData);
                        if (item) openStudentsDrilldown(`Alunos em Inclusão (${item.etapa})`, `Inclusão na etapa ${item.etapa}`, item.list);
                      }}
                      className="cursor-pointer hover:opacity-80"
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Value Legend underneath chart */}
            <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-200">
              {pcdByStageData.map((item, idx) => {
                const pct = uniqueInclusionCount ? Math.round((item.qtd / uniqueInclusionCount) * 100) : 0;
                return (
                  <div
                    key={idx}
                    onClick={() => openStudentsDrilldown(`Alunos em Inclusão (${item.etapa})`, `Inclusão na etapa ${item.etapa}`, item.list)}
                    className="p-1.5 bg-purple-50 hover:bg-purple-100 border border-purple-200 rounded-lg text-center flex-1 min-w-[70px] cursor-pointer transition-all"
                  >
                    <p className="font-bold text-purple-950 text-[10px] truncate">{item.etapa}</p>
                    <p className="text-xs font-black text-purple-700">{item.qtd} <span className="text-[9px] font-normal text-purple-500">({pct}%)</span></p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Card 3: Turmas com Maior Concentração de Inclusão (Apoio Pedagógico) */}
          <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200 space-y-3 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-1 border-b border-slate-200">
                <h4 className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                  <Building className="w-4 h-4 text-purple-600" />
                  <span>Turmas com Maior Demanda de Inclusão</span>
                </h4>
                <span className="text-[10px] font-bold text-purple-700 bg-purple-100 px-2 py-0.5 rounded-full">
                  {classInclusionList.length} turmas
                </span>
              </div>
              <p className="text-[11px] text-slate-500 my-1">
                Turmas únicas prioritárias para alocação de mediadores, auxiliares e salas de recurso.
              </p>

              <div className="space-y-1.5 mt-2 max-h-56 overflow-y-auto pr-1 text-xs">
                {classInclusionList.map((c, idx) => (
                  <div
                    key={`cls-inc-${c.classRecord.codigoTurma || idx}`}
                    onClick={() => openStudentsDrilldown(`Turma: ${c.nomeTurma} (${c.uniqueInclusionCount} alunos em inclusão)`, `${c.schoolName ? c.schoolName + ' • ' : ''}${c.etapa} (${c.turno})`, c.inclusionList)}
                    className="p-2 bg-white border border-slate-200 hover:border-purple-300 rounded-lg cursor-pointer transition-all flex items-center justify-between group"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 group-hover:text-purple-700 truncate">
                        {c.nomeTurma}
                      </p>
                      <p className="text-[10px] text-slate-500 truncate">
                        {c.schoolName ? `${c.schoolName} • ` : ''}{c.etapa} ({c.turno})
                      </p>
                    </div>

                    <div className="flex items-center space-x-2 shrink-0">
                      <span className="px-2 py-0.5 bg-purple-100 text-purple-800 rounded-md font-black text-xs">
                        {c.uniqueInclusionCount} {c.uniqueInclusionCount === 1 ? 'aluno' : 'alunos'}
                      </span>
                      <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-purple-600" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

        </div>

        {/* 5. NEW INTELLIGENT ANALYSIS: AUDITORIA DE PROFISSIONAIS DE APOIO ESCOLAR */}
        <div className="bg-slate-50/90 rounded-2xl p-4.5 border border-slate-200/90 space-y-4">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-200">
            <div className="flex items-center space-x-2.5">
              <div className="p-2 bg-rose-100 text-rose-700 rounded-xl border border-rose-200">
                <UserCheck className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs sm:text-sm font-black text-slate-900 uppercase tracking-wider">
                  Análise Inteligente: Cobertura de Profissionais de Apoio Escolar
                </h4>
                <p className="text-[11px] text-slate-500">
                  Cargo oficial INEP: <strong>"Profissional de apoio escolar para aluno(a)s com deficiência"</strong> ({supportAnalysis.totalSupportProfessionals} profissionais únicos na rede)
                </p>
              </div>
            </div>
            <div
              onClick={() => openTeachersDrilldown(
                `Profissionais de Apoio Escolar (${supportAnalysis.totalSupportProfessionals})`,
                `Todos os profissionais com a função "Profissional de apoio escolar para aluno(a)s com deficiência"`,
                supportAnalysis.allSupportProfessionals.flatMap(a => a.rawRecords.slice(0, 1)),
                'cpf_unico'
              )}
              className="px-3 py-1.5 bg-white hover:bg-purple-50 border border-slate-200 hover:border-purple-300 rounded-xl text-xs font-extrabold text-purple-800 cursor-pointer flex items-center gap-1.5 shadow-2xs transition-all"
            >
              <Users className="w-3.5 h-3.5 text-purple-600" />
              <span>Ver {supportAnalysis.totalSupportProfessionals} Profissionais de Apoio</span>
            </div>
          </div>

          {/* 4 Summary Cards for Support Professional Audit */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            
            {/* Card A: Turmas Inclusivas COM Profissional de Apoio (Verde) */}
            <div
              onClick={() => openClassesDrilldown(
                `Turmas Inclusivas COM Profissional de Apoio (${supportAnalysis.classesCoveredOk.length + supportAnalysis.classesWithMultiShiftSupport.length + supportAnalysis.classesWithSameShiftConflict.length})`,
                `Turmas que possuem alunos com deficiência/transtorno e contam com profissional de apoio vinculado`,
                [...supportAnalysis.classesCoveredOk, ...supportAnalysis.classesWithMultiShiftSupport, ...supportAnalysis.classesWithSameShiftConflict].map(c => c.classRecord)
              )}
              className="p-3.5 rounded-xl border bg-emerald-50/80 hover:bg-emerald-100/80 border-emerald-200 text-emerald-950 cursor-pointer transition-all flex flex-col justify-between group"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold flex items-center gap-1.5 text-emerald-900">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>Turmas c/ Apoio</span>
                  </span>
                  <span className="px-2 py-0.5 bg-emerald-200 text-emerald-900 rounded-full text-[11px] font-black">
                    {supportAnalysis.totalInclusionClasses - supportAnalysis.classesWithoutSupport.length} Turmas
                  </span>
                </div>
                <p className="text-[11px] text-emerald-800 mt-2 leading-tight">
                  <strong>{supportAnalysis.totalInclusionClasses - supportAnalysis.classesWithoutSupport.length} de {supportAnalysis.totalInclusionClasses}</strong> turmas com alunos de inclusão possuem Profissional de Apoio vinculado.
                </p>
              </div>
              <div className="mt-3 pt-2 border-t border-emerald-200/70 flex items-center justify-between text-[11px] font-bold text-emerald-900 group-hover:underline">
                <span>Ver turmas cobertas</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </div>
            </div>

            {/* Card B: ALERTA VERMELHO - Turmas Inclusivas SEM Profissional de Apoio */}
            <div
              onClick={() => openClassesDrilldown(
                `🔴 ALERTA VERMELHO: Turmas Inclusivas SEM Profissional de Apoio (${supportAnalysis.classesWithoutSupport.length})`,
                `Turmas que possuem alunos com deficiência ou transtorno, mas NÃO têm Profissional de Apoio vinculado`,
                supportAnalysis.classesWithoutSupport.map(c => c.classRecord)
              )}
              className={`p-3.5 rounded-xl border cursor-pointer transition-all flex flex-col justify-between group ${
                supportAnalysis.classesWithoutSupport.length > 0
                  ? 'bg-red-50/90 hover:bg-red-100/90 border-red-300 text-red-950'
                  : 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
              }`}
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold flex items-center gap-1.5 text-red-900">
                    <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
                    <span>Turmas SEM Apoio</span>
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-black ${
                    supportAnalysis.classesWithoutSupport.length > 0 ? 'bg-red-200 text-red-900' : 'bg-emerald-200 text-emerald-900'
                  }`}>
                    {supportAnalysis.classesWithoutSupport.length} Turmas
                  </span>
                </div>
                <p className="text-[11px] text-red-800 mt-2 leading-tight">
                  <strong>{supportAnalysis.classesWithoutSupport.length} turma(s)</strong> têm alunos com deficiência/transtorno sem nenhum Profissional de Apoio vinculado.
                </p>
              </div>
              <div className="mt-3 pt-2 border-t border-red-200 flex items-center justify-between text-[11px] font-bold text-red-900 group-hover:underline">
                <span>Ver turmas desassistidas</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </div>
            </div>

            {/* Card C: ALERTA VERMELHO - Conflito de Horário (Mesmo Turno em 2+ Turmas) */}
            <div
              onClick={() => openTeachersDrilldown(
                `🔴 ALERTA VERMELHO: Profissionais de Apoio no Mesmo Horário/Turno (${supportAnalysis.professionalsSameShiftConflict.length})`,
                `Profissionais de apoio vinculados a 2 ou mais turmas que funcionam no mesmo turno/horário`,
                supportAnalysis.professionalsSameShiftConflict.flatMap(a => a.rawRecords.slice(0, 1)),
                'cpf_unico'
              )}
              className={`p-3.5 rounded-xl border cursor-pointer transition-all flex flex-col justify-between group ${
                supportAnalysis.professionalsSameShiftConflict.length > 0
                  ? 'bg-red-50/90 hover:bg-red-100/90 border-red-300 text-red-950'
                  : 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
              }`}
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold flex items-center gap-1.5 text-red-900">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                    <span>Conflito Mesmo Turno</span>
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-black ${
                    supportAnalysis.professionalsSameShiftConflict.length > 0 ? 'bg-red-200 text-red-900' : 'bg-emerald-200 text-emerald-900'
                  }`}>
                    {supportAnalysis.professionalsSameShiftConflict.length} Profissionais
                  </span>
                </div>
                <p className="text-[11px] text-red-800 mt-2 leading-tight">
                  {supportAnalysis.professionalsSameShiftConflict.length > 0 ? (
                    <>
                      <strong>{supportAnalysis.professionalsSameShiftConflict.length} profissional(is)</strong> estão alocados em mais de uma turma no <strong>mesmo horário/turno</strong>.
                    </>
                  ) : (
                    <>Nenhum profissional de apoio possui choque de horário no mesmo turno.</>
                  )}
                </p>
              </div>
              <div className="mt-3 pt-2 border-t border-red-200 flex items-center justify-between text-[11px] font-bold text-red-900 group-hover:underline">
                <span>Ver conflitos de horário</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </div>
            </div>

            {/* Card D: ALERTA LARANJA - Múltiplas Turmas em Turnos Diferentes */}
            <div
              onClick={() => openTeachersDrilldown(
                `🟠 ALERTA LARANJA: Profissionais de Apoio em Turnos Diferentes (${supportAnalysis.professionalsDifferentShiftMulti.length})`,
                `Profissionais de apoio vinculados a mais de uma turma em turnos distintos (ex: Matutino e Vespertino)`,
                supportAnalysis.professionalsDifferentShiftMulti.flatMap(a => a.rawRecords.slice(0, 1)),
                'cpf_unico'
              )}
              className={`p-3.5 rounded-xl border cursor-pointer transition-all flex flex-col justify-between group ${
                supportAnalysis.professionalsDifferentShiftMulti.length > 0
                  ? 'bg-amber-50/90 hover:bg-amber-100/90 border-amber-300 text-amber-950'
                  : 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
              }`}
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold flex items-center gap-1.5 text-amber-900">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>Dobra (Turnos Distintos)</span>
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-black ${
                    supportAnalysis.professionalsDifferentShiftMulti.length > 0 ? 'bg-amber-200 text-amber-900' : 'bg-emerald-200 text-emerald-900'
                  }`}>
                    {supportAnalysis.professionalsDifferentShiftMulti.length} Profissionais
                  </span>
                </div>
                <p className="text-[11px] text-amber-900 mt-2 leading-tight">
                  {supportAnalysis.professionalsDifferentShiftMulti.length > 0 ? (
                    <>
                      <strong>{supportAnalysis.professionalsDifferentShiftMulti.length} profissional(is)</strong> atuam em 2+ turmas em <strong>horários/turnos diferentes</strong> (alerta leve).
                    </>
                  ) : (
                    <>Nenhum profissional de apoio atua em múltiplos turnos simultaneamente.</>
                  )}
                </p>
              </div>
              <div className="mt-3 pt-2 border-t border-amber-200 flex items-center justify-between text-[11px] font-bold text-amber-900 group-hover:underline">
                <span>Ver profissionais em dobra</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </div>
            </div>

          </div>

          {/* Detailed Lists: Turmas sem Profissional de Apoio & Alertas de Alocação */}
          {(supportAnalysis.classesWithoutSupport.length > 0 || supportAnalysis.professionalsSameShiftConflict.length > 0 || supportAnalysis.professionalsDifferentShiftMulti.length > 0) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
              
              {/* List 1: Turmas com Alunos PCD/Transtorno SEM Profissional de Apoio */}
              <div className="bg-white border border-red-200 rounded-xl p-3.5 space-y-2">
                <div className="flex items-center justify-between border-b border-red-100 pb-2">
                  <span className="text-xs font-extrabold text-red-900 flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-red-600 shrink-0" />
                    <span>Turmas com Alunos de Inclusão SEM Profissional de Apoio ({supportAnalysis.classesWithoutSupport.length})</span>
                  </span>
                </div>
                <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                  {supportAnalysis.classesWithoutSupport.length > 0 ? (
                    supportAnalysis.classesWithoutSupport.map((item, idx) => (
                      <div
                        key={`no-sup-${idx}`}
                        onClick={() => openStudentsDrilldown(
                          `Turma SEM Apoio: ${item.nomeTurma} (${item.inclusionStudents.length} aluno(s) de inclusão)`,
                          `${item.schoolName ? item.schoolName + ' • ' : ''}${item.etapaEnsino} (${item.turno})`,
                          item.inclusionStudents
                        )}
                        className="p-2 bg-red-50/60 hover:bg-red-100/80 border border-red-200/80 rounded-lg cursor-pointer transition-all flex items-center justify-between text-xs"
                      >
                        <div className="min-w-0 pr-2">
                          <p className="font-bold text-red-950 truncate">
                            {item.nomeTurma} {item.schoolName ? `— ${item.schoolName}` : ''}
                          </p>
                          <p className="text-[10px] text-red-700 truncate">
                            {item.etapaEnsino} ({item.turno}) • {item.pcdStudents.length} PCD/TEA, {item.transtornosStudents.length} Transtorno(s)
                          </p>
                        </div>
                        <span className="px-2 py-0.5 bg-red-200 text-red-900 rounded-md font-black text-[11px] shrink-0">
                          {item.inclusionStudents.length} {item.inclusionStudents.length === 1 ? 'aluno' : 'alunos'}
                        </span>
                      </div>
                    ))
                  ) : (
                    <p className="text-xs text-emerald-700 font-semibold py-4 text-center">
                      Todas as turmas com alunos de inclusão possuem Profissional de Apoio!
                    </p>
                  )}
                </div>
              </div>

              {/* List 2: Profissionais de Apoio com Múltiplos Vínculos (Vermelho = Mesmo Turno | Laranja = Turnos Diferentes) */}
              <div className="bg-white border border-amber-200 rounded-xl p-3.5 space-y-2">
                <div className="flex items-center justify-between border-b border-amber-100 pb-2">
                  <span className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>Profissionais de Apoio em Múltiplas Turmas ({supportAnalysis.professionalsSameShiftConflict.length + supportAnalysis.professionalsDifferentShiftMulti.length})</span>
                  </span>
                </div>
                <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                  {[...supportAnalysis.professionalsSameShiftConflict, ...supportAnalysis.professionalsDifferentShiftMulti].length > 0 ? (
                    [...supportAnalysis.professionalsSameShiftConflict, ...supportAnalysis.professionalsDifferentShiftMulti].map((alloc, idx) => {
                      const isRed = alloc.alertLevel === 'vermelho_mesmo_horario';
                      return (
                        <div
                          key={`sup-alloc-${idx}`}
                          onClick={() => openTeachersDrilldown(
                            `${isRed ? '🔴 Conflito de Horário' : '🟠 Múltiplos Turnos'}: ${alloc.nome}`,
                            alloc.alertDescription,
                            alloc.rawRecords.slice(0, 1),
                            'cpf_unico'
                          )}
                          className={`p-2 rounded-lg border cursor-pointer transition-all flex items-center justify-between text-xs ${
                            isRed
                              ? 'bg-red-50/80 hover:bg-red-100 border-red-300 text-red-950'
                              : 'bg-amber-50/80 hover:bg-amber-100 border-amber-300 text-amber-950'
                          }`}
                        >
                          <div className="min-w-0 pr-2">
                            <p className="font-bold truncate flex items-center gap-1.5">
                              <span className={`w-2 h-2 rounded-full shrink-0 ${isRed ? 'bg-red-600' : 'bg-amber-500'}`} />
                              <span>{alloc.nome}</span>
                            </p>
                            <p className={`text-[10px] truncate ${isRed ? 'text-red-800' : 'text-amber-800'}`}>
                              {alloc.alertDescription}
                            </p>
                          </div>
                          <span className={`px-2 py-0.5 rounded-md font-black text-[10px] shrink-0 ${
                            isRed ? 'bg-red-200 text-red-900' : 'bg-amber-200 text-amber-900'
                          }`}>
                            {isRed ? 'MESMO HORÁRIO' : 'TURNOS DISTINTOS'}
                          </span>
                        </div>
                      );
                    })
                  ) : (
                    <p className="text-xs text-emerald-700 font-semibold py-4 text-center">
                      Cada profissional de apoio está vinculado a apenas 1 turma exclusiva.
                    </p>
                  )}
                </div>
              </div>

            </div>
          )}
        </div>

      </div>

      {/* ========================================== */}
      {/* SECTION 3: ORGANIZAÇÃO PEDAGÓGICA (TODOS OS GRÁFICOS VISÍVEIS) */}
      {/* ========================================== */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 text-slate-800 shadow-xs space-y-5">
        
        <div className="flex items-center space-x-2.5 pb-3 border-b border-slate-100">
          <div className="p-2 bg-blue-50 text-blue-600 rounded-xl border border-blue-200">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-extrabold text-slate-900">
              3. Organização Pedagógica: Etapa de Ensino, Turno & Jornada
            </h3>
            <p className="text-xs text-slate-500">
              Distribuição de estudantes por Etapa de Ensino x Turno e Etapa de Ensino x Zona de Residência.
            </p>
          </div>
        </div>

        {/* BOTH CHARTS VISIBLE SIDE BY SIDE */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          
          {/* Chart 1: Etapa x Turno */}
          <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200 space-y-2 flex flex-col justify-between">
            <div>
              <h4 className="text-xs font-extrabold text-slate-800">Distribuição por Etapa x Turno (Empilhado)</h4>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={stageShiftData} margin={{ top: 10, right: 10, left: -15, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="etapa" stroke="#475569" fontSize={10} />
                    <YAxis stroke="#475569" fontSize={10} />
                    <Tooltip contentStyle={{ backgroundColor: '#ffffff', borderColor: '#cbd5e1', borderRadius: '12px', fontSize: '11px' }} />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Bar
                      dataKey="Matutino"
                      name="Matutino"
                      fill="#2563eb"
                      stackId="st"
                      onClick={(data, index) => {
                        const item = getBarDatum(data, index, stageShiftData);
                        if (item) openStudentsDrilldown(`Alunos: Matutino (${item.etapa})`, `Alunos do turno Matutino na etapa ${item.etapa}`, item.matList);
                      }}
                      className="cursor-pointer hover:opacity-80"
                    />
                    <Bar
                      dataKey="Vespertino"
                      name="Vespertino"
                      fill="#d97706"
                      stackId="st"
                      onClick={(data, index) => {
                        const item = getBarDatum(data, index, stageShiftData);
                        if (item) openStudentsDrilldown(`Alunos: Vespertino (${item.etapa})`, `Alunos do turno Vespertino na etapa ${item.etapa}`, item.vespList);
                      }}
                      className="cursor-pointer hover:opacity-80"
                    />
                    <Bar
                      dataKey="Noturno"
                      name="Noturno"
                      fill="#9333ea"
                      stackId="st"
                      onClick={(data, index) => {
                        const item = getBarDatum(data, index, stageShiftData);
                        if (item) openStudentsDrilldown(`Alunos: Noturno (${item.etapa})`, `Alunos do turno Noturno na etapa ${item.etapa}`, item.notList);
                      }}
                      className="cursor-pointer hover:opacity-80"
                    />
                    <Bar
                      dataKey="Integral"
                      name="Tempo Integral"
                      fill="#059669"
                      stackId="st"
                      radius={[6, 6, 0, 0]}
                      onClick={(data, index) => {
                        const item = getBarDatum(data, index, stageShiftData);
                        if (item) openStudentsDrilldown(`Alunos: Tempo Integral (${item.etapa})`, `Alunos de Tempo Integral na etapa ${item.etapa}`, item.tegList);
                      }}
                      className="cursor-pointer hover:opacity-80"
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Value Legend underneath chart */}
            <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-200">
              {stageShiftData.map((item, idx) => (
                <div key={idx} className="p-2 bg-white border border-slate-200 rounded-lg text-xs space-y-1 flex-1 min-w-[100px]">
                  <p className="font-extrabold text-slate-900 text-[11px] border-b border-slate-100 pb-0.5 truncate">{item.etapa} ({item.total})</p>
                  <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[10px]">
                    {item.Matutino > 0 && <span className="text-blue-700 font-bold">Mat: {item.Matutino}</span>}
                    {item.Vespertino > 0 && <span className="text-amber-700 font-bold">Vesp: {item.Vespertino}</span>}
                    {item.Noturno > 0 && <span className="text-purple-700 font-bold">Not: {item.Noturno}</span>}
                    {item.Integral > 0 && <span className="text-emerald-700 font-bold">Integ: {item.Integral}</span>}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Chart 2: Etapa x Zona */}
          <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200 space-y-2 flex flex-col justify-between">
            <div>
              <h4 className="text-xs font-extrabold text-slate-800">Distribuição por Etapa x Zona de Residência</h4>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={stageZoneData} margin={{ top: 10, right: 10, left: -15, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="etapa" stroke="#475569" fontSize={10} />
                    <YAxis stroke="#475569" fontSize={10} />
                    <Tooltip contentStyle={{ backgroundColor: '#ffffff', borderColor: '#cbd5e1', borderRadius: '12px', fontSize: '11px' }} />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Bar
                      dataKey="Rural"
                      name="Zona Rural"
                      fill="#16a34a"
                      stackId="sz"
                      onClick={(data, index) => {
                        const item = getBarDatum(data, index, stageZoneData);
                        if (item) openStudentsDrilldown(`Alunos Zona Rural (${item.etapa})`, `Alunos rurais na etapa ${item.etapa}`, item.ruralList);
                      }}
                      className="cursor-pointer hover:opacity-80"
                    />
                    <Bar
                      dataKey="Urbana"
                      name="Zona Urbana"
                      fill="#0284c7"
                      stackId="sz"
                      radius={[6, 6, 0, 0]}
                      onClick={(data, index) => {
                        const item = getBarDatum(data, index, stageZoneData);
                        if (item) openStudentsDrilldown(`Alunos Zona Urbana (${item.etapa})`, `Alunos urbanos na etapa ${item.etapa}`, item.urbanList);
                      }}
                      className="cursor-pointer hover:opacity-80"
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Value Legend underneath chart */}
            <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-200">
              {stageZoneData.map((item, idx) => (
                <div key={idx} className="p-2 bg-white border border-slate-200 rounded-lg text-xs space-y-1 flex-1 min-w-[100px]">
                  <p className="font-extrabold text-slate-900 text-[11px] border-b border-slate-100 pb-0.5 truncate">{item.etapa} ({item.total})</p>
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="text-emerald-700 font-bold">Rural: {item.Rural}</span>
                    <span className="text-sky-700 font-bold">Urbana: {item.Urbana}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

        </div>

        {/* FULL TIME METRIC BANNER */}
        <div
          onClick={() => {
            const integralList = integralCompAnalysis.totalIntegralStudents;
            openStudentsDrilldown(`Alunos em Tempo Integral 7h+ (${integralList.length})`, `Estudantes com jornada escolar igual ou superior a 35 horas semanais`, integralList);
          }}
          className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between cursor-pointer hover:bg-emerald-100 transition-all text-xs"
        >
          <div className="flex items-center space-x-2">
            <Clock className="w-4 h-4 text-emerald-700 shrink-0" />
            <span className="font-extrabold text-emerald-950">
              Atendimento em Tempo Integral (Jornada de 35h+ Semanais):
            </span>
          </div>
          <span className="text-sm font-black text-emerald-800">
            {integralStudents} alunos ({integralPct}% da escola)
          </span>
        </div>

      </div>

      {/* ========================================== */}
      {/* SECTION 4: DEMOGRAFIA (GÊNERO x ETAPA, ZONA, TURNO - TODOS VISÍVEIS) */}
      {/* ========================================== */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 text-slate-800 shadow-xs space-y-5">
        
        <div className="flex items-center space-x-2.5 pb-3 border-b border-slate-100">
          <div className="p-2 bg-pink-50 text-pink-600 rounded-xl border border-pink-200">
            <PieIcon className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-extrabold text-slate-900">
              4. Perfil Demográfico por Gênero Biológico
            </h3>
            <p className="text-xs text-slate-500">
              Cruzamento simultâneo de Gênero (Feminino / Masculino) por Etapa de Ensino, Zona de Residência e Turno.
            </p>
          </div>
        </div>

        {/* ALL DEMOGRAPHIC CARDS VISIBLE */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          
          {/* Card 1: Gênero x Etapa */}
          <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200 space-y-2 flex flex-col justify-between">
            <div>
              <h4 className="text-xs font-extrabold text-slate-800">Proporção de Gênero por Etapa de Ensino</h4>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={genderByStageData} margin={{ top: 10, right: 10, left: -15, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="etapa" stroke="#475569" fontSize={10} />
                    <YAxis stroke="#475569" fontSize={10} />
                    <Tooltip contentStyle={{ backgroundColor: '#ffffff', borderColor: '#cbd5e1', borderRadius: '12px', fontSize: '11px' }} />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Bar
                      dataKey="Feminino"
                      name="Feminino"
                      fill="#ec4899"
                      onClick={(data, index) => {
                        const item = getBarDatum(data, index, genderByStageData);
                        if (item) openStudentsDrilldown(`Alunas (Feminino) - ${item.etapa}`, `Alunas na etapa ${item.etapa}`, item.femList);
                      }}
                      className="cursor-pointer hover:opacity-80"
                    />
                    <Bar
                      dataKey="Masculino"
                      name="Masculino"
                      fill="#0284c7"
                      onClick={(data, index) => {
                        const item = getBarDatum(data, index, genderByStageData);
                        if (item) openStudentsDrilldown(`Alunos (Masculino) - ${item.etapa}`, `Alunos na etapa ${item.etapa}`, item.mascList);
                      }}
                      className="cursor-pointer hover:opacity-80"
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Value Legend underneath chart */}
            <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-200">
              {genderByStageData.map((item, idx) => (
                <div key={idx} className="p-2 bg-white border border-slate-200 rounded-lg text-xs space-y-1 flex-1 min-w-[100px]">
                  <p className="font-extrabold text-slate-900 text-[11px] border-b border-slate-100 pb-0.5 truncate">{item.etapa} ({item.total})</p>
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="text-pink-700 font-bold">Fem: {item.Feminino}</span>
                    <span className="text-sky-700 font-bold">Masc: {item.Masculino}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Card 2: Gênero x Zona */}
          <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200 space-y-3 flex flex-col justify-between">
            <div>
              <h4 className="text-xs font-extrabold text-slate-800 mb-2">Gênero x Zona de Residência</h4>
              <div className="grid grid-cols-2 gap-2.5">
                {genderByZoneData.map((item, idx) => (
                  <div
                    key={`gz-${idx}`}
                    onClick={() => openStudentsDrilldown(`Alunos: ${item.name} (${item.qtd})`, `Demografia por Zona de Residência`, item.list)}
                    className="bg-white border border-slate-200 hover:border-pink-300 p-2.5 rounded-xl cursor-pointer transition-all space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold text-slate-700 leading-tight">{item.name}</span>
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: item.fill }} />
                    </div>
                    <p className="text-xl font-black" style={{ color: item.fill }}>{item.qtd}</p>
                    <p className="text-[10px] text-slate-500">{uniqueStudentsCount ? Math.round((item.qtd / uniqueStudentsCount) * 100) : 0}% da escola</p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Card 3: Gênero x Turno */}
          <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200 space-y-2 flex flex-col justify-between">
            <div>
              <h4 className="text-xs font-extrabold text-slate-800">Proporção de Gênero por Turno de Estudo</h4>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={genderByShiftData} margin={{ top: 10, right: 10, left: -15, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="turno" stroke="#475569" fontSize={10} />
                    <YAxis stroke="#475569" fontSize={10} />
                    <Tooltip contentStyle={{ backgroundColor: '#ffffff', borderColor: '#cbd5e1', borderRadius: '12px', fontSize: '11px' }} />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Bar
                      dataKey="Feminino"
                      name="Feminino"
                      fill="#f472b6"
                      onClick={(data, index) => {
                        const item = getBarDatum(data, index, genderByShiftData);
                        if (item) openStudentsDrilldown(`Alunas (Feminino) - Turno ${item.turno}`, `Alunas do turno ${item.turno}`, item.femList);
                      }}
                      className="cursor-pointer hover:opacity-80"
                    />
                    <Bar
                      dataKey="Masculino"
                      name="Masculino"
                      fill="#38bdf8"
                      onClick={(data, index) => {
                        const item = getBarDatum(data, index, genderByShiftData);
                        if (item) openStudentsDrilldown(`Alunos (Masculino) - Turno ${item.turno}`, `Alunos do turno ${item.turno}`, item.mascList);
                      }}
                      className="cursor-pointer hover:opacity-80"
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Value Legend underneath chart */}
            <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-200">
              {genderByShiftData.map((item, idx) => (
                <div key={idx} className="p-2 bg-white border border-slate-200 rounded-lg text-xs space-y-1 flex-1 min-w-[90px]">
                  <p className="font-extrabold text-slate-900 text-[11px] border-b border-slate-100 pb-0.5 truncate">{item.turno} ({item.total})</p>
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="text-pink-700 font-bold">Fem: {item.Feminino}</span>
                    <span className="text-sky-700 font-bold">Masc: {item.Masculino}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

        </div>

      </div>

      {/* ========================================== */}
      {/* SECTION 5: CORPO DOCENTE - TODAS AS ESCOLARIDADES (FUNDAMENTAL, MÉDIO, SUPERIOR, PÓS-GRADUAÇÃO) */}
      {/* ========================================== */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 text-slate-800 shadow-xs space-y-5">
        
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 bg-emerald-50 text-emerald-600 rounded-xl border border-emerald-200 shrink-0">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                5. Corpo Docente: Vínculo Funcional x Nível Completo de Escolaridade
              </h3>
              <p className="text-xs text-slate-500">
                Alterne entre os <strong>{teachersBySchoolCount} profissionais Por Escola (Critério Censo em sala)</strong> e os <strong>{teachersCount} CPFs Únicos na Rede</strong>.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs">
              <button
                type="button"
                onClick={() => setOverviewTeacherMode('por_escola')}
                className={`px-3 py-1.5 rounded-lg font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                  overviewTeacherMode === 'por_escola'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                <span>Por Escola (Censo): {teachersBySchoolCount}</span>
              </button>
              <button
                type="button"
                onClick={() => setOverviewTeacherMode('cpf_unico')}
                className={`px-3 py-1.5 rounded-lg font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                  overviewTeacherMode === 'cpf_unico'
                    ? 'bg-blue-600 text-white shadow-2xs'
                    : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                <span>CPF Único: {teachersCount}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() =>
                openTeachersDrilldown(
                  overviewTeacherMode === 'por_escola'
                    ? `Lista de Profissionais Por Escola (${teachersBySchoolCount} em sala)`
                    : `Lista de Profissionais por CPF Único (${teachersCount})`,
                  `${schoolName} — Censo ${dataset.year}`,
                  teachersBySchoolList,
                  overviewTeacherMode
                )
              }
              className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-extrabold cursor-pointer transition-all shadow-2xs"
            >
              Ver / Imprimir Lista ({overviewTeacherMode === 'por_escola' ? teachersBySchoolCount : teachersCount})
            </button>
          </div>
        </div>

        {/* COMPARATIVE BAR CHART: VÍNCULO X TODAS AS ESCOLARIDADES */}
        <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200 space-y-2 flex flex-col justify-between">
          <div>
            <h4 className="text-xs font-extrabold text-slate-800">Distribuição Comparativa de Nível de Formação por Vínculo</h4>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={teacherEducationChartData} margin={{ top: 10, right: 10, left: -15, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="nivel" stroke="#475569" fontSize={11} fontWeight={600} />
                  <YAxis stroke="#475569" fontSize={10} />
                  <Tooltip contentStyle={{ backgroundColor: '#ffffff', borderColor: '#cbd5e1', borderRadius: '12px', fontSize: '11px' }} />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar
                    dataKey="efetivos"
                    name="Efetivos / Concursados"
                    fill="#059669"
                    radius={[6, 6, 0, 0]}
                    onClick={(data, index) => {
                      const item = getBarDatum(data, index, teacherEducationChartData);
                      if (item) openTeachersDrilldown(`Professores Efetivos (${item.nivel})`, `Docentes efetivos com ${item.nivel}`, item.efetivosList, overviewTeacherMode);
                    }}
                    className="cursor-pointer hover:opacity-80"
                  />
                  <Bar
                    dataKey="temporarios"
                    name="Contrato Temporário"
                    fill="#d97706"
                    radius={[6, 6, 0, 0]}
                    onClick={(data, index) => {
                      const item = getBarDatum(data, index, teacherEducationChartData);
                      if (item) openTeachersDrilldown(`Professores Temporários (${item.nivel})`, `Docentes temporários com ${item.nivel}`, item.temporariosList, overviewTeacherMode);
                    }}
                    className="cursor-pointer hover:opacity-80"
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Value Legend underneath chart */}
          <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-200">
            {teacherEducationChartData.map((item, idx) => (
              <div key={idx} className="p-2 bg-white border border-slate-200 rounded-lg text-xs space-y-1 flex-1 min-w-[120px]">
                <p className="font-extrabold text-slate-900 text-[11px] border-b border-slate-100 pb-0.5 truncate">{item.nivel} ({item.efetivos + item.temporarios})</p>
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-emerald-700 font-bold">Efetivos: {item.efetivos}</span>
                  <span className="text-amber-700 font-bold">Temp: {item.temporarios}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* DETAILED CARDS GRID FOR ALL EDUCATION LEVELS PER VÍNCULO */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          
          {/* Card: Efetivos / Concursados */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <div className="flex items-center space-x-2">
                <Briefcase className="w-4 h-4 text-emerald-600" />
                <span className="font-extrabold text-slate-900 text-sm">Professores Efetivos / Concursados</span>
              </div>
              <span className="text-xs font-black bg-emerald-100 text-emerald-800 px-2.5 py-0.5 rounded-full">
                {efetivosTeachersList.length} docentes
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              
              {/* Fundamental */}
              <div
                onClick={() => openTeachersDrilldown(`Efetivos - Ensino Fundamental (${efetivosEdu.fundamentalList.length})`, `Docentes efetivos com Ensino Fundamental`, efetivosEdu.fundamentalList, overviewTeacherMode)}
                className="p-3 bg-white border border-slate-200 rounded-xl cursor-pointer hover:border-emerald-400 transition-all"
              >
                <p className="text-slate-500 font-bold text-[11px]">Ensino Fundamental:</p>
                <p className="text-lg font-black text-slate-900 mt-0.5">
                  {efetivosEdu.fundamentalList.length}{' '}
                  <span className="text-xs font-normal text-slate-500">
                    ({efetivosTeachersList.length ? Math.round((efetivosEdu.fundamentalList.length / efetivosTeachersList.length) * 100) : 0}%)
                  </span>
                </p>
              </div>

              {/* Médio */}
              <div
                onClick={() => openTeachersDrilldown(`Efetivos - Ensino Médio / Magistério (${efetivosEdu.medioList.length})`, `Docentes efetivos com Ensino Médio ou Magistério`, efetivosEdu.medioList, overviewTeacherMode)}
                className="p-3 bg-white border border-slate-200 rounded-xl cursor-pointer hover:border-emerald-400 transition-all"
              >
                <p className="text-slate-500 font-bold text-[11px]">Ensino Médio / Magistério:</p>
                <p className="text-lg font-black text-slate-900 mt-0.5">
                  {efetivosEdu.medioList.length}{' '}
                  <span className="text-xs font-normal text-slate-500">
                    ({efetivosTeachersList.length ? Math.round((efetivosEdu.medioList.length / efetivosTeachersList.length) * 100) : 0}%)
                  </span>
                </p>
              </div>

              {/* Superior */}
              <div
                onClick={() => openTeachersDrilldown(`Efetivos - Ensino Superior (${efetivosEdu.superiorList.length})`, `Docentes efetivos com Ensino Superior completo`, efetivosEdu.superiorList, overviewTeacherMode)}
                className="p-3 bg-white border border-slate-200 rounded-xl cursor-pointer hover:border-emerald-400 transition-all"
              >
                <p className="text-slate-500 font-bold text-[11px]">Ensino Superior Completo:</p>
                <p className="text-lg font-black text-emerald-700 mt-0.5">
                  {efetivosEdu.superiorList.length}{' '}
                  <span className="text-xs font-normal text-slate-500">
                    ({efetivosTeachersList.length ? Math.round((efetivosEdu.superiorList.length / efetivosTeachersList.length) * 100) : 0}%)
                  </span>
                </p>
              </div>

              {/* Pós-Graduação */}
              <div
                onClick={() => openTeachersDrilldown(`Efetivos - Pós-Graduação (${efetivosEdu.posList.length})`, `Docentes efetivos com Especialização/Mestrado/Doutorado`, efetivosEdu.posList, overviewTeacherMode)}
                className="p-3 bg-white border border-slate-200 rounded-xl cursor-pointer hover:border-indigo-400 transition-all"
              >
                <p className="text-slate-500 font-bold text-[11px]">Pós-Graduação / Especialização:</p>
                <p className="text-lg font-black text-indigo-700 mt-0.5">
                  {efetivosEdu.posList.length}{' '}
                  <span className="text-xs font-normal text-slate-500">
                    ({efetivosTeachersList.length ? Math.round((efetivosEdu.posList.length / efetivosTeachersList.length) * 100) : 0}%)
                  </span>
                </p>
              </div>

            </div>
          </div>

          {/* Card: Contrato Temporário */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <div className="flex items-center space-x-2">
                <Briefcase className="w-4 h-4 text-amber-600" />
                <span className="font-extrabold text-slate-900 text-sm">Professores em Contrato Temporário</span>
              </div>
              <span className="text-xs font-black bg-amber-100 text-amber-800 px-2.5 py-0.5 rounded-full">
                {temporariosTeachersList.length} docentes
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              
              {/* Fundamental */}
              <div
                onClick={() => openTeachersDrilldown(`Temporários - Ensino Fundamental (${temporariosEdu.fundamentalList.length})`, `Docentes temporários com Ensino Fundamental`, temporariosEdu.fundamentalList, overviewTeacherMode)}
                className="p-3 bg-white border border-slate-200 rounded-xl cursor-pointer hover:border-amber-400 transition-all"
              >
                <p className="text-slate-500 font-bold text-[11px]">Ensino Fundamental:</p>
                <p className="text-lg font-black text-slate-900 mt-0.5">
                  {temporariosEdu.fundamentalList.length}{' '}
                  <span className="text-xs font-normal text-slate-500">
                    ({temporariosTeachersList.length ? Math.round((temporariosEdu.fundamentalList.length / temporariosTeachersList.length) * 100) : 0}%)
                  </span>
                </p>
              </div>

              {/* Médio */}
              <div
                onClick={() => openTeachersDrilldown(`Temporários - Ensino Médio / Magistério (${temporariosEdu.medioList.length})`, `Docentes temporários com Ensino Médio ou Magistério`, temporariosEdu.medioList, overviewTeacherMode)}
                className="p-3 bg-white border border-slate-200 rounded-xl cursor-pointer hover:border-amber-400 transition-all"
              >
                <p className="text-slate-500 font-bold text-[11px]">Ensino Médio / Magistério:</p>
                <p className="text-lg font-black text-slate-900 mt-0.5">
                  {temporariosEdu.medioList.length}{' '}
                  <span className="text-xs font-normal text-slate-500">
                    ({temporariosTeachersList.length ? Math.round((temporariosEdu.medioList.length / temporariosTeachersList.length) * 100) : 0}%)
                  </span>
                </p>
              </div>

              {/* Superior */}
              <div
                onClick={() => openTeachersDrilldown(`Temporários - Ensino Superior (${temporariosEdu.superiorList.length})`, `Docentes temporários com Ensino Superior completo`, temporariosEdu.superiorList, overviewTeacherMode)}
                className="p-3 bg-white border border-slate-200 rounded-xl cursor-pointer hover:border-amber-400 transition-all"
              >
                <p className="text-slate-500 font-bold text-[11px]">Ensino Superior Completo:</p>
                <p className="text-lg font-black text-amber-700 mt-0.5">
                  {temporariosEdu.superiorList.length}{' '}
                  <span className="text-xs font-normal text-slate-500">
                    ({temporariosTeachersList.length ? Math.round((temporariosEdu.superiorList.length / temporariosTeachersList.length) * 100) : 0}%)
                  </span>
                </p>
              </div>

              {/* Pós-Graduação */}
              <div
                onClick={() => openTeachersDrilldown(`Temporários - Pós-Graduação (${temporariosEdu.posList.length})`, `Docentes temporários com Especialização/Mestrado/Doutorado`, temporariosEdu.posList, overviewTeacherMode)}
                className="p-3 bg-white border border-slate-200 rounded-xl cursor-pointer hover:border-indigo-400 transition-all"
              >
                <p className="text-slate-500 font-bold text-[11px]">Pós-Graduação / Especialização:</p>
                <p className="text-lg font-black text-indigo-700 mt-0.5">
                  {temporariosEdu.posList.length}{' '}
                  <span className="text-xs font-normal text-slate-500">
                    ({temporariosTeachersList.length ? Math.round((temporariosEdu.posList.length / temporariosTeachersList.length) * 100) : 0}%)
                  </span>
                </p>
              </div>

            </div>
          </div>

        </div>

        {/* TOTAL GENERAL BREAKDOWN FOR TEACHERS */}
        <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2">
            <div className="flex items-center space-x-2">
              <GradIcon className="w-4 h-4 text-blue-600" />
              <span className="font-extrabold text-slate-900 text-sm">
                Total Geral ({overviewTeacherMode === 'por_escola' ? 'Por Escola / Critério Censo' : 'CPFs Únicos na Rede'})
              </span>
            </div>
            <span className="text-xs font-black bg-blue-100 text-blue-800 px-2.5 py-0.5 rounded-full">
              {activeOverviewTeachers.length} profissionais no total
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            
            <div
              onClick={() => openTeachersDrilldown(`Geral - Ensino Fundamental (${totalEdu.fundamentalList.length})`, `Todos os docentes com Ensino Fundamental`, totalEdu.fundamentalList, overviewTeacherMode)}
              className="p-3 bg-white border border-slate-200 rounded-xl cursor-pointer hover:border-blue-400 transition-all text-center"
            >
              <p className="text-slate-500 font-bold text-[11px]">Ensino Fundamental</p>
              <p className="text-xl font-black text-slate-900 mt-0.5">{totalEdu.fundamentalList.length}</p>
              <p className="text-[10px] text-slate-500 font-medium">{activeOverviewTeachers.length ? Math.round((totalEdu.fundamentalList.length / activeOverviewTeachers.length) * 100) : 0}% dos docentes</p>
            </div>

            <div
              onClick={() => openTeachersDrilldown(`Geral - Ensino Médio / Magistério (${totalEdu.medioList.length})`, `Todos os docentes com Ensino Médio ou Magistério`, totalEdu.medioList, overviewTeacherMode)}
              className="p-3 bg-white border border-slate-200 rounded-xl cursor-pointer hover:border-blue-400 transition-all text-center"
            >
              <p className="text-slate-500 font-bold text-[11px]">Ensino Médio / Magistério</p>
              <p className="text-xl font-black text-slate-900 mt-0.5">{totalEdu.medioList.length}</p>
              <p className="text-[10px] text-slate-500 font-medium">{activeOverviewTeachers.length ? Math.round((totalEdu.medioList.length / activeOverviewTeachers.length) * 100) : 0}% dos docentes</p>
            </div>

            <div
              onClick={() => openTeachersDrilldown(`Geral - Ensino Superior (${totalEdu.superiorList.length})`, `Todos os docentes com Ensino Superior completo`, totalEdu.superiorList, overviewTeacherMode)}
              className="p-3 bg-white border border-slate-200 rounded-xl cursor-pointer hover:border-blue-400 transition-all text-center"
            >
              <p className="text-slate-500 font-bold text-[11px]">Ensino Superior Completo</p>
              <p className="text-xl font-black text-blue-700 mt-0.5">{totalEdu.superiorList.length}</p>
              <p className="text-[10px] text-blue-600 font-medium">{activeOverviewTeachers.length ? Math.round((totalEdu.superiorList.length / activeOverviewTeachers.length) * 100) : 0}% dos docentes</p>
            </div>

            <div
              onClick={() => openTeachersDrilldown(`Geral - Pós-Graduação (${totalEdu.posList.length})`, `Todos os docentes com Especialização/Mestrado/Doutorado`, totalEdu.posList, overviewTeacherMode)}
              className="p-3 bg-white border border-slate-200 rounded-xl cursor-pointer hover:border-indigo-400 transition-all text-center"
            >
              <p className="text-slate-500 font-bold text-[11px]">Pós-Graduação / Especialização</p>
              <p className="text-xl font-black text-indigo-700 mt-0.5">{totalEdu.posList.length}</p>
              <p className="text-[10px] text-indigo-600 font-medium">{activeOverviewTeachers.length ? Math.round((totalEdu.posList.length / activeOverviewTeachers.length) * 100) : 0}% dos docentes</p>
            </div>

          </div>
        </div>

      </div>

      {/* ========================================== */}
      {/* SECTION 6: EDUCAÇÃO EM TEMPO INTEGRAL (JORNADA ≥ 35H SEMANAIS) */}
      {/* ========================================== */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 text-slate-800 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-emerald-50 text-emerald-600 rounded-xl border border-emerald-200 shrink-0">
              <Sun className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900 tracking-tight">
                6. Educação em Tempo Integral (Jornada Ampliada ≥ 35h Semanais)
              </h3>
              <p className="text-xs text-slate-500">
                Divisão Oficial: <strong>Total Integral ({integralCompAnalysis.totalIntegralCount}) = {integralCompAnalysis.directIntegralCountX} (Turma Direta 35h+) + {integralCompAnalysis.composedIntegralCountY} (Regular + Complementar)</strong>.
              </p>
            </div>
          </div>

          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('integral')}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-extrabold flex items-center space-x-2 cursor-pointer transition-all shadow-xs shrink-0"
            >
              <Sun className="w-4 h-4" />
              <span>Abrir Aba Completa de Tempo Integral</span>
              <ArrowUpRight className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {/* Card 1: Total Integral */}
          <div
            onClick={() => openStudentsDrilldown(
              `Total de Alunos em Tempo Integral ≥ 35h (${integralCompAnalysis.totalIntegralCount})`,
              `${integralCompAnalysis.directIntegralCountX} em Turma Direta 35h+ e ${integralCompAnalysis.composedIntegralCountY} somando Regular + Complementar`,
              integralCompAnalysis.totalIntegralStudents
            )}
            className="p-4 bg-emerald-50/90 hover:bg-emerald-100/80 border border-emerald-300 rounded-2xl cursor-pointer transition-all space-y-1"
          >
            <span className="text-[11px] font-extrabold text-emerald-900 uppercase">Total em Tempo Integral</span>
            <p className="text-3xl font-black text-emerald-800">{integralCompAnalysis.totalIntegralCount}</p>
            <p className="text-[11px] text-emerald-700 font-semibold">
              {integralCompAnalysis.totalIntegralPct}% de todos os alunos da rede
            </p>
          </div>

          {/* Card 2: Turma Regular Direta 35h+ */}
          <div
            onClick={() => openStudentsDrilldown(
              `Turma Direta 35h+ (${integralCompAnalysis.directIntegralCountX})`,
              `Alunos matriculados em turmas regulares cujo turno/carga horária já é de 35h semanais ou mais`,
              integralCompAnalysis.directIntegralStudentsX
            )}
            className="p-4 bg-sky-50/90 hover:bg-sky-100/80 border border-sky-200 rounded-2xl cursor-pointer transition-all space-y-1"
          >
            <span className="text-[11px] font-extrabold text-sky-900 uppercase">Turma Direta 35h+</span>
            <p className="text-3xl font-black text-sky-800">{integralCompAnalysis.directIntegralCountX}</p>
            <p className="text-[11px] text-sky-700 font-semibold">
              Em {integralCompAnalysis.integralDirectClasses.length} turmas de turno integral
            </p>
          </div>

          {/* Card 3: Soma Regular + Complementar >= 35h */}
          <div
            onClick={() => openStudentsDrilldown(
              `Regular + Complementar (${integralCompAnalysis.composedIntegralCountY})`,
              `Alunos de turma parcial que somam 35h+ semanais graças às turmas de Atividade Complementar no contraturno`,
              integralCompAnalysis.composedIntegralStudentsY
            )}
            className="p-4 bg-indigo-50/90 hover:bg-indigo-100/80 border border-indigo-200 rounded-2xl cursor-pointer transition-all space-y-1"
          >
            <span className="text-[11px] font-extrabold text-indigo-900 uppercase">Regular + Complementar</span>
            <p className="text-3xl font-black text-indigo-800">{integralCompAnalysis.composedIntegralCountY}</p>
            <p className="text-[11px] text-indigo-700 font-semibold">
              Atingem 35h+ somando contraturno
            </p>
          </div>

          {/* Card 4: Docentes & Inclusão no Integral */}
          <div
            onClick={() => openTeachersDrilldown(
              `Docentes Atuantes no Tempo Integral (${integralCompAnalysis.integralTeachers.length})`,
              `Professores e profissionais alocados em turmas de Tempo Integral`,
              integralCompAnalysis.integralTeachers,
              'cpf_unico'
            )}
            className="p-4 bg-amber-50/90 hover:bg-amber-100/80 border border-amber-200 rounded-2xl cursor-pointer transition-all space-y-1"
          >
            <span className="text-[11px] font-extrabold text-amber-900 uppercase">Profissionais & Inclusão</span>
            <p className="text-3xl font-black text-amber-800">{integralCompAnalysis.integralTeachers.length}</p>
            <p className="text-[11px] text-amber-800 font-semibold">
              Docentes • {integralCompAnalysis.integralInclusionStudents.length} alunos PCD/Inclusão
            </p>
          </div>
        </div>
      </div>

      {/* ========================================== */}
      {/* SECTION 7: ATIVIDADE COMPLEMENTAR (CONTRATURNO, OFICINAS & IMPACTO NO INTEGRAL) */}
      {/* ========================================== */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 text-slate-800 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-violet-50 text-violet-600 rounded-xl border border-violet-200 shrink-0">
              <Puzzle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900 tracking-tight">
                7. Atividade Complementar (Contraturno, Oficinas & Jornada Ampliada)
              </h3>
              <p className="text-xs text-slate-500">
                Cruzamento de Alunos Únicos ({integralCompAnalysis.complementarUniqueCount}), Matrículas em Oficinas ({integralCompAnalysis.complementarTotalEnrollments}), Turmas ({integralCompAnalysis.complementarClassesRaw.length}) e Alunos que atingem Tempo Integral ≥ 35h ({integralCompAnalysis.complementarReachingIntegral.length}).
              </p>
            </div>
          </div>

          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('complementar')}
              className="px-4 py-2 bg-violet-600 hover:bg-violet-500 text-white rounded-xl text-xs font-extrabold flex items-center space-x-2 cursor-pointer transition-all shadow-xs shrink-0"
            >
              <Puzzle className="w-4 h-4" />
              <span>Abrir Aba de Atividade Complementar</span>
              <ArrowUpRight className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {/* Card 1: Alunos Únicos em Atividade Complementar */}
          <div
            onClick={() => openStudentsDrilldown(
              `Alunos Únicos em Atividade Complementar (${integralCompAnalysis.complementarUniqueCount})`,
              `Total de ${integralCompAnalysis.complementarTotalEnrollments} matrículas em turmas/oficinas de Atividade Complementar`,
              integralCompAnalysis.complementarUniqueStudents
            )}
            className="p-4 bg-violet-50/90 hover:bg-violet-100/80 border border-violet-300 rounded-2xl cursor-pointer transition-all space-y-1"
          >
            <span className="text-[11px] font-extrabold text-violet-900 uppercase">Alunos Únicos no Contraturno</span>
            <p className="text-3xl font-black text-violet-800">{integralCompAnalysis.complementarUniqueCount}</p>
            <p className="text-[11px] text-violet-700 font-semibold">
              {integralCompAnalysis.complementarTotalEnrollments} matrículas em oficinas ({integralCompAnalysis.complementarMultiWorkshopStudents.length} em 2+ oficinas)
            </p>
          </div>

          {/* Card 2: Atingem 35h+ (Viram Integral) */}
          <div
            onClick={() => openStudentsDrilldown(
              `Alunos de Ativ. Complementar que Atingem ≥ 35h (${integralCompAnalysis.complementarReachingIntegral.length})`,
              `Somam 35h ou mais (Regular + Complementar) e contabilizam como Tempo Integral`,
              integralCompAnalysis.complementarReachingIntegral
            )}
            className="p-4 bg-emerald-50/90 hover:bg-emerald-100/80 border border-emerald-200 rounded-2xl cursor-pointer transition-all space-y-1"
          >
            <span className="text-[11px] font-extrabold text-emerald-900 uppercase">Atingem ≥ 35h (Integral)</span>
            <p className="text-3xl font-black text-emerald-800">{integralCompAnalysis.complementarReachingIntegral.length}</p>
            <p className="text-[11px] text-emerald-700 font-semibold">
              Contabilizados no Tempo Integral da rede
            </p>
          </div>

          {/* Card 3: Permanecem < 35h Semanais */}
          <div
            onClick={() => openStudentsDrilldown(
              `Alunos de Ativ. Complementar com Menos de 35h (${integralCompAnalysis.complementarRemainingPartial.length})`,
              `Fazem oficina complementar mas a soma da carga horária semanal ainda fica abaixo de 35h`,
              integralCompAnalysis.complementarRemainingPartial
            )}
            className="p-4 bg-amber-50/90 hover:bg-amber-100/80 border border-amber-200 rounded-2xl cursor-pointer transition-all space-y-1"
          >
            <span className="text-[11px] font-extrabold text-amber-900 uppercase">Jornada &lt; 35h Semanais</span>
            <p className="text-3xl font-black text-amber-800">{integralCompAnalysis.complementarRemainingPartial.length}</p>
            <p className="text-[11px] text-amber-700 font-semibold">
              Fazem complementar mas somam &lt; 35h
            </p>
          </div>

          {/* Card 4: Turmas e Oficineiros */}
          <div
            onClick={() => openClassesDrilldown(
              `Turmas de Atividade Complementar (${integralCompAnalysis.complementarClassesRaw.length})`,
              `${integralCompAnalysis.complementarTeachers.length} profissionais/monitores vinculados`,
              integralCompAnalysis.complementarClassesRaw
            )}
            className="p-4 bg-indigo-50/90 hover:bg-indigo-100/80 border border-indigo-200 rounded-2xl cursor-pointer transition-all space-y-1"
          >
            <span className="text-[11px] font-extrabold text-indigo-900 uppercase">Turmas & Profissionais</span>
            <p className="text-3xl font-black text-indigo-800">{integralCompAnalysis.complementarClassesRaw.length}</p>
            <p className="text-[11px] text-indigo-700 font-semibold">
              Turmas • {integralCompAnalysis.complementarTeachers.length} docentes/monitores
            </p>
          </div>
        </div>
      </div>

      {/* DRILLDOWN MODAL */}
      <InteractiveDrilldownModal
        isOpen={drilldownModal.isOpen}
        onClose={() => setDrilldownModal(prev => ({ ...prev, isOpen: false }))}
        title={drilldownModal.title}
        subtitle={drilldownModal.subtitle}
        type={drilldownModal.type}
        students={drilldownModal.students}
        teachers={drilldownModal.teachers}
        initialTeacherMode={drilldownModal.initialTeacherMode}
        classes={drilldownModal.classes}
        classStatuses={drilldownModal.classStatuses}
        schoolName={schoolName}
        year={dataset.year}
        headerConfig={headerConfig}
        onSelectStudent={onSelectStudentDetail}
      />

    </div>
  );
};
