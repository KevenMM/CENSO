import { StudentRecord, TeacherRecord, ClassRecord, SchoolInfo } from '../types';
import { COMMON_MALE_NAMES, COMMON_FEMALE_NAMES } from './auditEngine';
import { fixMojibakeDeep, determineShift } from './csvParser';
import { cleanTurmaNameForMatch, matchTeachersToClass, isAuxiliaryOrSupportRole } from './teacherSubjectUtils';
import { isClassAEE, isClassComplementar } from './integralComplementarUtils';
import { hasDeficienciaOuAutismo, hasAEE } from './pcdUtils';

// Types for Error Analysis Report (Análise de Erros)
export type RecordTypeFilter = 'profissionais' | 'alunos' | 'turmas' | 'todos';

export interface ErrorInconsistencyDetail {
  linha: number;
  identificador: string; // INEP, CPF, ID, Código da Turma
  entidadeNome: string;  // Nome do Profissional, Aluno ou Turma
  campo: string;         // Campo auditado (ex: Escolaridade/Função, Nome vs Sexo, Quantidade de Alunos)
  valorAtual: string;    // Valor atual identificado com erro
  valorEsperado: string; // Valor esperado / Recomendação do Censo
  turmaNome?: string;
  categoriaCodigo: string; // ex: DOCENTE_FORMACAO_GERAL_ALERTA, TURMA_SUPERLOTADA, NOME_SEXO_INCOMPATIVEL
}

export interface ErrorGroupType {
  codigo: string;
  titulo: string;
  nivel: 'ALERTA' | 'ERRO';
  ocorrenciasCount: number;
  detalhes: ErrorInconsistencyDetail[];
}

export interface ClassOverviewItem {
  codigo: string;
  nome: string;
  tipo: string;
  etapa: string;
  carga: string;
  alunosCount: number;
  jornada: string;
}

export interface SchoolErrorAnalysis {
  schoolId: string;
  schoolName: string;
  codigoInep: string;
  censoYear: string;
  localizacao: string; // Rural ou Urbana
  analisadoEm: string;

  registrosAnalisados: number;
  errosEncontrados: number;
  taxaErroPorcentagem: number;
  registrosSemProblemas: number;

  turmasEscola: ClassOverviewItem[];

  distribuicaoErros: {
    tipoTitulo: string;
    count: number;
    percentage: number;
    codigo: string;
  }[];

  gruposInconsistencias: ErrorGroupType[];
}

export interface ErrorAnalysisReportResult {
  tipoRegistro: RecordTypeFilter;
  iniciadoEm: string;
  concluidoEm: string;
  escolasAnalisadasCount: number;
  escolas: SchoolErrorAnalysis[];
}

// Types for Cross Audit Report (Auditoria Cruzada)
export interface AuditFindingItem {
  prioridade: 'ALTA' | 'MÉDIA' | 'BAIXA';
  arquivo: 'Turmas' | 'Alunos' | 'Profissionais';
  inconsistencia: string;
  turma: string;
  alunoOuProfissional: string;
  evidenciaEAcao: string;
}

export interface CrossAuditReportResult {
  escolaNome: string;
  censoYear: string;
  geradoEm: string;

  totalTurmas: number;
  alunosDistintosCount: number;
  profissionaisDistintosCount: number;
  achadosCount: number;

  resumoExecutivo: {
    totalTurmas: number;
    totalMatriculas: number;
    totalVinculosProfissionais: number;
    pontosConferenciaCount: number;
    conferenciasPassaramCount: number;
    textoCompleto: string;
  };

  tempoIntegral: {
    totalIntegralCount: number;
    totalAlunosCount: number;
    porZonaRural: number;
    porZonaUrbana: number;
    localizacaoEscola: string;
  };

  achados: AuditFindingItem[];
  conferenciasSemProblemaList: string[];
}

/**
 * Normalizes strings removing accents and uppercase
 */
function normalizeStr(str: string = ''): string {
  return str.trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function normLower(str: string = ''): string {
  return str.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * Checks if a first name is typically male or female
 */
function detectIncompatibleGender(fullName: string, declaredGender: string): { isIncompatible: boolean; reason?: string } {
  if (!fullName || !declaredGender) return { isIncompatible: false };

  const firstWord = normalizeStr(fullName.trim().split(' ')[0]);
  if (firstWord.length < 3) return { isIncompatible: false };

  const normGender = declaredGender.trim().toLowerCase();
  const isMaleDeclared = normGender === 'masculino' || normGender === 'm';
  const isFemaleDeclared = normGender === 'feminino' || normGender === 'f';

  if (COMMON_MALE_NAMES.has(firstWord) && isFemaleDeclared) {
    return {
      isIncompatible: true,
      reason: 'Nome tipicamente masculino com sexo feminino'
    };
  }

  if (COMMON_FEMALE_NAMES.has(firstWord) && isMaleDeclared) {
    return {
      isIncompatible: true,
      reason: 'Nome tipicamente feminino com sexo masculino'
    };
  }

  return { isIncompatible: false };
}

/**
 * Determines classroom recommended student capacity cleanly without digit-substring false positives.
 */
function getRecommendedClassCapacity(cl: ClassRecord): { limite: number; identificadorEtapa: string } {
  const etapa = normLower(cl.etapaEnsino || cl.etapaAgregada || '');
  const nome = normLower(cl.nomeTurma || '');
  const combined = `${etapa} ${nome}`
    .replace(/\bde\s+9\s+anos\b/g, '')
    .replace(/\b9[\s\-]?anos\b/g, '');

  if (combined.includes('creche') || combined.includes('bercario') || combined.includes('maternal')) {
    if (combined.includes('bercario') || /\bmaternal\s*(1|i)\b/.test(combined)) {
      return { limite: 8, identificadorEtapa: 'Creche (0 a 1 ano)' };
    }
    return { limite: 15, identificadorEtapa: 'Creche (2 a 3 anos)' };
  }

  if (/\bpre\b/.test(combined) || /pre-?escola/.test(combined) || combined.includes('pre escolar') || combined.includes('educacao infantil') || /\binfantil\b/.test(combined)) {
    return { limite: 20, identificadorEtapa: 'Pré-escola' };
  }

  if (combined.includes('medio') || /\b(1|2|3|4)\s*(?:ª|a|º|°)?\s*(?:serie|em)\b/.test(combined)) {
    return { limite: 35, identificadorEtapa: 'Ensino Médio' };
  }

  if (combined.includes('finais') || /(?:^|\D)(6|7|8|9)\s*[º°o]?\s*(?:ano|serie)\b/.test(combined)) {
    return { limite: 30, identificadorEtapa: 'Anos Finais' };
  }

  if (combined.includes('iniciais') || /(?:^|\D)(1|2|3|4|5)\s*[º°o]?\s*(?:ano|serie)\b/.test(combined)) {
    return { limite: 25, identificadorEtapa: 'Anos Iniciais' };
  }

  return { limite: 30, identificadorEtapa: 'Turma geral' };
}

/**
 * Helper to calculate student count per class reliably (scoped by class code or school + class name)
 */
export function getCalculatedStudentCount(cls: ClassRecord, students: StudentRecord[]): number {
  const normName = cleanTurmaNameForMatch(cls.nomeTurma);
  const cleanCode = (cls.codigoTurma || '').trim();
  const clsSchool = normLower(cls.schoolName || '');

  const count = students.filter(st => {
    const stName = cleanTurmaNameForMatch(st.nomeTurma);
    const stCode = (st.codigoTurma || '').trim();
    const stSchool = normLower(st.schoolName || '');
    const sameSchool = !clsSchool || !stSchool || clsSchool === stSchool;

    if (cleanCode && stCode && stCode === cleanCode && sameSchool) return true;
    if (normName && stName === normName && sameSchool) return true;

    return (
      st.allTurmas?.some(alt => {
        const altName = cleanTurmaNameForMatch(alt.nomeTurma);
        const altCode = (alt.codigoTurma || '').trim();
        return (cleanCode && altCode && altCode === cleanCode && sameSchool) || (normName && altName === normName && sameSchool);
      }) || false
    );
  }).length;

  return count > 0 ? count : cls.qtdAlunosInformada || 0;
}

/**
 * Runs Error Analysis Report for a specific school or consolidated schools
 */
export function generateErrorAnalysisReport(
  schools: SchoolInfo[],
  selectedYear: string,
  recordType: RecordTypeFilter = 'todos'
): ErrorAnalysisReportResult {
  const now = new Date();
  const timestampStr = now.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

  const schoolAnalyses: SchoolErrorAnalysis[] = [];

  schools.forEach((school) => {
    const dataset = school.datasets[selectedYear];
    if (!dataset) return;

    const students = dataset.students || [];
    const teachers = dataset.teachers || [];
    const classes = dataset.classes || [];

    const loc = school.localizacao || (students.some(s => normLower(s.zonaResidencia || '').includes('rural')) ? 'Rural' : 'Urbana');

    // Build Turmas overview list
    const turmasOverview: ClassOverviewItem[] = classes.map(c => {
      const count = getCalculatedStudentCount(c, students);
      const isAee = isClassAEE(c);
      const isIntegral = !isAee && !isClassComplementar(c) && (c.isIntegral || (c.diasHorarios || '').includes('40h') || (c.diasHorarios || '').includes('37h30') || (c.turno === 'Integral'));

      return {
        codigo: c.codigoTurma || c.id,
        nome: c.nomeTurma,
        tipo: c.tipoTurma || 'Curricular (etapa de ensino)',
        etapa: c.etapaEnsino || c.etapaAgregada || 'Educação Básica',
        carga: c.diasHorarios || c.cargaHorariaSemanal || '20h',
        alunosCount: count,
        jornada: isAee ? 'AEE' : isIntegral ? 'Integral' : 'Parcial'
      };
    });

    const groupsMap: Map<string, ErrorGroupType> = new Map();

    const addInconsistency = (
      codigo: string,
      titulo: string,
      nivel: 'ALERTA' | 'ERRO',
      identificador: string,
      entidadeNome: string,
      campo: string,
      valorAtual: string,
      valorEsperado: string,
      turmaNome?: string
    ) => {
      if (!groupsMap.has(codigo)) {
        groupsMap.set(codigo, {
          codigo,
          titulo,
          nivel,
          ocorrenciasCount: 0,
          detalhes: []
        });
      }
      const grp = groupsMap.get(codigo)!;
      grp.ocorrenciasCount++;
      grp.detalhes.push({
        linha: grp.detalhes.length + 1,
        identificador,
        entidadeNome,
        campo,
        valorAtual,
        valorEsperado,
        turmaNome,
        categoriaCodigo: codigo
      });
    };

    let totalRecordsAnalyzed = 0;
    const isRacaUndeclared = (r?: string) => {
      const lower = normLower(r || '');
      return (
        !lower ||
        lower === '-' ||
        lower === '--' ||
        lower === 'nd' ||
        lower === '0' ||
        lower.includes('nao declar') ||
        lower.includes('sem inform') ||
        lower.includes('nao inform')
      );
    };

    // --- 1. PROFISSIONAIS ANALYSIS ---
    if (recordType === 'profissionais' || recordType === 'todos') {
      totalRecordsAnalyzed += teachers.length;

      teachers.forEach((t) => {
        const esc = normLower(t.escolaridadeMax || '');
        const tipoEM = normLower(t.tipoEnsinoMedio || '');
        const isAux = isAuxiliaryOrSupportRole(t.funcao);

        // DOCENTE_FORMACAO_GERAL_ALERTA: Docente regente com Ensino Médio Formação Geral (exclui Normal/Magistério e exclui Auxiliares/Monitores)
        const hasMagisterio = esc.includes('normal') || esc.includes('magisterio') || tipoEM.includes('normal') || tipoEM.includes('magisterio');
        const isFormacaoGeralEM =
          !isAux &&
          !hasMagisterio &&
          (esc.includes('ensino medio') || esc.includes('formacao geral') || esc.includes('fundamental'));

        if (isFormacaoGeralEM) {
          addInconsistency(
            'DOCENTE_FORMACAO_GERAL_ALERTA',
            'Docente com escolaridade sem habilitação pedagógica/superior (alerta)',
            'ALERTA',
            t.cpf || t.identificacaoUnica || t.id,
            t.nome,
            'Escolaridade/Função',
            `Escolaridade: ${t.escolaridadeMax || 'Ensino Médio (Formação Geral)'} | Função: ${t.funcao || 'Docente'}`,
            'Formação Normal/Magistério ou Ensino Superior (Licenciatura)',
            t.nomeTurma
          );
        }

        // RACA_NAO_DECLARADA
        if (isRacaUndeclared(t.corRaca)) {
          addInconsistency(
            'RACA_NAO_DECLARADA',
            'Cor/raça não declarada',
            'ALERTA',
            t.cpf || t.identificacaoUnica || t.id,
            t.nome,
            'Cor/Raça',
            t.corRaca || 'Não declarada',
            'Informar autodeclaração de Cor/Raça',
            t.nomeTurma
          );
        }
      });
    }

    // --- 2. ALUNOS ANALYSIS ---
    if (recordType === 'alunos' || recordType === 'todos') {
      totalRecordsAnalyzed += students.length;

      students.forEach((st) => {
        // RACA_NAO_DECLARADA
        if (isRacaUndeclared(st.corRaca)) {
          addInconsistency(
            'RACA_NAO_DECLARADA',
            'Cor/raça não declarada',
            'ALERTA',
            st.identificacaoUnica || st.cpf || st.id,
            st.nome,
            'Cor/Raça',
            st.corRaca || 'Não declarada',
            'Informar autodeclaração de Cor/Raça',
            st.nomeTurma
          );
        }
        // NOME_SEXO_INCOMPATIVEL
        const genderCheck = detectIncompatibleGender(st.nome, st.sexo);
        if (genderCheck.isIncompatible) {
          const currentDecl = (st.sexo || '').toLowerCase();
          addInconsistency(
            'NOME_SEXO_INCOMPATIVEL',
            'Nome incompatível com o sexo declarado',
            'ERRO',
            st.identificacaoUnica || st.cpf || st.id,
            st.nome,
            'Nome vs Sexo',
            `${currentDecl} (motivo: ${genderCheck.reason})`,
            'Conferir certidão de nascimento e ajustar campo Sexo',
            st.nomeTurma
          );
        }

        // EE_SEM_AEE: Aluno PCD/TEA/AH sem atendimento AEE
        if (hasDeficienciaOuAutismo(st) && !hasAEE(st)) {
          addInconsistency(
            'ALUNO_EE_SEM_AEE',
            'Aluno da Educação Especial sem AEE',
            'ALERTA',
            st.identificacaoUnica || st.cpf || st.id,
            st.nome,
            'Atendimento AEE',
            'Aluno com deficiência/TEA/AH declarada sem turma de AEE nesta escola',
            'Conferir se o aluno demanda AEE e onde é atendido',
            st.nomeTurma
          );
        }
      });
    }

    // --- 3. TURMAS ANALYSIS ---
    if (recordType === 'turmas' || recordType === 'todos') {
      totalRecordsAnalyzed += classes.length;

      classes.forEach((cl) => {
        const studentCount = getCalculatedStudentCount(cl, students);
        const isExemptCapacity = isClassAEE(cl) || isClassComplementar(cl);

        if (!isExemptCapacity) {
          const { limite, identificadorEtapa } = getRecommendedClassCapacity(cl);
          if (studentCount > limite) {
            addInconsistency(
              'TURMA_SUPERLOTADA',
              'Turma superlotada',
              'ERRO',
              cl.codigoTurma || cl.id,
              cl.nomeTurma,
              'Quantidade de Alunos (as)',
              `${studentCount}`,
              `Até ${limite} alunos (recomendado para ${identificadorEtapa})`,
              cl.nomeTurma
            );
          }
        }

        // TURMA_QTD_ALUNOS_ZERADA
        if (studentCount === 0) {
          addInconsistency(
            'TURMA_QTD_ALUNOS_ZERADA',
            'Turma com quantidade de alunos zerada',
            'ERRO',
            cl.codigoTurma || cl.id,
            cl.nomeTurma,
            'Quantidade de Alunos (as)',
            '(vazio / 0 alunos)',
            'Ao menos 1 aluno vinculado à turma',
            cl.nomeTurma
          );
        }

        // TURMA_SEM_PROFISSIONAL (using unified teacher matcher that checks regent teachers vs auxiliaries)
        const matchedT = matchTeachersToClass(cl, teachers);
        const hasCurricularT = matchedT.regentTeachers.length > 0;

        if (!hasCurricularT && studentCount > 0) {
          addInconsistency(
            'TURMA_SEM_PROFESSOR',
            'Turma com alunos e sem docente regente',
            'ALERTA',
            cl.codigoTurma || cl.id,
            cl.nomeTurma,
            'Docente Responsável',
            matchedT.auxiliaryProfessionals.length > 0
              ? `${studentCount} aluno(s), possui apenas ${matchedT.auxiliaryProfessionals.length} Auxiliar/Apoio e nenhum Docente regente`
              : `${studentCount} aluno(s) e nenhum docente vinculado`,
            'Vincular o(s) docente(s) regente(s) responsável(is) pela turma',
            cl.nomeTurma
          );
        }
      });
    }

    const gruposInconsistencias = Array.from(groupsMap.values());
    const totalErros = gruposInconsistencias.reduce((acc, g) => acc + g.ocorrenciasCount, 0);

    const taxaErroPorcentagem = totalRecordsAnalyzed > 0
      ? parseFloat(((totalErros / totalRecordsAnalyzed) * 100).toFixed(2))
      : 0;

    const registrosSemProblemas = Math.max(0, totalRecordsAnalyzed - totalErros);

    // Build distribution breakdown
    const distribuicaoErros = gruposInconsistencias.map(g => ({
      tipoTitulo: g.titulo,
      codigo: g.codigo,
      count: g.ocorrenciasCount,
      percentage: totalErros > 0 ? parseFloat(((g.ocorrenciasCount / totalErros) * 100).toFixed(1)) : 0
    }));

    schoolAnalyses.push({
      schoolId: school.id,
      schoolName: school.nome,
      codigoInep: school.codigoInep || '',
      censoYear: selectedYear,
      localizacao: loc,
      analisadoEm: timestampStr,
      registrosAnalisados: totalRecordsAnalyzed,
      errosEncontrados: totalErros,
      taxaErroPorcentagem,
      registrosSemProblemas,
      turmasEscola: turmasOverview,
      distribuicaoErros,
      gruposInconsistencias
    });
  });

  return fixMojibakeDeep({
    tipoRegistro: recordType,
    iniciadoEm: timestampStr,
    concluidoEm: timestampStr,
    escolasAnalisadasCount: schoolAnalyses.length,
    escolas: schoolAnalyses
  });
}

/**
 * Runs Cross Audit Report (Relatório de Auditoria Cruzada)
 */
export function generateCrossAuditReport(
  school: SchoolInfo | undefined,
  selectedYear: string
): CrossAuditReportResult {
  const now = new Date();
  const timestampStr = now.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

  const dataset = school?.datasets[selectedYear];
  if (!school || !dataset) {
    return {
      escolaNome: school?.nome || 'Escola não selecionada',
      censoYear: selectedYear,
      geradoEm: timestampStr,
      totalTurmas: 0,
      alunosDistintosCount: 0,
      profissionaisDistintosCount: 0,
      achadosCount: 0,
      resumoExecutivo: {
        totalTurmas: 0,
        totalMatriculas: 0,
        totalVinculosProfissionais: 0,
        pontosConferenciaCount: 0,
        conferenciasPassaramCount: 0,
        textoCompleto: 'Sem dados para o censo selecionado.'
      },
      tempoIntegral: {
        totalIntegralCount: 0,
        totalAlunosCount: 0,
        porZonaRural: 0,
        porZonaUrbana: 0,
        localizacaoEscola: school?.localizacao || 'Urbana'
      },
      achados: [],
      conferenciasSemProblemaList: []
    };
  }

  const students = dataset.students || [];
  const teachers = dataset.teachers || [];
  const classes = dataset.classes || [];

  const uniqueStudentsCount = students.length;
  const uniqueTeachersCount = new Set(
    teachers.map(t => (t.cpf || t.identificacaoUnica || normalizeStr(t.nome)).trim().toUpperCase())
  ).size;
  const totalClassesCount = classes.length;

  const totalMatriculas = dataset.studentEnrollmentsCount || uniqueStudentsCount;
  const totalVinculosProfissionais = dataset.teachersSchoolEnrollmentsCount || teachers.length;

  // Map classes by code and (school + clean name) for shift collision lookup
  const classLookupByCode = new Map<string, ClassRecord>();
  const classLookupBySchoolCode = new Map<string, ClassRecord>();
  const classLookupBySchoolName = new Map<string, ClassRecord>();
  const classLookupByNameOnly = new Map<string, ClassRecord>();
  classes.forEach(c => {
    const code = (c.codigoTurma || '').trim();
    const sNorm = normLower(c.schoolName || '');
    const tNorm = cleanTurmaNameForMatch(c.nomeTurma);
    if (code) {
      if (sNorm) classLookupBySchoolCode.set(`${sNorm}::${code}`, c);
      if (!classLookupByCode.has(code)) classLookupByCode.set(code, c);
    }
    if (tNorm) {
      classLookupBySchoolName.set(`${sNorm}::${tNorm}`, c);
      if (!classLookupByNameOnly.has(tNorm)) classLookupByNameOnly.set(tNorm, c);
    }
  });

  const findClassForLink = (studentSchool?: string, cod?: string, nome?: string): ClassRecord | undefined => {
    const cCode = (cod || '').trim();
    const sNorm = normLower(studentSchool || '');
    if (cCode) {
      if (sNorm && classLookupBySchoolCode.has(`${sNorm}::${cCode}`)) {
        return classLookupBySchoolCode.get(`${sNorm}::${cCode}`);
      }
      if ((cCode.length > 4 || !sNorm) && classLookupByCode.has(cCode)) {
        return classLookupByCode.get(cCode);
      }
    }
    const tNorm = cleanTurmaNameForMatch(nome);
    if (!tNorm) return undefined;
    if (sNorm && classLookupBySchoolName.has(`${sNorm}::${tNorm}`)) {
      return classLookupBySchoolName.get(`${sNorm}::${tNorm}`);
    }
    return !sNorm ? classLookupByNameOnly.get(tNorm) : undefined;
  };

  const getLinkShift = (stSchool: string | undefined, lnk: { codigoTurma?: string; nomeTurma: string; diasHorarios?: string }): string => {
    const cls = findClassForLink(stSchool, lnk.codigoTurma, lnk.nomeTurma);
    if (cls?.turno && cls.turno !== 'Outro') return cls.turno;
    return determineShift(cls?.diasHorarios || lnk.diasHorarios, cls?.nomeTurma || lnk.nomeTurma, cls?.cargaHorariaTotal || cls?.cargaHorariaSemanal);
  };

  const achados: AuditFindingItem[] = [];

  // 1. Real shift overlap check: AEE × regular class in the SAME shift (contraturno collision)
  students.forEach(st => {
    if (!st.allTurmas || st.allTurmas.length <= 1) return;
    const aeeLinks = st.allTurmas.filter(t => isClassAEE({ nomeTurma: t.nomeTurma, etapaEnsino: t.etapaEnsino }, t.tipoAEE));
    const regularLinks = st.allTurmas.filter(
      t =>
        !isClassAEE({ nomeTurma: t.nomeTurma, etapaEnsino: t.etapaEnsino }, t.tipoAEE) &&
        !isClassComplementar({ nomeTurma: t.nomeTurma, etapaEnsino: t.etapaEnsino })
    );

    if (aeeLinks.length === 0 || regularLinks.length === 0) return;

    let collisionFound: { regName: string; aeeName: string; shift: string } | null = null;
    for (const reg of regularLinks) {
      if (collisionFound) break;
      const regShift = getLinkShift(st.schoolName, reg);
      if (regShift === 'Outro' || regShift === 'Integral') continue;
      for (const aee of aeeLinks) {
        const aeeShift = getLinkShift(st.schoolName, aee);
        if (aeeShift !== 'Outro' && aeeShift !== 'Integral' && regShift === aeeShift) {
          collisionFound = { regName: reg.nomeTurma, aeeName: aee.nomeTurma, shift: regShift };
          break;
        }
      }
    }

    if (collisionFound) {
      achados.push({
        prioridade: 'ALTA',
        arquivo: 'Alunos',
        inconsistencia: 'Sobreposição de horário AEE × turma regular',
        turma: collisionFound.regName,
        alunoOuProfissional: `${st.nome} (${st.identificacaoUnica || st.id})`,
        evidenciaEAcao: `Turma regular '${collisionFound.regName}' e AEE '${collisionFound.aeeName}' no mesmo turno (${collisionFound.shift}) → Ajustar o AEE para o contraturno.`
      });
    }
  });

  // 2. Turma com alunos e sem docente regente
  let missingRegentCount = 0;
  classes.forEach(c => {
    const count = getCalculatedStudentCount(c, students);
    const matchedT = matchTeachersToClass(c, teachers);
    const hasCurricular = matchedT.regentTeachers.length > 0;

    if (!hasCurricular && count > 0) {
      missingRegentCount++;
      achados.push({
        prioridade: 'ALTA',
        arquivo: 'Turmas',
        inconsistencia: 'Turma com alunos e sem docente regente',
        turma: c.nomeTurma,
        alunoOuProfissional: '—',
        evidenciaEAcao:
          matchedT.auxiliaryProfessionals.length > 0
            ? `${count} aluno(s), apenas ${matchedT.auxiliaryProfessionals.length} Auxiliar/Apoio e nenhum Docente regente → Vincular docente regente à turma.`
            : `${count} aluno(s) e nenhum docente vinculado → Vincular o(s) profissional(is) responsável(is) pela turma.`
      });
    }
  });

  // 3. Aluno da Educação Especial sem AEE (unified pcdUtils)
  let eeWithoutAeeCount = 0;
  students.forEach(st => {
    if (hasDeficienciaOuAutismo(st) && !hasAEE(st)) {
      eeWithoutAeeCount++;
      achados.push({
        prioridade: 'MÉDIA',
        arquivo: 'Alunos',
        inconsistencia: 'Aluno da Educação Especial sem AEE',
        turma: st.nomeTurma,
        alunoOuProfissional: `${st.nome} (${st.identificacaoUnica || st.id})`,
        evidenciaEAcao: 'Aluno com deficiência/TEA/AH declarada sem turma de AEE nesta escola → Conferir se o aluno demanda AEE e onde é atendido.'
      });
    }
  });

  // 4. Docente sem componente curricular (Exclui Ed. Infantil, AEE, Ativ. Complementar e Auxiliares)
  teachers.forEach(t => {
    const f = normLower(t.funcao || '');
    const isAux = isAuxiliaryOrSupportRole(t.funcao) || f.includes('bibliotec') || f.includes('merendeir') || f.includes('secret') || f.includes('diretor') || f.includes('coordenador') || f.includes('pedagog');
    const isDocente = f.includes('docente') || f.includes('professor') || !isAux;
    const hasComponentes = t.componentesCurriculares && t.componentesCurriculares.length > 0;

    const metaText = normLower(`${t.nomeTurma || ''} ${t.etapaEnsino || ''}`);
    const isExemptStage =
      metaText.includes('aee') ||
      metaText.includes('atendimento educacional especializado') ||
      metaText.includes('sala de recurso') ||
      metaText.includes('complementar') ||
      metaText.includes('oficina') ||
      metaText.includes('nao se aplica') ||
      metaText.includes('educacao infantil') ||
      metaText.includes('creche') ||
      metaText.includes('bercario') ||
      metaText.includes('maternal') ||
      metaText.includes('pre-escola') ||
      metaText.includes('pre escola') ||
      /\bpre\b/.test(metaText) ||
      metaText.includes('jardim') ||
      metaText.includes('infantil');

    if (isDocente && !isAux && !hasComponentes && !isExemptStage) {
      achados.push({
        prioridade: 'MÉDIA',
        arquivo: 'Profissionais',
        inconsistencia: 'Docente sem componente curricular',
        turma: t.nomeTurma || 'Sem turma',
        alunoOuProfissional: `${t.nome}`,
        evidenciaEAcao: 'Docente sem componente informado → Informar o(s) componente(s) que o docente leciona.'
      });
    }
  });

  // 5. Turma PCD sem profissional de apoio (Exclui salas de AEE e Atividade Complementar)
  classes.forEach(c => {
    if (isClassAEE(c) || isClassComplementar(c)) return;

    const clName = cleanTurmaNameForMatch(c.nomeTurma);
    const clCode = (c.codigoTurma || '').trim().toLowerCase();
    const clSchool = normLower(c.schoolName || '');

    const classStudents = students.filter(s => {
      const sCode = (s.codigoTurma || '').trim().toLowerCase();
      const sName = cleanTurmaNameForMatch(s.nomeTurma);
      const sSchool = normLower(s.schoolName || '');
      const sameSchool = !clSchool || !sSchool || clSchool === sSchool;

      if (clCode && sCode && clCode === sCode && sameSchool) return true;
      if (clName && sName && clName === sName && sameSchool) return true;
      return (
        s.allTurmas?.some(alt => {
          const aCode = (alt.codigoTurma || '').trim().toLowerCase();
          const aName = cleanTurmaNameForMatch(alt.nomeTurma);
          return (clCode && aCode && clCode === aCode && sameSchool) || (clName && aName && clName === aName && sameSchool);
        }) || false
      );
    });
    const pcdInClass = classStudents.filter(s => hasDeficienciaOuAutismo(s));

    const matchedProfs = matchTeachersToClass(c, teachers);
    const hasApoio = matchedProfs.allProfessionals.some(p => isAuxiliaryOrSupportRole(p.funcao));

    if (pcdInClass.length > 0 && !hasApoio) {
      achados.push({
        prioridade: 'BAIXA',
        arquivo: 'Turmas',
        inconsistencia: 'Turma com PCDs e sem profissional de apoio',
        turma: c.nomeTurma,
        alunoOuProfissional: '—',
        evidenciaEAcao: `${pcdInClass.length} aluno(s) PCD/TEA/AH na turma sem profissional de apoio vinculado → Conferir a necessidade (nem todo PCD exige apoio, mas vale revisar).`
      });
    }
  });

  // 6. Turmas superlotadas (Exclui AEE e Atividade Complementar)
  classes.forEach(c => {
    if (isClassAEE(c) || isClassComplementar(c)) return;
    const count = getCalculatedStudentCount(c, students);
    if (count === 0) return;

    const { limite, identificadorEtapa } = getRecommendedClassCapacity(c);
    if (count > limite) {
      achados.push({
        prioridade: 'BAIXA',
        arquivo: 'Turmas',
        inconsistencia: 'Turma superlotada (acima da média recomendada)',
        turma: c.nomeTurma,
        alunoOuProfissional: '—',
        evidenciaEAcao: `${count} alunos na turma (${identificadorEtapa}) → O limite recomendado costuma ser de ${limite} alunos. Verifique o espaço físico.`
      });
    }
  });

  // Tempo Integral Calculation (strictly 35h+ or direct integral when hours aren't < 35)
  const integralStudents = students.filter(st => {
    if (st.totalHorasVinculo && st.totalHorasVinculo >= 35) return true;
    if (st.totalHorasVinculo !== undefined && st.totalHorasVinculo > 0 && st.totalHorasVinculo < 35) return false;
    return !!st.isIntegral;
  });
  const ruralIntegralCount = integralStudents.filter(st => normLower(st.zonaResidencia || '').includes('rural')).length;
  const urbanIntegralCount = integralStudents.length - ruralIntegralCount;

  // Dynamic Verified Checks (only include checks that genuinely pass)
  const conferenciasSemProblemaList: string[] = [];

  if (missingRegentCount === 0 && classes.length > 0) {
    conferenciasSemProblemaList.push('Todas as turmas com alunos possuem docente regente vinculado');
  }
  if (!achados.some(a => a.inconsistencia.includes('Sobreposição de horário AEE'))) {
    conferenciasSemProblemaList.push('Sem sobreposição de horário entre AEE e turma regular');
  }
  if (eeWithoutAeeCount === 0) {
    conferenciasSemProblemaList.push('Todos os alunos da Educação Especial possuem acompanhamento AEE ou encaminhamento');
  }
  if (!achados.some(a => a.inconsistencia.includes('Turma superlotada'))) {
    conferenciasSemProblemaList.push('Todas as turmas dentro da capacidade recomendada para a etapa');
  }

  // Duplicate CPF check among distinct students
  const studentCpfs = students.map(s => (s.cpf || '').replace(/\D/g, '')).filter(c => c.length === 11);
  if (new Set(studentCpfs).size === studentCpfs.length) {
    conferenciasSemProblemaList.push('Não há CPF duplicado entre alunos distintos');
  }

  // Enrollment code duplicate check
  const matCodes = students.map(s => (s.codigoMatricula || '').trim()).filter(Boolean);
  if (new Set(matCodes).size === matCodes.length) {
    conferenciasSemProblemaList.push('Não há código de matrícula duplicado');
  }

  // Multiple regular curricular classes per student check
  const multiRegularClassStudents = students.filter(st => {
    if (!st.allTurmas || st.allTurmas.length <= 1) return false;
    const regCount = st.allTurmas.filter(
      t =>
        !isClassAEE({ nomeTurma: t.nomeTurma, etapaEnsino: t.etapaEnsino }, t.tipoAEE) &&
        !isClassComplementar({ nomeTurma: t.nomeTurma, etapaEnsino: t.etapaEnsino })
    ).length;
    return regCount > 1;
  });
  if (multiRegularClassStudents.length === 0) {
    conferenciasSemProblemaList.push('Nenhum aluno matriculado em mais de uma turma curricular regular');
  }

  // Transport vehicle consistency
  const transportWithoutVehicle = students.filter(s => s.transporteEscolar && (!s.tipoVeiculoTransporte || normLower(s.tipoVeiculoTransporte) === '--' || normLower(s.tipoVeiculoTransporte) === 'nao informado'));
  if (transportWithoutVehicle.length === 0) {
    conferenciasSemProblemaList.push('Transporte escolar coerente (veículos informados quando aplicável)');
  }

  // 18+ in regular Ensino Fundamental
  const censusYearNum = parseInt(selectedYear, 10) || new Date().getFullYear();
  const has18PlusRegularEF = students.some(st => {
    const et = normLower(`${st.etapaEnsino || ''} ${st.nomeTurma || ''}`);
    const isRegularEF = (et.includes('fundamental') || /\b[1-9]\s*[º°o]?\s*ano\b/.test(et)) && !et.includes('eja') && !et.includes('jovens');
    if (!isRegularEF) return false;
    const yr = st.dataNascimento ? parseInt(st.dataNascimento.split('/').pop() || st.dataNascimento.split('-')[0] || '', 10) : NaN;
    const age = !isNaN(yr) && yr > 1900 ? censusYearNum - yr : (st.idade || 0);
    return age >= 18;
  });
  if (!has18PlusRegularEF) {
    conferenciasSemProblemaList.push('Sem alunos com 18+ anos no Ensino Fundamental regular');
  }

  const conferenciasPassaramCount = conferenciasSemProblemaList.length;

  const resumoTexto = `Auditoria de ${totalClassesCount} turmas, ${totalMatriculas} matrículas de alunos e ${totalVinculosProfissionais} vínculos de profissionais. Foram encontrados ${achados.length} ponto(s) de conferência distribuídos entre alunos, turmas e profissionais, e ${conferenciasPassaramCount} conferência(s) passaram sem problemas.`;

  return fixMojibakeDeep({
    escolaNome: school.nome,
    censoYear: selectedYear,
    geradoEm: timestampStr,
    totalTurmas: totalClassesCount,
    alunosDistintosCount: uniqueStudentsCount,
    profissionaisDistintosCount: uniqueTeachersCount,
    achadosCount: achados.length,
    resumoExecutivo: {
      totalTurmas: totalClassesCount,
      totalMatriculas,
      totalVinculosProfissionais,
      pontosConferenciaCount: achados.length,
      conferenciasPassaramCount,
      textoCompleto: resumoTexto
    },
    tempoIntegral: {
      totalIntegralCount: integralStudents.length,
      totalAlunosCount: uniqueStudentsCount,
      porZonaRural: ruralIntegralCount,
      porZonaUrbana: urbanIntegralCount,
      localizacaoEscola: school.localizacao || 'Urbana'
    },
    achados,
    conferenciasSemProblemaList
  });
}
