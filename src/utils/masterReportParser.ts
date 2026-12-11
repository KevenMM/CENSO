import { SchoolInfo, SchoolDataset } from '../types';
import { fixMojibakeDeep } from './csvParser';

// Helper to remove diacritics (accents) and convert to lowercase
function normalizeText(str: string): string {
  if (!str) return '';
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function isValidInepCode(val?: string): boolean {
  if (!val) return false;
  const norm = normalizeText(val);
  if (!norm || norm === 'nao informado' || norm === 'sem inep' || norm === '-' || norm === '--') return false;
  return val.replace(/\D/g, '').length >= 6;
}

function cleanMasterCell(val: unknown): string {
  if (val === undefined || val === null) return '';
  const s = String(val).replace(/^"+|"+$/g, '').trim();
  if (!s || s === '-' || s === '--' || s === 'null' || s === 'undefined') return '';
  return s;
}

export function isMasterReport(matrix: string[][]): boolean {
  if (!matrix || matrix.length === 0) return false;
  const sample = normalizeText(matrix.slice(0, 15).flat().join(' '));
  return (
    (sample.includes('codigo da escola') || sample.includes('cod_escola') || sample.includes('codigo escola')) &&
    (sample.includes('situacao de funcionamento') || sample.includes('situacao funcionamento') || sample.includes('situacao')) &&
    (sample.includes('forma de coleta') || sample.includes('dependencia administrativa') || sample.includes('orgao regional') || sample.includes('nome da escola') || sample.includes('escola'))
  );
}

export interface MasterReportParseResult {
  schools: SchoolInfo[];
  year: string;
  countActive: number;
  countPaused: number;
  countExtinct: number;
  totalImported: number;
}

export function parseMasterReport(
  matrix: string[][],
  existingSchools: SchoolInfo[] = []
): MasterReportParseResult {
  if (!matrix || matrix.length === 0) {
    return {
      schools: existingSchools,
      year: '2026',
      countActive: 0,
      countPaused: 0,
      countExtinct: 0,
      totalImported: 0,
    };
  }

  // Find header index by searching first 20 rows
  let headerIdx = -1;
  for (let i = 0; i < Math.min(20, matrix.length); i++) {
    const rowStr = normalizeText(matrix[i].join(' '));
    if (
      (rowStr.includes('codigo da escola') || rowStr.includes('codigo escola') || rowStr.includes('cod_escola')) &&
      (rowStr.includes('nome da escola') || rowStr.includes('nome escola') || rowStr.includes('situacao'))
    ) {
      headerIdx = i;
      break;
    }
  }

  if (headerIdx === -1) {
    // Fallback search for row containing "nome da escola" or "codigo da escola"
    for (let i = 0; i < Math.min(20, matrix.length); i++) {
      const rowStr = normalizeText(matrix[i].join(' '));
      if (rowStr.includes('codigo') || rowStr.includes('nome da escola') || rowStr.includes('inep')) {
        headerIdx = i;
        break;
      }
    }
  }

  if (headerIdx === -1) {
    headerIdx = 0;
  }

  const rawHeaders = matrix[headerIdx];
  const headersNorm = rawHeaders.map(h => normalizeText(h));
  const dataRows = matrix.slice(headerIdx + 1);

  const getCol = (kwList: string[]) => {
    const normKwList = kwList.map(kw => normalizeText(kw));
    return headersNorm.findIndex(h => normKwList.some(kw => h.includes(kw)));
  };

  let colDataRef = getCol(['data de referencia', 'data_referencia', 'data_ref', 'referencia']);
  let colUF = getCol(['uf']);
  let colOrgaoReg = getCol(['orgao regional', 'regional']);
  let colMunicipio = getCol(['municipio']);
  let colDepAdmin = getCol(['dependencia administrativa', 'dependencia']);
  let colCatPrivada = getCol(['categoria da escola privada', 'categoria privada']);
  let colCodInep = getCol(['codigo da escola', 'codigo escola', 'cod_escola', 'inep', 'cod escola']);
  let colNomeEscola = getCol(['nome da escola', 'nome escola', 'escola_nome', 'nome_escola']);
  let colTelefone = getCol(['telefone']);
  let colEmail = getCol(['e-mail', 'email']);
  let colEscolaNova = getCol(['escola nova']);
  let colEscolaIndigena = getCol(['escola indigena']);
  let colSituacao = getCol(['situacao de funcionamento', 'situacao funcionamento', 'situacao']);
  let colRegulamentacao = getCol(['regulamentacao']);
  let colLocalizacao = getCol(['localizacao']);
  let colLocDiferenciada = getCol(['localizacao diferenciada']);
  let colOrgaoVinc = getCol(['orgao a que a escola', 'orgao vinculado']);
  let colAlimentacao = getCol(['alimentacao escolar', 'alimentacao']);
  let colFechamento = getCol(['situacao de fechamento', 'fechamento']);
  let colFormaColeta = getCol(['forma de coleta', 'coleta']);
  let colBloqueada = getCol(['escola bloqueada']);
  let colGestor = getCol(['gestor escolar', 'gestor', 'diretor']);

  // Fallback if colNomeEscola was not matched by keyword
  if (colNomeEscola === -1) {
    colNomeEscola = headersNorm.findIndex(h => h.includes('escola') && !h.includes('codigo') && !h.includes('nova') && !h.includes('indigena') && !h.includes('bloqueada'));
  }

  // Value-based fallback detection for colCodInep (8-digit numbers)
  if (colCodInep === -1 && dataRows.length > 0) {
    const numCols = dataRows[0]?.length || 0;
    for (let c = 0; c < numCols; c++) {
      let match8Digits = 0;
      const sampleSize = Math.min(10, dataRows.length);
      for (let r = 0; r < sampleSize; r++) {
        const cell = dataRows[r]?.[c];
        const val = cell !== undefined && cell !== null ? String(cell).trim() : '';
        if (/^\d{8}$/.test(val)) match8Digits++;
      }
      if (match8Digits >= Math.min(3, sampleSize)) {
        colCodInep = c;
        break;
      }
    }
  }

  // Value-based fallback for colNomeEscola (contains school keywords)
  if (colNomeEscola === -1 && dataRows.length > 0) {
    const numCols = dataRows[0]?.length || 0;
    for (let c = 0; c < numCols; c++) {
      if (c === colCodInep) continue;
      let matchSchoolName = 0;
      const sampleSize = Math.min(10, dataRows.length);
      for (let r = 0; r < sampleSize; r++) {
        const cell = dataRows[r]?.[c];
        const val = cell !== undefined && cell !== null ? normalizeText(String(cell)) : '';
        if (
          val.includes('escola') ||
          val.includes('grupo') ||
          val.includes('creche') ||
          val.includes('colegio') ||
          val.includes('centro') ||
          val.includes('cmei')
        ) {
          matchSchoolName++;
        }
      }
      if (matchSchoolName >= 1) {
        colNomeEscola = c;
        break;
      }
    }
  }

  let detectedYear = '2026';
  const updatedSchoolsMap = new Map<string, SchoolInfo>();

  // Populate map keyed safely by stable school.id (never colliding schools lacking INEP or labeled 'Não informado')
  existingSchools.forEach(s => {
    if (s.id) {
      updatedSchoolsMap.set(s.id, JSON.parse(JSON.stringify(s)));
    }
  });

  let countActive = 0;
  let countPaused = 0;
  let countExtinct = 0;
  let totalImported = 0;

  dataRows.forEach((row) => {
    if (!row || !Array.isArray(row) || row.length < 3) return;
    const rowStr = row.map(c => (c !== undefined && c !== null ? String(c) : '')).join(' ').trim();
    if (!rowStr) return;
    const normRowStr = normalizeText(rowStr);
    if (normRowStr.startsWith('fonte:') || normRowStr.startsWith('emitido em')) return;

    const codInepRaw = colCodInep !== -1 ? cleanMasterCell(row[colCodInep]) : '';
    const codInep = isValidInepCode(codInepRaw) ? codInepRaw : '';
    const nomeEscola = colNomeEscola !== -1 ? cleanMasterCell(row[colNomeEscola]) : '';

    // Skip repeated column header rows
    if (
      normalizeText(nomeEscola) === 'nome da escola' ||
      normalizeText(codInepRaw) === 'codigo da escola'
    ) {
      return;
    }

    if (!codInep && !nomeEscola) return;

    totalImported++;

    // Extract reference year (supports DD/MM/YYYY and YYYY-MM-DD)
    if (colDataRef !== -1 && row[colDataRef] !== undefined && row[colDataRef] !== null) {
      const rawDate = cleanMasterCell(row[colDataRef]);
      const brMatch = rawDate.match(/\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/);
      const isoMatch = rawDate.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/);
      if (brMatch) {
        detectedYear = brMatch[3];
      } else if (isoMatch) {
        detectedYear = isoMatch[1];
      }
    }

    const situacao = (colSituacao !== -1 ? cleanMasterCell(row[colSituacao]) : '') || 'Em atividade';
    const lowerSit = normalizeText(situacao);
    if (lowerSit.includes('paralisad')) {
      countPaused++;
    } else if (lowerSit.includes('extint') || lowerSit.includes('fechad')) {
      countExtinct++;
    } else {
      countActive++;
    }

    // Match existing school safely ignoring placeholder INEPs
    let school: SchoolInfo | undefined;
    for (const s of updatedSchoolsMap.values()) {
      if (
        (codInep && isValidInepCode(s.codigoInep) && s.codigoInep.trim() === codInep) ||
        (s.nome && nomeEscola && normalizeText(s.nome) === normalizeText(nomeEscola))
      ) {
        school = s;
        break;
      }
    }

    const schoolId = school ? school.id : `escola_${codInep || Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

    const updatedSchool: SchoolInfo = {
      id: schoolId,
      codigoInep: codInep || school?.codigoInep || '',
      nome: nomeEscola || school?.nome || 'Escola sem nome',
      apelido: school?.apelido || '',
      municipio: (colMunicipio !== -1 ? cleanMasterCell(row[colMunicipio]) : '') || school?.municipio || 'Porto de Pedras',
      uf: (colUF !== -1 ? cleanMasterCell(row[colUF]) : '') || school?.uf || 'AL',
      telefone: (colTelefone !== -1 ? cleanMasterCell(row[colTelefone]) : '') || school?.telefone || 'Não foi informado',
      email: (colEmail !== -1 ? cleanMasterCell(row[colEmail]) : '') || school?.email || 'Não foi informado',
      situacaoFuncionamento: situacao || school?.situacaoFuncionamento || 'Em atividade',
      situacaoFechamento: (colFechamento !== -1 ? cleanMasterCell(row[colFechamento]) : '') || school?.situacaoFechamento || 'Aberta',
      gestorEscolar: (colGestor !== -1 ? cleanMasterCell(row[colGestor]) : '') || school?.gestorEscolar || '',
      ofereceAlimentacaoEscolar: (colAlimentacao !== -1 ? cleanMasterCell(row[colAlimentacao]) : '') || school?.ofereceAlimentacaoEscolar || '-',
      formaColeta: (colFormaColeta !== -1 ? cleanMasterCell(row[colFormaColeta]) : '') || school?.formaColeta || 'Não iniciou',
      escolaBloqueada: (colBloqueada !== -1 ? cleanMasterCell(row[colBloqueada]) : '') || school?.escolaBloqueada || 'Não',
      escolaNova: (colEscolaNova !== -1 ? cleanMasterCell(row[colEscolaNova]) : '') || school?.escolaNova || 'Não',
      escolaIndigena: (colEscolaIndigena !== -1 ? cleanMasterCell(row[colEscolaIndigena]) : '') || school?.escolaIndigena || 'Não',
      regulamentacao: (colRegulamentacao !== -1 ? cleanMasterCell(row[colRegulamentacao]) : '') || school?.regulamentacao || '-',
      localizacao: (colLocalizacao !== -1 ? cleanMasterCell(row[colLocalizacao]) : '') || school?.localizacao || 'Urbana',
      dependenciaAdministrativa: (colDepAdmin !== -1 ? cleanMasterCell(row[colDepAdmin]) : '') || school?.dependenciaAdministrativa || 'Municipal',
      categoriaEscolaPrivada: (colCatPrivada !== -1 ? cleanMasterCell(row[colCatPrivada]) : '') || school?.categoriaEscolaPrivada || '',
      orgaoRegional: (colOrgaoReg !== -1 ? cleanMasterCell(row[colOrgaoReg]) : '') || school?.orgaoRegional || '-',
      orgaoVinculado: (colOrgaoVinc !== -1 ? cleanMasterCell(row[colOrgaoVinc]) : '') || school?.orgaoVinculado || '-',
      desativadaMonitoramentoLocal: school?.desativadaMonitoramentoLocal || false,
      datasets: school ? { ...school.datasets } : {}
    };

    // Ensure dataset for detectedYear exists
    if (!updatedSchool.datasets[detectedYear]) {
      updatedSchool.datasets[detectedYear] = {
        year: detectedYear,
        students: [],
        studentEnrollmentsCount: 0,
        teachers: [],
        classes: [],
        aeeLinks: [],
        rawFilesCount: 0,
        lastUpdated: new Date().toISOString()
      };
    }

    updatedSchoolsMap.set(schoolId, updatedSchool);
  });

  // Clean up generic placeholders if we imported real schools with valid INEP codes
  const importedCountWithInep = Array.from(updatedSchoolsMap.values()).filter(s => isValidInepCode(s.codigoInep)).length;
  if (importedCountWithInep > 0) {
    for (const [key, s] of updatedSchoolsMap.entries()) {
      const hasAnyData = Object.values(s.datasets || {}).some(d => (d.students?.length || 0) > 0 || (d.teachers?.length || 0) > 0 || (d.classes?.length || 0) > 0);
      if (!isValidInepCode(s.codigoInep) && !hasAnyData) {
        updatedSchoolsMap.delete(key);
      }
    }
  }

  const finalSchools = fixMojibakeDeep(Array.from(updatedSchoolsMap.values()));

  return {
    schools: finalSchools,
    year: detectedYear,
    countActive,
    countPaused,
    countExtinct,
    totalImported,
  };
}

