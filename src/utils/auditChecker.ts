import { SchoolDataset, StudentRecord, TeacherRecord, ClassRecord, AgeCutoffCriterion } from '../types';
import { analyzeStudentAge, StudentAgeAnalysis } from './ageUtils';
import { hasDeficienciaOuAutismo, hasAEE } from './pcdUtils';
import { cleanTurmaNameForMatch, matchTeachersToClass } from './teacherSubjectUtils';
import { isClassAEE, isClassComplementar } from './integralComplementarUtils';

export type AuditSeverity = 'critico' | 'atencao' | 'info';

export interface AuditAlertItem {
  id: string; // unique item id
  categoryKey: string; // e.g. 'DISTORCAO_IDADE_SERIE'
  categoryTitle: string;
  severity: AuditSeverity;
  type: 'student' | 'teacher' | 'class';
  student?: StudentRecord;
  teacher?: TeacherRecord;
  classItem?: ClassRecord;
  title: string;
  description: string;
  recommendation: string;
  ageAnalysis?: StudentAgeAnalysis;
  auditStatus?: 'pendente' | 'confirmado' | 'editado';
}

export interface AuditCategoryGroup {
  key: string;
  title: string;
  description: string;
  iconName: string;
  items: AuditAlertItem[];
  criticoCount: number;
  atencaoCount: number;
  infoCount: number;
  totalCount: number;
}

function normStr(val?: string): string {
  return (val || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function isBlankOrPlaceholder(val?: string): boolean {
  const n = normStr(val);
  return (
    !n ||
    n === '-' ||
    n === '--' ||
    n === 'nd' ||
    n === 'n/d' ||
    n === 'n/i' ||
    n === '0' ||
    n.includes('nao informad') ||
    n.includes('nao declar') ||
    n.includes('sem inform') ||
    n === 'nenhum' ||
    n === 'nenhuma'
  );
}

function isEdInfantilOrExemptFromSaeb(st: StudentRecord): boolean {
  const txt = normStr(`${st.etapaEnsino || ''} ${st.etapaVinculoMulti || ''} ${st.nomeTurma || ''}`);
  return (
    txt.includes('creche') ||
    txt.includes('bercario') ||
    txt.includes('maternal') ||
    /\bpre\b/.test(txt) ||
    /pre-?escola/.test(txt) ||
    txt.includes('educacao infantil') ||
    txt.includes('nao se aplica')
  );
}

/**
 * Runs complete census audit across students, teachers, and classes.
 */
export function runDatasetAudit(
  dataset: SchoolDataset,
  criterion: AgeCutoffCriterion = 'inep_birth_year'
): {
  groups: AuditCategoryGroup[];
  totalAlerts: number;
  criticoTotal: number;
  atencaoTotal: number;
  infoTotal: number;
  ageDistribution: {
    idealCount: number;
    above1Count: number;
    distortionCount: number;
    belowCount: number;
    naCount: number;
    unknownCount: number;
  };
} {
  const students = dataset.students || [];
  const teachers = dataset.teachers || [];
  const classes = dataset.classes || [];

  const ageDistortionItems: AuditAlertItem[] = [];
  const ageAbove1Items: AuditAlertItem[] = [];
  const ageBelowItems: AuditAlertItem[] = [];
  const ageUnknownItems: AuditAlertItem[] = [];

  const docMissingCpfItems: AuditAlertItem[] = [];
  const docMissingRaceItems: AuditAlertItem[] = [];
  const docMissingGenderItems: AuditAlertItem[] = [];

  const eeMissingSaebItems: AuditAlertItem[] = [];
  const aeeMissingClassItems: AuditAlertItem[] = [];
  const aeeMissingProfileItems: AuditAlertItem[] = [];

  const transportVehicleMissingItems: AuditAlertItem[] = [];
  const transportUrbanWarningItems: AuditAlertItem[] = [];
  const workloadZeroItems: AuditAlertItem[] = [];

  const classNoTeacherItems: AuditAlertItem[] = [];
  const classSizeWarningItems: AuditAlertItem[] = [];
  const teacherNoCpfItems: AuditAlertItem[] = [];

  let idealCount = 0;
  let above1Count = 0;
  let distortionCount = 0;
  let belowCount = 0;
  let naCount = 0;
  let unknownCount = 0;

  // Pre-compute schools that actually have student records imported (prevents false divergence alerts in multi-school view)
  const schoolsWithStudents = new Set<string>();
  students.forEach(st => {
    const sSchool = normStr(st.schoolName);
    if (sSchool) schoolsWithStudents.add(sSchool);
  });

  // 1. AUDIT STUDENTS
  students.forEach((st, stIdx) => {
    // --- Age Analysis ---
    const ageAnalysis = analyzeStudentAge(st, dataset.year, criterion);
    if (ageAnalysis.status === 'ideal') idealCount++;
    else if (ageAnalysis.status === 'above_1') {
      above1Count++;
      ageAbove1Items.push({
        id: `age-1-${st.id}_${stIdx}`,
        categoryKey: '1_ANO_ACIMA',
        categoryTitle: '1 Ano Acima da Faixa Etária',
        severity: 'atencao',
        type: 'student',
        student: st,
        title: st.nome,
        description: `Aluno com ${ageAnalysis.calculatedAge} anos na etapa ${st.etapaVinculoMulti || st.etapaEnsino || st.nomeTurma} (esperado: ${ageAnalysis.expectedAge} anos).`,
        recommendation: 'Acompanhar desempenho escolar. Risco preventivo de retenção futuramente.',
        ageAnalysis,
        auditStatus: st.auditStatus || 'pendente'
      });
    } else if (ageAnalysis.status === 'distortion') {
      distortionCount++;
      ageDistortionItems.push({
        id: `age-dist-${st.id}_${stIdx}`,
        categoryKey: 'DISTORCAO_IDADE_SERIE',
        categoryTitle: 'Distorção Idade-Série Oficial INEP (2+ anos)',
        severity: 'critico',
        type: 'student',
        student: st,
        title: st.nome,
        description: `Distorção de ${ageAnalysis.diffYears} ano(s) no Censo. Aluno de ${ageAnalysis.calculatedAge} anos na etapa ${st.etapaVinculoMulti || st.etapaEnsino || st.nomeTurma} (esperado: ${ageAnalysis.expectedAge} anos).`,
        recommendation: 'Verifique se há erro na data de nascimento ou considere encaminhamento para programa de correção de fluxo escolar / EJA.',
        ageAnalysis,
        auditStatus: st.auditStatus || 'pendente'
      });
    } else if (ageAnalysis.status === 'below') {
      belowCount++;
      ageBelowItems.push({
        id: `age-below-${st.id}_${stIdx}`,
        categoryKey: 'ABAIXO_FAIXA',
        categoryTitle: 'Abaixo da Faixa Etária Esperada',
        severity: 'info',
        type: 'student',
        student: st,
        title: st.nome,
        description: `Aluno com ${ageAnalysis.calculatedAge} anos na etapa ${st.etapaVinculoMulti || st.etapaEnsino || st.nomeTurma} (esperado: ${ageAnalysis.expectedAge} anos).`,
        recommendation: 'Verificar se o aluno avançou de série precocemente ou se a data de nascimento foi informada incorretamente.',
        ageAnalysis,
        auditStatus: st.auditStatus || 'pendente'
      });
    } else if (ageAnalysis.status === 'unknown') {
      unknownCount++;
      ageUnknownItems.push({
        id: `age-unk-${st.id}_${stIdx}`,
        categoryKey: 'SEM_DATA_NASCIMENTO',
        categoryTitle: 'Sem Data de Nascimento / Idade Incalculável',
        severity: 'critico',
        type: 'student',
        student: st,
        title: st.nome,
        description: 'Campo de data de nascimento em branco/inválido ou etapa não identificada no relatório importado.',
        recommendation: 'Preencha a data de nascimento do aluno para que o Censo possa validar a enturmação.',
        ageAnalysis,
        auditStatus: st.auditStatus || 'pendente'
      });
    } else {
      naCount++;
    }

    // --- Documentation Audits ---
    if (isBlankOrPlaceholder(st.cpf)) {
      docMissingCpfItems.push({
        id: `doc-cpf-${st.id}_${stIdx}`,
        categoryKey: 'SEM_CPF',
        categoryTitle: 'Alunos Sem CPF Cadastrado',
        severity: 'atencao',
        type: 'student',
        student: st,
        title: st.nome,
        description: 'CPF do estudante não informado no relatório do Censo.',
        recommendation: 'A inclusão do CPF do aluno evita duplicidades na base nacional do INEP e facilita a emissão de históricos.',
        auditStatus: st.auditStatus || 'pendente'
      });
    }

    if (isBlankOrPlaceholder(st.corRaca)) {
      docMissingRaceItems.push({
        id: `doc-race-${st.id}_${stIdx}`,
        categoryKey: 'SEM_RACA_COR',
        categoryTitle: 'Raça/Cor Não Declarada',
        severity: 'info',
        type: 'student',
        student: st,
        title: st.nome,
        description: 'Declaração de cor/raça ausente ou marcada como "Não declarada".',
        recommendation: 'Recomenda-se colher a autodeclaração de cor/raça na ficha de matrícula.',
        auditStatus: st.auditStatus || 'pendente'
      });
    }

    if (isBlankOrPlaceholder(st.sexo)) {
      docMissingGenderItems.push({
        id: `doc-gender-${st.id}_${stIdx}`,
        categoryKey: 'SEM_SEXO',
        categoryTitle: 'Sexo / Gênero Incompleto',
        severity: 'critico',
        type: 'student',
        student: st,
        title: st.nome,
        description: 'Campo sexo/gênero ausente no cadastro.',
        recommendation: 'Informe se o sexo do aluno é Masculino ou Feminino conforme certidão de nascimento.',
        auditStatus: st.auditStatus || 'pendente'
      });
    }

    // --- EE / AEE Audits (using unified pcdUtils) ---
    const isEE = hasDeficienciaOuAutismo(st);
    const hasSaebResources = (st.recursosSaeb || []).some(r => !isBlankOrPlaceholder(r));

    if (isEE && !hasSaebResources && !isEdInfantilOrExemptFromSaeb(st)) {
      eeMissingSaebItems.push({
        id: `ee-saeb-${st.id}_${stIdx}`,
        categoryKey: 'EE_SEM_SAEB',
        categoryTitle: 'Aluno de Ed. Especial Sem Recurso SAEB',
        severity: 'atencao',
        type: 'student',
        student: st,
        title: st.nome,
        description: `Aluno com deficiência/TEA/AH (${st.deficiencias?.join(', ') || st.deficienciasRaw || st.transtornosRaw || 'Ed. Especial'}) sem solicitação de recursos para provas do SAEB/Educacenso.`,
        recommendation: 'Caso o aluno realize avaliações externas, indique os recursos de acessibilidade necessários (auxílio ledor, tempo adicional, prova ampliada, etc.).',
        auditStatus: st.auditStatus || 'pendente'
      });
    }

    if (hasAEE(st)) {
      const hasPrimaryAeeClass =
        isClassAEE({ nomeTurma: st.nomeTurma, etapaEnsino: st.etapaEnsino }, st.tipoAEE) ||
        (st.tipoAEE && !isBlankOrPlaceholder(st.tipoAEE) && !normStr(st.tipoAEE).startsWith('nao'));

      const hasSecondaryAeeClass = (st.allTurmas || []).some(t => {
        const tipoAeeClean = t.tipoAEE && !isBlankOrPlaceholder(t.tipoAEE) && !normStr(t.tipoAEE).startsWith('nao') ? t.tipoAEE : '';
        return isClassAEE({ nomeTurma: t.nomeTurma, etapaEnsino: t.etapaEnsino }, tipoAeeClean) || Boolean(tipoAeeClean);
      });

      if (!hasPrimaryAeeClass && !hasSecondaryAeeClass) {
        aeeMissingClassItems.push({
          id: `aee-noclass-${st.id}_${stIdx}`,
          categoryKey: 'AEE_SEM_TURMA_AEE',
          categoryTitle: 'Atendimento AEE Sem Vínculo de Turma AEE',
          severity: 'critico',
          type: 'student',
          student: st,
          title: st.nome,
          description: 'Aluno marcado com atendimento AEE, mas sem turma específica de AEE cadastrada no quadro de turmas.',
          recommendation: 'Vincule o aluno a uma turma de AEE complementar na aba de Turmas ou ajuste o relatório do Censo.',
          auditStatus: st.auditStatus || 'pendente'
        });
      }
    }

    // --- Transport Audits ---
    if (st.transporteEscolar) {
      if (isBlankOrPlaceholder(st.tipoVeiculoTransporte)) {
        transportVehicleMissingItems.push({
          id: `trans-veh-${st.id}_${stIdx}`,
          categoryKey: 'TRANSPORTE_SEM_VEICULO',
          categoryTitle: 'Usa Transporte Sem Especificar Veículo',
          severity: 'atencao',
          type: 'student',
          student: st,
          title: st.nome,
          description: 'Aluno marcado como usuário de transporte escolar, mas sem especificação do veículo (ônibus, van, embarcação, etc.).',
          recommendation: 'Indique o meio de transporte utilizado para assegurar repasses do PNATE/FNDE.',
          auditStatus: st.auditStatus || 'pendente'
        });
      }

      if (normStr(st.zonaResidencia).includes('urbana')) {
        transportUrbanWarningItems.push({
          id: `trans-urb-${st.id}_${stIdx}`,
          categoryKey: 'TRANSPORTE_URBANO',
          categoryTitle: 'Transporte Escolar em Zona Urbana',
          severity: 'info',
          type: 'student',
          student: st,
          title: st.nome,
          description: 'Aluno de residência na Zona Urbana recebendo transporte público escolar.',
          recommendation: 'Verifique se há amparo legal para oferta de transporte urbano (ex: área de difícil acesso / ausência de escola próxima).',
          auditStatus: st.auditStatus || 'pendente'
        });
      }
    }

    // --- Workload & Hours ---
    if (st.totalHorasVinculo === 0) {
      workloadZeroItems.push({
        id: `workload-zero-${st.id}_${stIdx}`,
        categoryKey: 'CARGA_HORARIA_ZERO',
        categoryTitle: 'Matrícula Com Carga Horária 0h',
        severity: 'critico',
        type: 'student',
        student: st,
        title: st.nome,
        description: 'O vínculo de matrícula registra 0 horas de carga horária semanal.',
        recommendation: 'Verifique os horários da turma e atualize a carga horária no Censo.',
        auditStatus: st.auditStatus || 'pendente'
      });
    }
  });

  // 2. AUDIT CLASSES (using unified teacherSubjectUtils & school-scoped student matching)
  classes.forEach((cl, clIdx) => {
    const classAuditStatus = cl.auditStatus || 'pendente';

    // Match teachers safely by school + exact turma name/code + turmaCompPairs
    const matchedTeachers = matchTeachersToClass(cl, teachers);
    if (matchedTeachers.regentTeachers.length === 0) {
      const auxCount = matchedTeachers.auxiliaryProfessionals.length;
      classNoTeacherItems.push({
        id: `class-noteacher-${cl.id || cl.codigoTurma || cl.nomeTurma}_${clIdx}`,
        categoryKey: 'TURMA_SEM_PROFESSOR',
        categoryTitle: 'Turma Sem Professor Regente Alocado',
        severity: 'critico',
        type: 'class',
        classItem: cl,
        title: `${cl.nomeTurma} (${cl.etapaEnsino || 'Sem etapa'})`,
        description:
          auxCount > 0
            ? `Turma possui apenas ${auxCount} profissional(is) auxiliar(es)/apoio e nenhum docente regente vinculado.`
            : 'Nenhum profissional docente está alocado nesta turma nos relatórios importados.',
        recommendation: 'Associe um professor docente à turma para evitar glosa de matriz no Censo.',
        auditStatus: classAuditStatus
      });
    }

    // Match students safely using codigoTurma or (same school + cleanTurmaNameForMatch)
    const clName = cleanTurmaNameForMatch(cl.nomeTurma);
    const clCode = (cl.codigoTurma || '').trim().toLowerCase();
    const clSchool = normStr(cl.schoolName);

    const classStudents = students.filter(s => {
      const sSchool = normStr(s.schoolName);
      const sameSchool = !clSchool || !sSchool || clSchool === sSchool;
      const sCode = (s.codigoTurma || '').trim().toLowerCase();
      const sName = cleanTurmaNameForMatch(s.nomeTurma);
      if ((clCode && sCode && clCode === sCode && sameSchool) || (sameSchool && clName && sName && clName === sName)) {
        return true;
      }
      return (s.allTurmas || []).some(t => {
        const tCode = (t.codigoTurma || '').trim().toLowerCase();
        const tName = cleanTurmaNameForMatch(t.nomeTurma);
        return (clCode && tCode && clCode === tCode && sameSchool) || (sameSchool && clName && tName && clName === tName);
      });
    });

    const hasStudentsForThisSchool = students.length > 0 && (!clSchool || schoolsWithStudents.has(clSchool));

    if (cl.qtdAlunosInformada && cl.qtdAlunosInformada > 0 && hasStudentsForThisSchool && cl.qtdAlunosInformada !== classStudents.length) {
      classSizeWarningItems.push({
        id: `class-mismatch-${cl.id || cl.codigoTurma || cl.nomeTurma}_${clIdx}`,
        categoryKey: 'TURMA_DIVERGENCIA_ALUNOS',
        categoryTitle: 'Divergência entre Planilha de Turmas e Alunos',
        severity: 'atencao',
        type: 'class',
        classItem: cl,
        title: `${cl.nomeTurma} — Turmas: ${cl.qtdAlunosInformada} vs Alunos: ${classStudents.length}`,
        description: `A planilha de Turmas informa ${cl.qtdAlunosInformada} aluno(s) nesta turma, mas a planilha de Alunos possui ${classStudents.length} matrícula(s) vinculada(s).`,
        recommendation: 'Verifique se os arquivos importados desta escola são da mesma data/etapa do Censo ou se faltou importar algum arquivo de alunos.',
        auditStatus: classAuditStatus
      });
    }

    const count = hasStudentsForThisSchool ? classStudents.length : (cl.qtdAlunosInformada || 0);
    const isExemptSmall = isClassAEE(cl) || isClassComplementar(cl);

    if (count > 45 && !isExemptSmall) {
      classSizeWarningItems.push({
        id: `class-size-big-${cl.id || cl.codigoTurma || cl.nomeTurma}_${clIdx}`,
        categoryKey: 'TURMA_MUITO_GRANDE',
        categoryTitle: 'Turma Excedente (> 45 Alunos)',
        severity: 'atencao',
        type: 'class',
        classItem: cl,
        title: `${cl.nomeTurma} — ${count} Alunos`,
        description: `Turma com número de alunos elevado (${count} matriculados).`,
        recommendation: 'Verifique a capacidade física da sala de aula ou avalie o desmembramento de turmas.',
        auditStatus: classAuditStatus
      });
    } else if (count < 3 && !isExemptSmall) {
      classSizeWarningItems.push({
        id: `class-size-small-${cl.id || cl.codigoTurma || cl.nomeTurma}_${clIdx}`,
        categoryKey: 'TURMA_MUITO_PEQUENA',
        categoryTitle: 'Turma Reduzida (< 3 Alunos)',
        severity: 'info',
        type: 'class',
        classItem: cl,
        title: `${cl.nomeTurma} — ${count} Aluno(s)`,
        description: `Turma regular com apenas ${count} aluno(s).`,
        recommendation: 'Confirme se a turma é multissérie, atendimento especial ou se necessita enturmação unificada.',
        auditStatus: classAuditStatus
      });
    }
  });

  // 3. AUDIT TEACHERS
  teachers.forEach((tc, tcIdx) => {
    const missingCpf = isBlankOrPlaceholder(tc.cpf);
    const missingInep = isBlankOrPlaceholder(tc.identificacaoUnica);
    if (missingCpf) {
      teacherNoCpfItems.push({
        id: `teacher-nocpf-${tc.id || tc.identificacaoUnica || tc.nome}_${tcIdx}`,
        categoryKey: 'PROFESSOR_SEM_CPF',
        categoryTitle: missingInep ? 'Professor Sem CPF e Sem ID Inep' : 'Professor Sem CPF Cadastrado',
        severity: 'critico',
        type: 'teacher',
        teacher: tc,
        title: tc.nome,
        description: missingInep
          ? `Profissional alocado na turma "${tc.nomeTurma || 'Não informada'}" sem CPF e sem ID INEP informados.`
          : `Profissional alocado na turma "${tc.nomeTurma || 'Não informada'}" sem CPF cadastrado (ID INEP: ${tc.identificacaoUnica}).`,
        recommendation: 'Preencha o CPF do profissional para vinculação correta do contrato no Educacenso.',
        auditStatus: tc.auditStatus || 'pendente'
      });
    }
  });

  // Build Audit Category Groups
  const groups: AuditCategoryGroup[] = [
    {
      key: 'age_distortion',
      title: 'Auditoria de Idade e Distorção Idade-Série',
      description: 'Análise de adequação etária conforme ano de nascimento / datas de corte do Censo.',
      iconName: 'Clock',
      items: [...ageDistortionItems, ...ageAbove1Items, ...ageBelowItems, ...ageUnknownItems],
      criticoCount: ageDistortionItems.length + ageUnknownItems.length,
      atencaoCount: ageAbove1Items.length,
      infoCount: ageBelowItems.length,
      totalCount: ageDistortionItems.length + ageAbove1Items.length + ageBelowItems.length + ageUnknownItems.length
    },
    {
      key: 'documentation',
      title: 'Documentação & Cadastros Incompletos',
      description: 'Identificação de campos obrigatórios ausentes (CPF, Raça/Cor, Sexo).',
      iconName: 'UserX',
      items: [...docMissingCpfItems, ...docMissingGenderItems, ...docMissingRaceItems],
      criticoCount: docMissingGenderItems.length,
      atencaoCount: docMissingCpfItems.length,
      infoCount: docMissingRaceItems.length,
      totalCount: docMissingCpfItems.length + docMissingGenderItems.length + docMissingRaceItems.length
    },
    {
      key: 'special_education',
      title: 'Educação Especial & Atendimento AEE',
      description: 'Verificação de dados de acessibilidade SAEB, turmas AEE e laudos.',
      iconName: 'HeartHandshake',
      items: [...aeeMissingClassItems, ...eeMissingSaebItems, ...aeeMissingProfileItems],
      criticoCount: aeeMissingClassItems.length,
      atencaoCount: eeMissingSaebItems.length,
      infoCount: aeeMissingProfileItems.length,
      totalCount: aeeMissingClassItems.length + eeMissingSaebItems.length + aeeMissingProfileItems.length
    },
    {
      key: 'transport_workload',
      title: 'Transporte Escolar & Carga Horária',
      description: 'Conformidade de rotas de transporte, veículos e carga horária semanal.',
      iconName: 'Bus',
      items: [...workloadZeroItems, ...transportVehicleMissingItems, ...transportUrbanWarningItems],
      criticoCount: workloadZeroItems.length,
      atencaoCount: transportVehicleMissingItems.length,
      infoCount: transportUrbanWarningItems.length,
      totalCount: workloadZeroItems.length + transportVehicleMissingItems.length + transportUrbanWarningItems.length
    },
    {
      key: 'classes_teachers',
      title: 'Quadro Docente & Enturmação',
      description: 'Alocação de professores nas turmas, turmas sem docente e dimensões de sala.',
      iconName: 'GraduationCap',
      items: [...classNoTeacherItems, ...teacherNoCpfItems, ...classSizeWarningItems],
      criticoCount: classNoTeacherItems.length + teacherNoCpfItems.length,
      atencaoCount: classSizeWarningItems.filter(i => i.severity === 'atencao').length,
      infoCount: classSizeWarningItems.filter(i => i.severity === 'info').length,
      totalCount: classNoTeacherItems.length + teacherNoCpfItems.length + classSizeWarningItems.length
    }
  ];

  let totalAlerts = 0;
  let criticoTotal = 0;
  let atencaoTotal = 0;
  let infoTotal = 0;

  groups.forEach((g) => {
    totalAlerts += g.totalCount;
    criticoTotal += g.criticoCount;
    atencaoTotal += g.atencaoCount;
    infoTotal += g.infoCount;
  });

  return {
    groups,
    totalAlerts,
    criticoTotal,
    atencaoTotal,
    infoTotal,
    ageDistribution: {
      idealCount,
      above1Count,
      distortionCount,
      belowCount,
      naCount,
      unknownCount
    }
  };
}
