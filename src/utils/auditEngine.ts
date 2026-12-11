import { SchoolDataset, StudentRecord, ClassRecord, TeacherRecord } from '../types';

export interface AuditAlert {
  id: string;
  category: 'sexo_nome' | 'transporte' | 'horario' | 'curriculo' | 'carga_horaria' | 'outro' | 'profissional' | 'documentacao';
  level: 'warning' | 'error' | 'info';
  title: string;
  description: string;
  entityName?: string;
  entityId?: string;
  suggestion?: string;
}

export const COMMON_MALE_NAMES = new Set([
  'JOAO', 'PEDRO', 'CARLOS', 'LUCAS', 'GABRIEL', 'FELIPE', 'GUILHERME', 'MATHEUS', 'DAVI',
  'ANTONIO', 'MARCOS', 'PAULO', 'RAFAEL', 'GUSTAVO', 'BRUNO', 'SAMUEL', 'JOSE', 'ISAQUE',
  'MANOEL', 'GENIVAL', 'BENEDITO', 'OTAVIO', 'CRISTIAN', 'ARTHUR', 'JULIO', 'NICOLAS',
  'VICTOR', 'VITOR', 'WEDSON', 'ARIEL', 'RHUAN', 'ITALO', 'WILLIAMS', 'WILLYAN', 'WILLYAM',
  'GAEL', 'CICERO', 'DAVID', 'WALACE', 'JAMES', 'ARTUR', 'DARLAN', 'FERNANDO', 'DENNIFER',
  'JONATHA', 'JONATHAS', 'JONATAS', 'JHONATAH', 'ANGELO', 'MICHAEL', 'EDSON', 'LUAN',
  'ENZO', 'RAY', 'AYRON', 'HEITOR', 'ISAAC', 'CAIO', 'DANIEL', 'BERNARDO', 'THEO', 'LORENZO',
  'RODRIGO', 'DIEGO', 'THIAGO', 'TIAGO', 'MARCIO', 'SERGIO', 'ALEXANDRE', 'EDUARDO',
  'FABIO', 'MARCELO', 'CLAUDIO', 'SEBASTIAO', 'RAIMUNDO', 'SEVERINO', 'RENATO', 'VALDIR', 'SILVIO'
]);

export const COMMON_FEMALE_NAMES = new Set([
  'MARIA', 'ANA', 'JULIA', 'LAURA', 'BEATRIZ', 'CAMILA', 'LETICIA', 'PAULA', 'FERNANDA',
  'AMANDA', 'GABRIELA', 'BRUNA', 'VITORIA', 'SOFIA', 'SOPHIA', 'ISADORA', 'MARIANA', 'MARINA',
  'VANESSA', 'SILVANIA', 'CICERA', 'CLAUDILENE', 'RENILDES', 'ROSICLEIDE', 'LAUDECI',
  'SELMA', 'SEVERINA', 'MARGARIDA', 'AMARA', 'FRANCIELE', 'ADNA', 'GISELLI', 'MICHELE',
  'ADRIANA', 'ALANA', 'MONIQUE', 'EMILLY', 'LARYSSA', 'IZABELA', 'MANOELA', 'LUCINEIDE',
  'ELISA', 'AYLLA', 'LAVINIA', 'YASMIN', 'GRAZYELLA', 'MIRELA', 'EDILEUSA',
  'DAFINE', 'MEIRE', 'KETHELYN', 'MILENA', 'NATHALY', 'AMALIA', 'HELENA', 'MAYA',
  'JHENNYFER', 'LUNNA', 'HELOISE', 'MAYANNE', 'RILARY', 'HANNA', 'ADRYELLE', 'RUTE',
  'MELINDA', 'LUCILA', 'PATRICIA', 'SIMONE', 'ALINE', 'NOEMI', 'EVELYN', 'KARINA',
  'LARA', 'ALICE', 'SARA', 'SARAH', 'LIVIA', 'CLARA', 'LUANA', 'GIOVANNA', 'GIOVANA',
  'REBECA', 'CECILIA', 'NICOLE', 'NATALIA', 'BIANCA', 'CAROLINE', 'CAROLINA', 'THAIS', 'DEBORA'
]);

export function runSchoolAudits(dataset: SchoolDataset): AuditAlert[] {
  const alerts: AuditAlert[] = [];

  // 1. Audit Gender vs First Name
  dataset.students.forEach((st, idx) => {
    if (!st.nome) return;
    const firstWord = st.nome.trim().split(' ')[0].toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    
    // Ignore ambiguous or short names
    if (firstWord.length < 3) return;

    const currentGender = (st.sexo || '').trim().toLowerCase();

    if (COMMON_MALE_NAMES.has(firstWord) && (currentGender === 'feminino' || currentGender === 'f')) {
      alerts.push({
        id: `audit_gender_${st.id}_${idx}`,
        category: 'sexo_nome',
        level: 'warning',
        title: 'Incoerência entre Nome e Sexo Cadastrado',
        description: `O(A) estudante "${st.nome}" tem o primeiro nome "${firstWord}" (habitualmente masculino), mas foi registrado(a) com o sexo "Feminino".`,
        entityName: st.nome,
        entityId: st.id,
        suggestion: 'Verifique a certidão de nascimento ou documento do aluno no Censo para corrigir eventual erro de digitação.'
      });
    } else if (COMMON_FEMALE_NAMES.has(firstWord) && (currentGender === 'masculino' || currentGender === 'm')) {
      alerts.push({
        id: `audit_gender_${st.id}_${idx}`,
        category: 'sexo_nome',
        level: 'warning',
        title: 'Incoerência entre Nome e Sexo Cadastrado',
        description: `O(A) estudante "${st.nome}" tem o primeiro nome "${firstWord}" (habitualmente feminino), mas foi registrado(a) com o sexo "Masculino".`,
        entityName: st.nome,
        entityId: st.id,
        suggestion: 'Confira os dados no Censo Escolar para sanar divergências no cadastro do aluno.'
      });
    }
  });

  // 2. Audit Transport Vehicle Types
  dataset.students.forEach((st, idx) => {
    if (st.transporteEscolar) {
      const vehicle = (st.tipoVeiculoTransporte || '').trim().toLowerCase();
      
      const isIrregularVehicle = 
        vehicle.includes('bicicleta') || 
        vehicle.includes('tração animal') || 
        vehicle.includes('tracao') || 
        vehicle.includes('outro') || 
        vehicle === '' || 
        vehicle === '--' || 
        vehicle === 'não informado';

      if (isIrregularVehicle) {
        alerts.push({
          id: `audit_transp_${st.id}_${idx}`,
          category: 'transporte',
          level: vehicle.includes('bicicleta') || vehicle.includes('tração') ? 'error' : 'warning',
          title: 'Veículo de Transporte Escolar Atípico/Irregular',
          description: `O(A) aluno(a) "${st.nome}" utiliza transporte escolar registrado como "${st.tipoVeiculoTransporte || 'Não Informado'}".`,
          entityName: st.nome,
          entityId: st.id,
          suggestion: 'O Censo exige especificação de veículos autorizados (ex: Ônibus, Van, Embarcação). Veículos não padronizados geram alertas na auditoria municipal.'
        });
      }
    }
  });

  // 3. Audit Schedules / Horários across classes
  // Group classes by shift / stage (EXCLUDING AEE and Atividade Complementar, where schedules are naturally distinct)
  const scheduleByStage: Record<string, string[]> = {};
  dataset.classes.forEach(c => {
    const isAEEorComplementar = 
      (c.nomeTurma || '').toUpperCase().includes('AEE') || 
      (c.tipoTurma || '').toUpperCase().includes('AEE') ||
      (c.tipoTurma || '').toUpperCase().includes('ATENDIMENTO EDUCACIONAL ESPECIALIZADO') ||
      (c.tipoTurma || '').toUpperCase().includes('COMPLEMENTAR') ||
      (c.nomeTurma || '').toUpperCase().includes('COMPLEMENTAR') ||
      (c.etapaEnsino || '').toUpperCase().includes('NÃO SE APLICA');

    if (isAEEorComplementar) return; // Skip grouping for AEE and Atividade Complementar

    const stageKey = c.etapaEnsino || c.etapaAgregada || 'Geral';
    if (!scheduleByStage[stageKey]) scheduleByStage[stageKey] = [];
    if (c.diasHorarios) scheduleByStage[stageKey].push(c.diasHorarios);
  });  dataset.classes.forEach((c, idx) => {
    if (!c.diasHorarios) return;

    const isAEEorComplementar = 
      (c.nomeTurma || '').toUpperCase().includes('AEE') || 
      (c.tipoTurma || '').toUpperCase().includes('AEE') ||
      (c.tipoTurma || '').toUpperCase().includes('ATENDIMENTO EDUCACIONAL ESPECIALIZADO') ||
      (c.tipoTurma || '').toUpperCase().includes('COMPLEMENTAR') ||
      (c.nomeTurma || '').toUpperCase().includes('COMPLEMENTAR') ||
      (c.etapaEnsino || '').toUpperCase().includes('NÃO SE APLICA');

    // Rule: IGNORE schedule divergence for AEE and Atividade Complementar classes
    if (isAEEorComplementar) return;

    // Find predominant schedule in the same stage
    const stageKey = c.etapaEnsino || c.etapaAgregada || 'Geral';
    const list = scheduleByStage[stageKey] || [];
    
    if (list.length >= 3) {
      // Find modal schedule
      const freq: Record<string, number> = {};
      list.forEach(s => freq[s] = (freq[s] || 0) + 1);
      const sorted = Object.entries(freq).sort((a, b) => b[1] - a[1]);
      const predominant = sorted[0][0];

      if (c.diasHorarios !== predominant && sorted[0][1] >= 2) {
        alerts.push({
          id: `audit_sched_${c.id}_${idx}`,
          category: 'horario',
          level: 'warning',
          title: 'Divergência no Horário de Funcionamento da Turma',
          description: `A turma regular/EJA "${c.nomeTurma}" possui horário "${c.diasHorarios}", enquanto as demais turmas da etapa "${stageKey}" usam "${predominant}".`,
          entityName: c.nomeTurma,
          entityId: c.id,
          suggestion: 'Verifique se o horário foi digitado incorretamente ou se a turma possui turno diferenciado regulamentado.'
        });
      }
    }
  });

  // 4. Audit Local de Funcionamento & Modo de Mediação da Turma
  dataset.classes.forEach((c, idx) => {
    const isAEEorComplementar = 
      (c.nomeTurma || '').toUpperCase().includes('AEE') || 
      (c.tipoTurma || '').toUpperCase().includes('AEE') ||
      (c.tipoTurma || '').toUpperCase().includes('ATENDIMENTO EDUCACIONAL ESPECIALIZADO') ||
      (c.tipoTurma || '').toUpperCase().includes('COMPLEMENTAR') ||
      (c.nomeTurma || '').toUpperCase().includes('COMPLEMENTAR');

    const loc = (c.localFuncionamento || '').toUpperCase();
    
    // Check if regular class is marked as SALA ANEXA
    if (!isAEEorComplementar && (loc.includes('SALA ANEXA'))) {
      alerts.push({
        id: `audit_loc_${c.id}_${idx}`,
        category: 'outro',
        level: 'warning',
        title: 'Incoerência no Local de Funcionamento da Turma',
        description: `A turma regular "${c.nomeTurma}" está marcada como "SALA ANEXA". Turmas regulares e EJA devem estar como "A TURMA NÃO ESTÁ EM LOCAL DE FUNCIONAMENTO DIFERENCIADO".`,
        entityName: c.nomeTurma,
        entityId: c.id,
        suggestion: 'Corrija o local de funcionamento no Censo. SALA ANEXA é reservada para turmas de AEE ou Atividades Complementares.'
      });
    } else if (isAEEorComplementar && (loc.includes('NÃO ESTA EM LOCAL') || loc.includes('NAO ESTA EM LOCAL'))) {
      alerts.push({
        id: `audit_loc_${c.id}_${idx}`,
        category: 'outro',
        level: 'info',
        title: 'Incoerência no Local de Funcionamento da Turma de AEE/Complementar',
        description: `A turma de AEE/Atividade Complementar "${c.nomeTurma}" está com local marcado como sem diferenciação. Geralmente turmas de AEE utilizam "SALA ANEXA" (Sala de Recursos Multifuncionais).`,
        entityName: c.nomeTurma,
        entityId: c.id,
        suggestion: 'Verifique se a Sala de Recursos AEE deve ser indicada como SALA ANEXA no Censo Escolar.'
      });
    }

    // Check Modo de Mediação (Must be Presencial unless irregular)
    if (c.tipoMediacao && c.tipoMediacao.toUpperCase() !== 'PRESENCIAL') {
      alerts.push({
        id: `audit_mediacao_${c.id}_${idx}`,
        category: 'outro',
        level: 'warning',
        title: 'Modo de Mediação Incomum',
        description: `A turma "${c.nomeTurma}" possui mediação "${c.tipoMediacao}". No ensino regular municipal, quase 100% das turmas devem ser "PRESENCIAL".`,
        entityName: c.nomeTurma,
        entityId: c.id,
        suggestion: 'Verifique se não houve erro de digitação marcando Semipresencial ou EAD indevidamente.'
      });
    }
  });

  // 5. Audit Teachers Out of Scope (e.g. without expected documents/roles in some cases)
  const teacherDocsMissing = dataset.teachers.filter(t => !t.cpf && !t.identificacaoUnica);
  teacherDocsMissing.forEach((t, idx) => {
    alerts.push({
      id: `audit_teacher_nodoc_${t.id}_${idx}`,
      category: 'profissional',
      level: 'error',
      title: 'Profissional sem Identificação',
      description: `O(a) profissional "${t.nome}" está cadastrado sem CPF ou Identificação Única.`,
      entityName: t.nome,
      entityId: t.id,
      suggestion: 'É obrigatório informar o CPF de todos os profissionais na escola.'
    });
  });

  // 6. Audit Multi-School Overlap for Teachers (Workload checks)
  // (In a real system, we'd aggregate across all schools, here we do within the school dataset)
  // Check if a teacher has too many roles that sum > 60 hours
  // Skipping workload check for now due to complex text parsing, but adding basic "No role" check
  dataset.teachers.forEach((t, idx) => {
    if (!t.funcao && (!t.componentesCurriculares || t.componentesCurriculares.length === 0)) {
      alerts.push({
        id: `audit_teacher_norole_${t.id}_${idx}`,
        category: 'profissional',
        level: 'warning',
        title: 'Profissional sem Função/Componente Claro',
        description: `O(A) profissional "${t.nome}" não possui função, cargo ou componentes curriculares registrados no relatório de profissionais.`,
        entityName: t.nome,
        entityId: t.id,
        suggestion: 'Revise o cadastro para garantir que a função (Docente, Tradutor, etc.) e os componentes estão preenchidos.'
      });
    }
  });

  // 7. Audit Students - Carga Horária Exorbitant
  dataset.students.forEach((st, idx) => {
    if (st.totalHorasVinculo && st.totalHorasVinculo >= 30 && st.totalHorasVinculo < 35 && !st.isIntegral) {
      alerts.push({
        id: `audit_workload_${st.id}_${idx}`,
        category: 'carga_horaria',
        level: 'warning',
        title: 'Carga Horária Próxima de Tempo Integral (30h - 34h/semana)',
        description: `O(A) aluno(a) "${st.nome}" possui carga horária registrada de ${st.totalHorasVinculo}h/semana. Se a intenção for Tempo Integral, o Censo exige no mínimo 35 horas semanais (7h/dia).`,
        entityName: st.nome,
        entityId: st.id,
        suggestion: 'Verifique se faltou vincular uma turma complementar de AEE/Atividade ou se houve erro na digitação dos horários.'
      });
    } else if (st.totalHorasVinculo && st.totalHorasVinculo > 45) {
      alerts.push({
        id: `audit_workload_high_${st.id}_${idx}`,
        category: 'carga_horaria',
        level: 'warning',
        title: 'Carga Horária Anormal (Acima de 45h/semana)',
        description: `O(A) aluno(a) "${st.nome}" possui ${st.totalHorasVinculo}h semanais (equivalente a mais de 9h por dia). Isso pode indicar vínculo duplicado indevido ou erro no horário da turma.`,
        entityName: st.nome,
        entityId: st.id,
        suggestion: 'Verifique se o aluno está vinculado erroneamente a duas turmas em turnos diferentes sem necessidade.'
      });
    }
  });

  // 8. Audit Students Without Color/Race or Birth Cert
  dataset.students.forEach((st, idx) => {
    const isNDColor = !st.corRaca || st.corRaca.toUpperCase().includes('NÃO DECLARADA');
    if (isNDColor) {
      alerts.push({
        id: `audit_color_${st.id}_${idx}`,
        category: 'documentacao',
        level: 'info',
        title: 'Aluno com Cor/Raça "Não Declarada"',
        description: `O(A) estudante "${st.nome}" está com a cor/raça "Não Declarada". Embora permitido, o INEP estimula a declaração.`,
        entityName: st.nome,
        entityId: st.id,
        suggestion: 'Se possível, obtenha essa informação junto aos responsáveis no momento da matrícula.'
      });
    }
  });

  // 9. Audit Teachers Escolaridade x Etapa
  // Usually, creche/pre needs pedagogia. Fund2/Medio needs licenciatura na area.
  dataset.teachers.forEach((t, idx) => {
    const escolaridade = (t.escolaridadeMax || '').toUpperCase();
    if (escolaridade.includes('ENSINO MÉDIO') && !escolaridade.includes('MAGISTÉRIO')) {
      alerts.push({
        id: `audit_esc_${t.id}_${idx}`,
        category: 'profissional',
        level: 'warning',
        title: 'Docente sem Formação Superior ou Magistério',
        description: `O(A) docente "${t.nome}" tem a escolaridade máxima informada como "${t.escolaridadeMax}". A LDB exige nível superior (ou magistério para educação infantil/anos iniciais).`,
        entityName: t.nome,
        entityId: t.id,
        suggestion: 'Revise o cadastro de formação acadêmica do profissional no formulário do Censo Escolar.'
      });
    }
  });

  // 10. Audit PCD Students Without Accessibility Resources (Mandatory in Censo/SAEB)
  dataset.students.forEach((st, idx) => {
    const isPcd = (st.deficiencias && st.deficiencias.length > 0) ||
      (st.deficienciasRaw && st.deficienciasRaw !== '-' && st.deficienciasRaw !== '--' && st.deficienciasRaw !== 'Não informado' && st.deficienciasRaw !== 'Nenhuma') ||
      st.hasEE;
      
    // Exclui TDAH, dislexia, etc (Transtornos de aprendizagem geralmente não são PCD)
    const isPcdStrict = isPcd && !(st.deficiencias && st.deficiencias.every(d => d.toUpperCase().includes('TDAH') || d.toUpperCase().includes('DISLEXIA') || d.toUpperCase().includes('TRANSTORNO')));
    
    const hasResources = st.recursosSaeb && st.recursosSaeb.length > 0;

    if (isPcdStrict && !hasResources) {
      alerts.push({
        id: `audit_pcd_no_recursos_${st.id}_${idx}`,
        category: 'outro',
        level: 'warning',
        title: 'Aluno PCD sem Recursos de Acessibilidade Informados',
        description: `O(A) estudante PCD "${st.nome}" (${st.deficiencias?.join(', ') || st.transtornos?.join(', ') || st.deficienciasRaw || 'Educação Especial'}) não possui nenhum recurso de acessibilidade (Ledor, Tempo Adicional, Prova Ampliada, etc.) cadastrado.`,
        entityName: st.nome,
        entityId: st.id,
        suggestion: 'Todos os alunos PCD devem ter os recursos de acessibilidade cadastrados no Censo Escolar para a aplicação de exames e acompanhamento pedagógico.'
      });
    }
  });

  // 11. Audit Classes Without Teachers / Profissionais
  if (dataset.teachers.length > 0) {
    dataset.classes.forEach((c, idx) => {
      const classKey = (c.codigoTurma || c.nomeTurma || '').trim().toLowerCase();
      const hasTeacher = dataset.teachers.some(t => {
        const tCod = (t.codigoTurma || '').trim().toLowerCase();
        const tNome = (t.nomeTurma || '').trim().toLowerCase();
        const cCod = (c.codigoTurma || '').trim().toLowerCase();
        const cNome = (c.nomeTurma || '').trim().toLowerCase();
        return (tCod && cCod && tCod === cCod) || (tNome && cNome && (tNome === cNome || tNome.includes(cNome) || cNome.includes(tNome)));
      });

      if (!hasTeacher) {
        alerts.push({
          id: `audit_class_no_teacher_${c.id}_${idx}`,
          category: 'curriculo',
          level: 'error',
          title: 'Turma Sem Docente / Profissional Vinculado',
          description: `A turma "${c.nomeTurma}" (${c.etapaEnsino || c.etapaAgregada || 'Sem Etapa'}) não possui nenhum professor ou profissional de suporte cadastrado no relatório de Relação de Profissionais da Escola.`,
          entityName: c.nomeTurma,
          entityId: c.id,
          suggestion: 'Importe o arquivo "RelacaoProfissionalEscola" da escola para atribuir os docentes às turmas correspondentes.'
        });
      }
    });
  }

  return alerts;
}
