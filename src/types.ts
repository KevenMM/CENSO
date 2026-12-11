export interface StudentRecord {
  id: string; // unique ID or hash
  ordem?: number;
  identificacaoUnica?: string;
  nome: string;
  dataNascimento?: string;
  idade?: number;
  cpf?: string;
  nacionalidade?: string;
  municipioNascimento?: string;
  corRaca?: string;
  povoIndigena?: string;
  sexo: string; // 'Feminino' | 'Masculino' | string
  deficiencias?: string[]; // parsed list from text
  deficienciasRaw?: string;
  transtornos?: string[]; // TDAH, Autismo, etc.
  transtornosRaw?: string;
  recursosSaeb?: string[]; // Auxilio ledor, Tempo adicional, etc.
  zonaResidencia?: string; // 'Rural' | 'Urbana' | string
  localizacaoDiferenciada?: string;
  codigoMatricula?: string;
  codigoTurma?: string;
  nomeTurma: string;
  etapaEnsino: string;
  tipoAEE?: string;
  regimeHospitalarDomiciliar?: string;
  transporteEscolar: boolean;
  poderPublicoResponsavel?: string;
  tipoVeiculoTransporte?: string;
  etapaVinculoMulti?: string;
  cargaHorariaTecnica?: string;
  
  // Jornada Escolar & Full-time workload fields
  totalHorasVinculo?: number;
  isIntegral?: boolean;
  
  // Secondary class links (e.g., AEE)
  allTurmas?: Array<{
    codigoTurma?: string;
    nomeTurma: string;
    etapaEnsino?: string;
    tipoAEE?: string;
    diasHorarios?: string;
    totalHorasVinculo?: number;
  }>;
  hasAEE: boolean;
  hasEE?: boolean; // Educação Especial flag (deficiências, transtornos, TEA, etc.)
  
  // Audit & Verification tracking
  auditStatus?: 'pendente' | 'confirmado' | 'editado';
  auditNotes?: string;
  schoolName?: string;
  schoolInep?: string;
}

export type AgeCutoffCriterion = 'inep_birth_year' | 'march_31' | 'may_last_wednesday';

export interface TeacherTurmaPair {
  turma: string;
  codigoTurma?: string;
  schoolName?: string;
  schoolInep?: string;
  funcao?: string;
  etapaEnsino?: string;
  comps: string[];
}

export interface TeacherRecord {
  isDeduplicated?: boolean;
  turmaCompPairs?: TeacherTurmaPair[];
  allTurmas?: any[];
  id: string;
  ordem?: number;
  identificacaoUnica?: string;
  nome: string;
  dataNascimento?: string;
  cpf?: string;
  nacionalidade?: string;
  corRaca?: string;
  povoIndigena?: string;
  sexo: string;
  deficiencias?: string;
  zonaResidencia?: string;
  escolaridadeMax: string; // 'Educação superior', 'Ensino médio', etc.
  tipoEnsinoMedio?: string;
  posGraduacao?: string;
  formacaoPedagogica?: string;
  outrosCursos?: string;
  codigoTurma?: string;
  nomeTurma: string;
  etapaEnsino: string;
  situacaoFuncional: string; // 'Concursado/Efetivo/Estável' | 'Contrato temporário'
  funcao: string; // 'Docente' | etc.
  componentesCurriculares?: string[];
  componentesCurricularesRaw?: string;
  auditStatus?: 'pendente' | 'confirmado' | 'editado';
  auditNotes?: string;
  schoolName?: string;
  schoolInep?: string;
}

export interface ClassRecord {
  id: string;
  codigoTurma: string;
  nomeTurma: string;
  tipoMediacao?: string;
  tipoTurma?: string;
  etapaAgregada?: string;
  etapaEnsino: string;
  cargaHorariaTotal?: string;
  cargaHorariaSemanal?: string;
  formaOrganizacao?: string;
  localFuncionamento?: string;
  diasHorarios?: string;
  turmaEspecial?: boolean;
  turmaBilingue?: boolean;
  qtdAlunosInformada?: number;
  qtdProfissionaisInformada?: number;
  turno?: 'Matutino' | 'Vespertino' | 'Noturno' | 'Integral' | 'Outro';
  isIntegral?: boolean;
  auditStatus?: 'pendente' | 'confirmado' | 'editado';
  schoolName?: string;
  schoolInep?: string;
}

export interface AEEVinculoRecord {
  nomeAluno: string;
  identificacaoUnica?: string;
  turmaRegular?: string;
  etapaRegular?: string;
  turmaAEE?: string;
  escolaAEE?: string;
  diasHorariosAEE?: string;
  cargaHorariaAEE?: string;
  totalHoras?: string;
}

export interface RawFileItem {
  fileName: string;
  type: string;
  matrix: string[][];
  rowCount: number;
}

export interface SchoolDataset {
  year: string; // e.g., '2026', '2025'
  students: StudentRecord[]; // unique deduplicated students with combined class links
  studentEnrollmentsCount: number; // total enrollment rows before deduplication
  teachers: TeacherRecord[];
  teachersBySchool?: TeacherRecord[]; // 1 record per professional per school (Censo 236 list)
  teachersSchoolEnrollmentsCount?: number; // sum of unique teachers per school (Censo criterion)
  classes: ClassRecord[];
  aeeLinks: AEEVinculoRecord[];
  rawFilesCount: number;
  rawFiles?: RawFileItem[];
  lastUpdated: string;
}

export interface SignatureConfig {
  id: string;
  name: string;
  role: string;
  document?: string;
}

export interface ReportHeaderConfig {
  line1: string;
  line2: string;
  line3: string;
  line4: string;
  line5: string;
  footerText?: string;
  showSignaturesInPdf?: boolean;
  fontFamily: 'times' | 'helvetica' | 'courier';
  fontSize: '10' | '11' | '12';
  leftLogoUrl?: string;
  rightLogoUrl?: string;
  signatures: SignatureConfig[];
}

export interface SchoolInfo {
  id: string;
  codigoInep?: string;
  nome: string;
  apelido?: string; // Nome abreviado para acompanhamento
  municipio: string;
  uf: string;
  
  // Dados do Censo e Acompanhamento
  telefone?: string;
  email?: string;
  situacaoFuncionamento?: 'Em atividade' | 'Paralisada' | 'Extinta em projetos anteriores' | string;
  situacaoFechamento?: 'Aberta' | 'Fechada' | string; // Fechamento do Censo
  gestorEscolar?: string; // Nome do Diretor / Gestor Escolar
  ofereceAlimentacaoEscolar?: 'Sim' | 'Não' | '-' | string;
  formaColeta?: 'On line' | 'Não iniciou' | string;
  escolaBloqueada?: 'Sim' | 'Não' | string;
  escolaNova?: 'Sim' | 'Não' | string;
  escolaIndigena?: 'Sim' | 'Não' | string;
  regulamentacao?: 'Em tramitação' | 'Sim' | 'Não' | '-' | string;
  localizacao?: 'Urbana' | 'Rural' | string;
  dependenciaAdministrativa?: 'Municipal' | 'Privada' | string;
  categoriaEscolaPrivada?: string;
  orgaoRegional?: string;
  orgaoVinculado?: string;

  // Monitoramento Local (Municipal)
  desativadaMonitoramentoLocal?: boolean; // Opção de 'Não Acompanhar / Desativada do Monitoramento Municipal'

  datasets: Record<string, SchoolDataset>; // key: year string (e.g. '2026')
}

export type ActiveTab = 
  | 'overview' 
  | 'integral'
  | 'complementar'
  | 'students' 
  | 'teachers' 
  | 'classes' 
  | 'crosstab' 
  | 'quickanswers' 
  | 'comparison'
  | 'yearcomparison'
  | 'audit'
  | 'weighted';
