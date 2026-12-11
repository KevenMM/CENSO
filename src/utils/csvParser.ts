import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { StudentRecord, TeacherRecord, ClassRecord, AEEVinculoRecord, SchoolDataset } from '../types';
import { getDeduplicatedTeachers } from './teacherSubjectUtils';

// Calculates age based on date string DD/MM/YYYY or YYYY-MM-DD
export function calculateAge(birthDateStr?: string): number | undefined {
  if (!birthDateStr || birthDateStr === '--' || birthDateStr === '-') return undefined;
  const trimmed = String(birthDateStr).trim();
  let day = NaN;
  let month = NaN;
  let year = NaN;

  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(trimmed)) {
    const parts = trimmed.split('-');
    year = parseInt(parts[0], 10);
    month = parseInt(parts[1], 10) - 1;
    day = parseInt(parts[2], 10);
  } else {
    const parts = trimmed.split('/');
    if (parts.length !== 3) return undefined;
    day = parseInt(parts[0], 10);
    month = parseInt(parts[1], 10) - 1;
    year = parseInt(parts[2], 10);
  }

  if (
    isNaN(day) ||
    isNaN(month) ||
    isNaN(year) ||
    day < 1 ||
    day > 31 ||
    month < 0 ||
    month > 11 ||
    year < 1900
  ) {
    return undefined;
  }

  const today = new Date();
  let age = today.getFullYear() - year;
  const m = today.getMonth() - month;
  if (m < 0 || (m === 0 && today.getDate() < day)) {
    age--;
  }
  return age >= 0 && age < 120 ? age : undefined;
}

export function normalizeSexo(rawVal?: string): string {
  if (!rawVal) return 'Não informado';
  const clean = String(rawVal).trim();
  if (!clean || clean === '--' || clean === '-' || clean === 'null' || clean === 'undefined') return 'Não informado';
  const lower = clean.toLowerCase();
  if (lower.includes('masc') || lower === 'm' || lower === '1' || lower.startsWith('1')) return 'Masculino';
  if (lower.includes('fem') || lower === 'f' || lower === '2' || lower.startsWith('2')) return 'Feminino';
  return clean;
}

export function normalizeCorRaca(val?: any): string {
  if (val === undefined || val === null) return 'Não declarada';
  const clean = String(val).replace(/^\uFEFF/, '').trim();
  if (!clean || clean === '--' || clean === '-' || clean === 'null' || clean === 'undefined') {
    return 'Não declarada';
  }

  // Normalize diacritics for robust matching
  const norm = clean
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

  if (
    norm.includes('nao declar') ||
    norm.includes('nao inform') ||
    norm.includes('sem inform') ||
    norm === '0' ||
    norm.startsWith('0 -') ||
    norm.startsWith('0-')
  ) {
    return 'Não declarada';
  }

  // Check explicit terms or INEP numeric codes (1=Branca, 2=Preta, 3=Parda, 4=Amarela, 5=Indígena, 6=Quilombola, 0=Não declarada)
  if (norm === '1' || norm.includes('branc') || norm.startsWith('1 -') || norm.startsWith('1-')) return 'Branca';
  if (norm === '2' || norm.includes('pret') || norm.includes('negr') || norm.startsWith('2 -') || norm.startsWith('2-')) return 'Preta';
  if (norm === '3' || norm.includes('pard') || norm.includes('mestic') || norm.startsWith('3 -') || norm.startsWith('3-')) return 'Parda';
  if (norm === '4' || norm.includes('amarel') || norm.includes('oriental') || norm.startsWith('4 -') || norm.startsWith('4-')) return 'Amarela';
  if (norm === '5' || norm.includes('indig') || norm.startsWith('5 -') || norm.startsWith('5-')) return 'Indígena';
  if (norm === '6' || norm.includes('quilomb') || norm.startsWith('6 -') || norm.startsWith('6-')) return 'Quilombola';

  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

export function findCorRacaColumn(headers: string[], dataRows?: string[][]): number {
  if (!headers || headers.length === 0) return -1;

  // Normalize all headers without diacritics (Array.from densifies any sparse array)
  const normHeaders = Array.from(headers, h => 
    (h || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
  );

  // Replace punctuation with spaces to safely handle "cor / raca", "raca_cor", etc.
  const cleanHeaders = normHeaders.map(h => h.replace(/[^a-z0-9]/g, ' '));

  const isExcluded = (h: string) => {
    const s = h || '';
    return (
      s.includes('coord') || s.includes('correio') || s.includes('ocorren') || 
      s.includes('corte') || s.includes('decorren') || s.includes('escola') || 
      s.includes('correcao') || s.includes('incorret') || s.includes('correspon') ||
      s.includes('corpo') || s.includes('corrente')
    );
  };

  // Step 1: Direct subphrase search on clean headers
  let idx = cleanHeaders.findIndex((ch, i) => {
    if (!ch || isExcluded(normHeaders[i])) return false;
    return (
      ch.includes('cor raca') ||
      ch.includes('raca cor') ||
      ch.includes('cor etnia') ||
      ch.includes('etnia cor') ||
      ch.includes('tp cor') ||
      ch.includes('cd cor') ||
      ch.includes('ds cor') ||
      ch.includes('no cor') ||
      ch.includes('desc cor') ||
      ch.includes('cor e raca') ||
      ch.includes('cor ou raca')
    );
  });

  // Step 2: Standalone or sub-word 'cor', 'raca', 'etnia', 'autodeclaração'
  if (idx === -1) {
    idx = cleanHeaders.findIndex((ch, i) => {
      if (!ch || isExcluded(normHeaders[i])) return false;
      const words = ch.split(/\s+/).filter(Boolean);
      return words.some(w => w === 'cor' || w === 'raca' || w === 'etnia' || w === 'autodeclaracao');
    });
  }

  // Step 3: Value-based fallback detection from sample data rows
  if (idx === -1 && dataRows && dataRows.length > 0) {
    const numCols = normHeaders.length;
    const raceValues = ['branc', 'pret', 'pard', 'amarel', 'indig', 'quilomb', 'declar', 'autodeclar', 'sem inform', 'nao inform'];
    for (let c = 0; c < numCols; c++) {
      if (isExcluded(normHeaders[c])) continue;
      let matchCount = 0;
      const sampleSize = Math.min(30, dataRows.length);
      for (let r = 0; r < sampleSize; r++) {
        if (!dataRows[r] || !dataRows[r][c]) continue;
        const cellVal = String(dataRows[r][c] || '')
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .trim();
        if (raceValues.some(v => cellVal.includes(v)) || ['0', '1', '2', '3', '4', '5', '6'].includes(cellVal)) {
          matchCount++;
        }
      }
      if (matchCount >= Math.min(2, sampleSize)) {
        idx = c;
        break;
      }
    }
  }

  return idx;
}

export function findTurmaColumn(headers: string[]): number {
  const denseHeaders = Array.from(headers || [], h => String(h || ''));
  let idx = denseHeaders.findIndex(h => h.includes('nome da turma') || h.includes('nome_turma') || h.includes('turma_nome') || h === 'turma');
  if (idx === -1) {
    idx = denseHeaders.findIndex(h => 
      h.includes('turma') && 
      !h.includes('código') && !h.includes('codigo') && 
      !h.includes('tipo') && !h.includes('atendimento') && 
      !h.includes('regime') && !h.includes('quantidade') && !h.includes('qtd')
    );
  }
  return idx;
}

// Determines class shift from schedule text, class name, or total workload
export function determineShift(
  diasHorarios?: string,
  nomeTurma?: string,
  cargaHorariaTotal?: string | number
): 'Matutino' | 'Vespertino' | 'Noturno' | 'Integral' | 'Outro' {
  const text = ((diasHorarios || '') + ' ' + (nomeTurma || '')).toLowerCase();

  // 1. First check explicit keywords for Integral in name or schedule text
  if (
    text.includes('integral') ||
    text.includes('tempo integral') ||
    text.includes('jornada ampliada') ||
    text.includes('jornada extensa') ||
    text.includes('mais educação') ||
    text.includes('mais educacao')
  ) {
    return 'Integral';
  }

  // 2. Check explicit workload parameter or text for >= 35h
  if (cargaHorariaTotal) {
    const parsed = parseHoursStr(String(cargaHorariaTotal));
    if (parsed && parsed >= 35) {
      return 'Integral';
    }
  }

  // 3. Parse all time slots in diasHorarios
  // Matches formats like "07:00 às 12:30", "07h30 as 17h", "07:00-12:30", etc.
  const timeMatches = Array.from(
    (diasHorarios || '').matchAll(/(\d{1,2})(?:[:h](\d{2}))?\s*(?:às|as|à|a|-|ate|até)\s*(\d{1,2})(?:[:h](\d{2}))?/gi)
  );

  let firstStartHour: number | null = null;
  let maxDailyDurationHours = 0;
  let totalWeeklyMinutes = 0;
  let validSlotsCount = 0;

  for (const match of timeMatches) {
    const h1 = parseInt(match[1], 10);
    const m1 = match[2] ? parseInt(match[2], 10) : 0;
    const h2 = parseInt(match[3], 10);
    const m2 = match[4] ? parseInt(match[4], 10) : 0;

    // Validate hour values (0-23) and minutes (0-59)
    if (h1 >= 0 && h1 <= 23 && h2 >= 0 && h2 <= 23 && m1 >= 0 && m1 <= 59 && m2 >= 0 && m2 <= 59) {
      const startMin = h1 * 60 + m1;
      const endMin = h2 * 60 + m2;

      if (endMin > startMin) {
        const startHour = startMin / 60;
        const durationHours = (endMin - startMin) / 60;

        if (firstStartHour === null) {
          firstStartHour = startHour;
        }

        if (durationHours > maxDailyDurationHours) {
          maxDailyDurationHours = durationHours;
        }

        totalWeeklyMinutes += (endMin - startMin);
        validSlotsCount++;
      }
    }
  }

  let estimatedWeeklyHours = totalWeeklyMinutes / 60;

  // If a single time slot is specified without explicit multi-day slots (e.g. "07:00 às 12:30" or "07:30 às 17:00"),
  // treat it as repeating across 5 weekdays
  if (validSlotsCount === 1) {
    estimatedWeeklyHours = maxDailyDurationHours * 5;
  }

  // 4. Full-Time (Integral) checks based on daily or weekly duration
  // If daily duration is >= 7 hours (e.g., 07:30 to 17:00 = 9.5h) OR weekly total >= 35 hours
  if (maxDailyDurationHours >= 7.0 || estimatedWeeklyHours >= 35) {
    return 'Integral';
  }

  // 5. Shift determination strictly based on Entry Time (Horário de Entrada)
  if (firstStartHour !== null) {
    // Morning: entry between 05:00 and 11:59 (e.g., 07:00, 07:30, 08:00, 11:00)
    if (firstStartHour >= 5.0 && firstStartHour < 12.0) {
      return 'Matutino';
    }
    // Afternoon: entry between 12:00 and 17:29 (e.g., 12:30, 13:00, 14:00)
    if (firstStartHour >= 12.0 && firstStartHour < 17.5) {
      return 'Vespertino';
    }
    // Night: entry >= 17:30 / 18:00
    if (firstStartHour >= 17.5) {
      return 'Noturno';
    }
  }

  // 6. Text keyword fallbacks if no numerical time slots were parsed
  if (
    text.includes('18:') || text.includes('19:') || text.includes('20:') || text.includes('18h') || text.includes('19h') || text.includes('20h') ||
    text.includes('eja') || text.includes('noite') || text.includes('noturno')
  ) {
    return 'Noturno';
  }

  if (
    text.includes('manhã') || text.includes('manha') || text.includes('matutino') || text.includes('mãnhã')
  ) {
    return 'Matutino';
  }

  if (
    text.includes('tarde') || text.includes('vespertino')
  ) {
    return 'Vespertino';
  }

  return 'Outro';
}

// Repair double-encoded UTF-8 / Mojibake Portuguese characters (e.g. "4Âº ANO", "EducaÃ§Ã£o FÃsica", "MÃºsica", "TerÃ§a- - 08:00 Ã s 16:00")
export function fixMojibake(text: string): string {
  if (!text) return '';
  let s = String(text);

  // Fast exit if string contains no potential mojibake marker characters (Â, Ã, â)
  if (!/[\u00C2\u00C3\u00E2]/.test(s)) return s;

  // Multi-pass replacement to handle multi-level double/triple encoding
  for (let pass = 0; pass < 3; pass++) {
    const prev = s;

    // 1. Triple/double encoded multi-character patterns (longest sequences first to avoid prefix clobbering)
    s = s
      .replace(/ÃƒÂ§/g, 'ç')
      .replace(/ÃƒÂ‡/g, 'Ç')
      .replace(/ÃƒÂ£/g, 'ã')
      .replace(/ÃƒÂ¡/g, 'á')
      .replace(/ÃƒÂ©/g, 'é')
      .replace(/ÃƒÂª/g, 'ê')
      .replace(/ÃƒÂ­/g, 'í')
      .replace(/ÃƒÂ³/g, 'ó')
      .replace(/ÃƒÂ´/g, 'ô')
      .replace(/ÃƒÂµ/g, 'õ')
      .replace(/ÃƒÂº/g, 'ú')
      .replace(/ÃƒÂ¢/g, 'â')
      .replace(/ÃƒÂ\u00a0/g, 'à')
      .replace(/ÃƒÂ(?=\s|$)/g, 'à')
      .replace(/Ã‚Âº/g, 'º')
      .replace(/Ã‚Âª/g, 'ª')
      .replace(/Ã‚Â°/g, '°');

    // 2. Comprehensive explicit replacements for Portuguese Mojibake
    s = s
      // Ordinals & Symbols
      .replace(/Âº/g, 'º')
      .replace(/Âª/g, 'ª')
      .replace(/Â°/g, '°')
      // C com cedilha
      .replace(/Ã§/g, 'ç')
      .replace(/Ã‡/g, 'Ç')
      // A com til / agudo / crase / circunflexo
      .replace(/Ã£/g, 'ã')
      .replace(/Ã\u0083/g, 'Ã')
      .replace(/Ã¡/g, 'á')
      .replace(/Ã\u0081/g, 'Á')
      .replace(/Ã¢/g, 'â')
      .replace(/Ã\u0082/g, 'Â')
      .replace(/Ã\u00a0/g, 'à')
      .replace(/Ã\u0080/g, 'À')
      // Standalone "Ã s" -> "às", "Ã " -> "à " (anchored so words ending in Ã like "TUPÃ " are preserved)
      .replace(/(^|[\s(-])Ã\s+s\b/gi, '$1às')
      .replace(/(^|[\s(-])Ã\u00a0s\b/gi, '$1às')
      .replace(/(^|[\s(-])Ã\s+/g, '$1à ')
      // E com agudo / circunflexo
      .replace(/Ã©/g, 'é')
      .replace(/Ã‰/g, 'É')
      .replace(/Ãª/g, 'ê')
      .replace(/Ã\u008a/g, 'Ê')
      // I com agudo
      .replace(/Ã\u00ad/g, 'í')
      .replace(/Ã­/g, 'í')
      .replace(/Ã\u00cd/g, 'Í')
      // O com agudo / circunflexo / til
      .replace(/Ã³/g, 'ó')
      .replace(/Ã\u0093/g, 'Ó')
      .replace(/Ã´/g, 'ô')
      .replace(/Ã\u0094/g, 'Ô')
      .replace(/Ãµ/g, 'õ')
      .replace(/Ã\u0095/g, 'Õ')
      // U com agudo
      .replace(/Ãº/g, 'ú')
      .replace(/Ã\u009a/g, 'Ú')
      // Standalone or stray Â before space/letter/dash
      .replace(/Â\s+/g, ' ')
      .replace(/Â-/g, '-')
      // Quotes and dashes
      .replace(/â€“/g, '–')
      .replace(/â€”/g, '—')
      .replace(/â€œ/g, '“')
      .replace(/â€/g, '”');

    if (s === prev) break;
  }

  return s;
}

// Recursively applies fixMojibake to all string properties of an object/array
export function fixMojibakeDeep<T>(obj: T): T {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj === 'string') {
    return fixMojibake(obj) as unknown as T;
  }
  if (Array.isArray(obj)) {
    return obj.map(item => fixMojibakeDeep(item)) as unknown as T;
  }
  if (typeof obj === 'object') {
    const copy: any = {};
    for (const key of Object.keys(obj)) {
      if (key === 'rawFiles' || key === 'matrix') {
        copy[key] = (obj as any)[key];
      } else {
        copy[key] = fixMojibakeDeep((obj as any)[key]);
      }
    }
    return copy as T;
  }
  return obj;
}

// Clean string
function cleanStr(val: any): string {
  if (val === undefined || val === null) return '';
  let s = String(val).replace(/^\uFEFF/, '').trim();
  s = s.replace(/[\r\n]+/g, ' ').trim();
  // Strip outer quotes if whole string is quoted
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    s = s.substring(1, s.length - 1).trim();
  }
  if (s === '--' || s === '-' || s === 'null' || s === 'undefined') return '';
  s = fixMojibake(s);
  // Repair corrupted ordinal symbol (U+FFFD replacement char between 1-9 and ano/serie)
  s = s.replace(/\b([1-9])\uFFFD(?=\s*(?:ano|s[ée]rie)\b)/gi, '$1º');
  return s;
}

// Parse Raw Text string (for pre-loaded sample files or file reading)
export function parseCSVTextToMatrix(text: string): string[][] {
  if (!text) return [];

  // Remove UTF-8 BOM if present
  const cleanText = text.replace(/^\uFEFF/, '');

  // Detect delimiter based on character frequencies
  const lines = cleanText.split(/\r?\n/).filter(line => line.trim().length > 0);
  if (lines.length === 0) return [];

  const sample = lines.slice(0, 15).join('\n');
  const countSemicolons = (sample.match(/;/g) || []).length;
  const countCommas = (sample.match(/,/g) || []).length;
  const countTabs = (sample.match(/\t/g) || []).length;

  let delimiter = ',';
  if (countSemicolons >= countCommas && countSemicolons >= countTabs && countSemicolons > 0) {
    delimiter = ';';
  } else if (countTabs >= countCommas && countTabs > countSemicolons) {
    delimiter = '\t';
  }

  const parsed = Papa.parse<string[]>(cleanText, {
    delimiter,
    skipEmptyLines: 'greedy'
  });

  let matrix = parsed.data.map(row => (Array.isArray(row) ? Array.from(row, cell => cleanStr(cell)) : []));

  // Fallback safeguard: if rows were not split (row.length === 1) but contain semicolons
  matrix = matrix.map(row => {
    if (row.length === 1 && (row[0] || '').includes(';')) {
      return row[0].split(';').map(c => cleanStr(c));
    }
    return row;
  });

  return matrix;
}

// Convert uploaded file to string lines or parsed rows
export async function parseFileToMatrix(file: File): Promise<string[][]> {
  const extension = file.name.split('.').pop()?.toLowerCase();

  if (extension === 'xlsx' || extension === 'xls') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const data = new Uint8Array(e.target?.result as ArrayBuffer);
          const workbook = XLSX.read(data, { type: 'array' });
          const firstSheetName = workbook.SheetNames[0];
          const worksheet = workbook.Sheets[firstSheetName];
          const json = XLSX.utils.sheet_to_json<any[]>(worksheet, { header: 1, defval: '' });
          resolve((json || []).map(row => (Array.isArray(row) ? Array.from(row, cell => cleanStr(cell)) : [])));
        } catch (err) {
          reject(err);
        }
      };
      reader.onerror = reject;
      reader.readAsArrayBuffer(file);
    });
  } else {
    // CSV/Text reading with automatic BOM/encoding (UTF-16LE/BE, UTF-8, Windows-1252) & delimiter detection
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let text = '';

    if (bytes.length >= 2 && bytes[0] === 0xFF && bytes[1] === 0xFE) {
      text = new TextDecoder('utf-16le').decode(buffer);
    } else if (bytes.length >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) {
      try {
        text = new TextDecoder('utf-16be').decode(buffer);
      } catch {
        text = new TextDecoder('utf-8').decode(buffer);
      }
    } else {
      text = new TextDecoder('utf-8').decode(buffer);
      // If UTF-8 decoding contains Unicode replacement character, re-decode as Windows-1252
      if (text.includes('\uFFFD')) {
        try {
          text = new TextDecoder('windows-1252').decode(buffer);
        } catch {
          // Fallback to text as-is
        }
      }
    }
    return parseCSVTextToMatrix(text);
  }
}

// Helper to parse workload hours from string (e.g., '35:00', '40:00', '35')

function cleanupTurmaString(turma: string) {
  if (!turma) return '';
  
  // Remove trailing stages
  let clean = turma
    .replace(/(?:,\s*|\s+)(?:Educação\s+Anos\s+Iniciais|Educação\s+Anos\s+Finais|Anos\s+Iniciais|Anos\s+Finais|Ensino\s+Fundamental|Educação\s+Infantil|Educação\s+Especial)/gi, '')
    .replace(/(?:,\s*|\s+)Educação$/gi, '')
    .replace(/,\s*Educação\s*,/gi, ',')
    .replace(/,\s*$/g, '')
    .trim();

  // If there are commas that are NOT part of multi-grade lists (like "1º, 2º E 5º ANO"),
  // it's almost always a concatenated list of subjects/components or stages.
  if (clean.includes(',') && !/\b[1-9]\s*(?:º|°|ª)?\s*,\s*[1-9]/.test(clean)) {
    clean = clean.split(',')[0].trim();
  }

  // Remove any remaining trailing Etapas that might not have been comma-separated
  // E.g. "EJA ROBERTA EJA" -> "EJA ROBERTA" if EJA is at the end.
  // Actually, let's keep it simple.

  return clean;
}

export function parseHoursStr(val?: string): number | undefined {
  if (!val) return undefined;
  const s = val.trim().toLowerCase();
  if (s === '--' || s === '-' || s === '') return undefined;
  const hmMatch = s.match(/^(\d+(?:[.,]\d+)?)\s*(?:h|:)\s*(\d{1,2})?/);
  if (hmMatch) {
    const h = parseFloat(hmMatch[1].replace(',', '.'));
    const m = hmMatch[2] ? parseFloat(hmMatch[2]) : 0;
    if (!isNaN(h)) return h + (m > 0 && m < 60 ? m / 60 : 0);
  }
  const n = parseFloat(s.replace(',', '.'));
  return !isNaN(n) ? n : undefined;
}

// Identifies the type of report based on file contents/headers
export type FileReportType = 'alunos' | 'profissionais' | 'turmas' | 'vinculos_aee' | 'jornada_escolar' | 'desconhecido';

export function detectReportType(rows: string[][], fileName?: string): FileReportType {
  const sample = (rows || [])
    .slice(0, 15)
    .flatMap(r => (Array.isArray(r) ? Array.from(r, c => fixMojibake(String(c || ''))) : []))
    .map(c => (c || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''))
    .join(' ');

  const fn = (fileName || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (fn.includes('jornada')) return 'jornada_escolar';
  if (fn.includes('relacaoprofissional') || fn.includes('profissional') || fn.includes('docente') || fn.includes('professor')) return 'profissionais';
  if (fn.includes('relacaoaluno')) return 'alunos';
  if (fn.includes('relacaoturma')) return 'turmas';
  // If filename mentions aluno AND turma (e.g. "alunos_por_turma.xlsx"), check matrix columns before assuming 'turmas'
  if (fn.includes('aluno') && !fn.includes('turma')) return 'alunos';
  if (fn.includes('turma') && !fn.includes('aluno')) return 'turmas';
  if (fn.includes('aee') || fn.includes('vinculo')) return 'vinculos_aee';

  if (sample.includes('total de horas dos vinculos') || sample.includes('jornada escolar') || sample.includes('vinculo(s) do(a) aluno(a)')) {
    return 'jornada_escolar';
  }
  if (sample.includes('quantidade de alunos') || sample.includes('mediacao didatico-pedagogica') || sample.includes('etapa agregada') || sample.includes('relacaoturma')) {
    return 'turmas';
  }
  if ((sample.includes('dados cadastrais') && sample.includes('regime')) || sample.includes('leciona') || (sample.includes('profissionais') && !sample.includes('quantidade de profissionais')) || sample.includes('docente') || sample.includes('professor') || sample.includes('relacaoprofissional')) {
    return 'profissionais';
  }
  if (sample.includes('vinculo na escola') && sample.includes('vinculo(s) adicional(is)')) {
    return 'vinculos_aee';
  }
  if (
    sample.includes('codigo da matricula') ||
    sample.includes('localizacao/zona') ||
    sample.includes('transporte escolar') ||
    sample.includes('recursos para o uso do(a) aluno(a)') ||
    sample.includes('nome do aluno') ||
    sample.includes('nome do estudante') ||
    sample.includes('aluno') ||
    sample.includes('estudante') ||
    sample.includes('cor/raca') ||
    sample.includes('raca/cor') ||
    sample.includes('dt_nasc') ||
    sample.includes('data de nascimento')
  ) {
    return 'alunos';
  }

  if (fn.includes('aluno')) return 'alunos';
  if (fn.includes('turma')) return 'turmas';

  return 'desconhecido';
}

// Main parser function that takes raw matrix rows and extracts structured records
export function processRawData(filesData: { type: FileReportType; matrix: string[][] }[]): SchoolDataset {
  let rawStudents: Partial<StudentRecord>[] = [];
  let teachers: TeacherRecord[] = [];
  let classes: ClassRecord[] = [];
  let aeeLinks: AEEVinculoRecord[] = [];
  let rawFilesCount = filesData.length;

  for (const item of filesData) {
    let { type, matrix } = item;
    if (!matrix || matrix.length === 0) continue;

    // Fallback detection if unknown
    if (type === 'desconhecido') {
      type = detectReportType(matrix, 'fallback');
      if (type === 'desconhecido') {
        const rowStr = matrix
          .slice(0, 15)
          .flatMap(r => (Array.isArray(r) ? Array.from(r, c => String(c || '')) : []))
          .map(c => (c || '').toLowerCase())
          .join(' ');
        if (rowStr.includes('nome') && (rowStr.includes('aluno') || rowStr.includes('estudante') || rowStr.includes('nasc') || rowStr.includes('turma') || rowStr.includes('cpf'))) {
          type = 'alunos';
        }
      }
    }

    // Find the primary header row by scoring rows in the first 25 rows
    let bestHeaderIdx = 0;
    let maxHeaderScore = -1;

    const tableKeywords = [
      'nome', 'sexo', 'gênero', 'genero', 'nascimento', 'cpf',
      'identificação', 'identificacao', 'inep', 'matrícula', 'matricula',
      'turma', 'etapa', 'transporte', 'zona', 'deficiência', 'deficiencia',
      'aee', 'situação', 'situacao', 'função', 'funcao', 'componentes',
      'ordem', 'raça', 'raca', 'cor', 'escola', 'professores', 'docente'
    ];

    for (let i = 0; i < Math.min(25, matrix.length); i++) {
      const rawRow = matrix[i];
      if (!rawRow || !Array.isArray(rawRow)) continue;
      const row = Array.from(rawRow, c => cleanStr(c));
      const nonEmpty = row.filter(c => c.length > 0);
      if (nonEmpty.length < 2) continue; // Skip title headers with 0 or 1 cell

      const lineStr = row.map(c => c.toLowerCase()).join(' ');

      let score = 0;
      tableKeywords.forEach(kw => {
        if (lineStr.includes(kw)) score++;
      });

      if (lineStr.includes('nome do aluno') || lineStr.includes('nome do estudante')) score += 5;
      if (lineStr.includes('nome do profissional') || lineStr.includes('nome do docente')) score += 5;
      if (lineStr.includes('identificação única') || lineStr.includes('código da turma')) score += 4;
      if (lineStr.includes('data de nascimento') || lineStr.includes('transporte escolar')) score += 4;

      if (score > maxHeaderScore) {
        maxHeaderScore = score;
        bestHeaderIdx = i;
      }
    }

    const headerIdx = bestHeaderIdx;
    const rawHeaderRow = Array.isArray(matrix[headerIdx]) ? matrix[headerIdx] : [];
    const prevRow = headerIdx > 0 && Array.isArray(matrix[headerIdx - 1]) ? matrix[headerIdx - 1] : [];
    const nextRow = headerIdx + 1 < matrix.length && Array.isArray(matrix[headerIdx + 1]) ? matrix[headerIdx + 1] : [];

    // Check if nextRow is a merged subheader row (no dates/CPFs/gender data, contains header continuation keywords)
    const nextRowText = nextRow.map(c => cleanStr(c).toLowerCase()).join(' ');
    const nextRowLooksLikeData =
      /\d{2}\/\d{2}\/\d{4}/.test(nextRowText) ||
      /\d{3}\.\d{3}\.\d{3}-\d{2}/.test(nextRowText) ||
      /\b(?:masculino|feminino)\b/.test(nextRowText);
    const nextRowIsSubheader =
      nextRow.length > 0 &&
      !nextRowLooksLikeData &&
      (nextRowText.includes('para turmas') ||
        nextRowText.includes('tipo multi') ||
        nextRowText.includes('vínculo') ||
        nextRowText.includes('vinculo') ||
        nextRowText.includes('adicional') ||
        nextRowText.includes('etapa de') ||
        nextRowText.includes('multi'));

    const totalHeaderCols = Math.max(rawHeaderRow.length, prevRow.length, nextRowIsSubheader ? nextRow.length : 0);
    const prevRowText = prevRow.map(c => cleanStr(c).toLowerCase()).join(' ');
    const prevRowIsTitleBanner =
      prevRow.filter(c => cleanStr(c).length > 0).length <= 1 ||
      prevRowText.includes('educacenso') ||
      prevRowText.includes('secretaria') ||
      prevRowText.includes('ministério') ||
      prevRowText.includes('ministerio') ||
      prevRowText.includes('relatório') ||
      prevRowText.includes('relatorio');

    const headers: string[] = Array.from({ length: totalHeaderCols }, (_, colIdx) => {
      const mainCell = cleanStr(rawHeaderRow[colIdx]).toLowerCase();
      const prevCell = !prevRowIsTitleBanner ? cleanStr(prevRow[colIdx]).toLowerCase() : '';
      const subCell = nextRowIsSubheader ? cleanStr(nextRow[colIdx]).toLowerCase() : '';

      const parts: string[] = [];
      if (prevCell) parts.push(prevCell);
      if (mainCell && !parts.some(p => p.includes(mainCell))) {
        parts.push(mainCell);
      }
      if (subCell && !parts.some(p => p.includes(subCell))) {
        parts.push(subCell);
      }
      return parts.join(' ').trim();
    });

    const dataStartIdx = nextRowIsSubheader ? headerIdx + 2 : headerIdx + 1;
    const dataRows = matrix
      .slice(dataStartIdx)
      .filter(r => Array.isArray(r))
      .map(r => Array.from(r, c => cleanStr(c)));

    if (type === 'alunos' || type === 'jornada_escolar') {
      // Find col indices
      let transpCol = headers.findIndex(h =>
        (h.includes('transporte escolar') || h.includes('utiliza transporte') || h.includes('usa transporte') || h.includes('usufrui transporte') || h.includes('transp_escolar') || h === 'transporte' || (h.includes('transporte') && h.includes('sim'))) &&
        !h.includes('veículo') && !h.includes('veiculo') && !h.includes('poder público') && !h.includes('poder publico') && !h.includes('tipo de') && !h.includes('tipo veiculo')
      );
      if (transpCol === -1) {
        transpCol = headers.findIndex(h =>
          h.includes('transporte') &&
          !h.includes('veículo') && !h.includes('veiculo') && !h.includes('poder') && !h.includes('tipo')
        );
      }
      if (transpCol === -1) {
        transpCol = headers.findIndex(h =>
          (h.includes('transp') || h.includes('utiliza') || h.includes('usufrui')) &&
          !h.includes('veíc') && !h.includes('poder') && !h.includes('tipo')
        );
      }

      const col = {
        ordem: headers.findIndex(h => h.includes('ordem') || h.includes('nº') || h.includes('n°') || h.includes('seq')),
        identificacao: headers.findIndex(h => h.includes('identificação') || h.includes('identificacao') || h.includes('id_aluno') || h.includes('cod_aluno') || h.includes('inep') || h.includes('id censo') || h.includes('código do aluno') || h.includes('codigo do aluno') || h.includes('id aluno')),
        nome: (() => {
          const isExcludedNomeCol = (h: string) =>
            h.includes('turma') || h.includes('mãe') || h.includes('mae') || h.includes('pai') ||
            h.includes('escola') || h.includes('município') || h.includes('municipio') ||
            h.includes('vínculo') || h.includes('vinculo') || h.includes('etapa') ||
            h.includes('cpf') || h.includes('código') || h.includes('codigo') ||
            h.includes('identifica') || h.includes('recurso') || h.includes('nasc') ||
            h.includes('sexo') || h.includes('cor') || h.includes('raça') || h.includes('raca') ||
            h.includes('zona') || h.includes('transporte') || h.includes('defic');
          const primaryIdx = headers.findIndex(h => h.includes('nome') && !isExcludedNomeCol(h));
          if (primaryIdx !== -1) return primaryIdx;
          return headers.findIndex(h => (h.includes('aluno') || h.includes('estudante')) && !isExcludedNomeCol(h));
        })(),
        nascimento: headers.findIndex(h => h.includes('nascimento') || h.includes('dt_nasc') || h.includes('data_nasc')),
        cpf: headers.findIndex(h => (h.includes('cpf') || h.includes('c.p.f') || h.includes('num_cpf') || h.includes('nr_cpf') || h.includes('documento')) && !h.includes('mãe') && !h.includes('mae') && !h.includes('pai')),
        nacionalidade: headers.findIndex(h => h.includes('nacionalidade')),
        municipioNasc: headers.findIndex(h => h.includes('município') || h.includes('municipio')),
        corRaca: findCorRacaColumn(headers, dataRows),
        povoIndigena: headers.findIndex(h => h.includes('indígena') || h.includes('indigena')),
        sexo: headers.findIndex(h => (h.includes('sexo') || h.includes('gênero') || h.includes('genero') || h.includes('tp_sexo')) && !h.includes('mãe') && !h.includes('mae') && !h.includes('pai')),
        deficiencia: headers.findIndex(h => h.includes('deficiência') || h.includes('deficiencia')),
        transtornos: headers.findIndex(h => (h.includes('transtorno') && !h.includes('deficiência') && !h.includes('deficiencia')) || h.includes('impacta')),
        recursosSaeb: headers.findIndex(h => h.includes('recursos') || h.includes('saeb')),
        zona: headers.findIndex(h => (h.includes('zona de residência') || h.includes('localização/zona') || h.includes('zona residencia') || h.includes('localizacao/zona') || h.includes('zona') || h.includes('residência') || h.includes('residencia') || h.includes('localização') || h.includes('localizacao')) && !h.includes('diferenciada')),
        localizacaoDiferenciada: headers.findIndex(h => h.includes('diferenciada')),
        codMatricula: headers.findIndex(h => h.includes('matrícula') || h.includes('matricula')),
        codTurma: headers.findIndex(h => h.includes('código da turma') || h.includes('codigo da turma') || h.includes('cod_turma') || h.includes('cod turma')),
        nomeTurma: findTurmaColumn(headers),
        nomeTurmaAdicional: headers.findIndex((h, idx) => (h.includes('nome da turma') || h.includes('nome_turma') || h === 'turma') && idx > findTurmaColumn(headers)),
        codTurmaAdicional: headers.findIndex((h, idx) => (h.includes('código da turma') || h.includes('codigo da turma')) && idx > headers.findIndex(x => x.includes('código da turma') || x.includes('codigo da turma'))),
        etapaAdicional: headers.findIndex((h, idx) => h.includes('etapa de ensino') && idx > headers.findIndex(x => x.includes('etapa de ensino'))),
        etapa: headers.findIndex(h => h.includes('etapa de ensino') || (h.includes('etapa') && !h.includes('agregada') && !h.includes('vínculo') && !h.includes('vinculo'))),
        etapaVinculoMultiCol: headers.findIndex(h =>
          h.includes('etapa de vínculo') ||
          h.includes('etapa de vinculo') ||
          h.includes('etapa vinculo') ||
          h.includes('etapa do vínculo') ||
          h.includes('etapa do vinculo') ||
          h.includes('turmas do tipo multi') ||
          h.includes('tipo multi') ||
          h.includes('vínculo do(a) aluno') ||
          h.includes('vinculo do(a) aluno') ||
          h.includes('etapa do(a) aluno') ||
          h.includes('etapa do aluno')
        ),
        allEtapaCols: headers
          .map((h, idx) =>
            (h.includes('etapa') || h.includes('vínculo') || h.includes('vinculo') || h.includes('tipo multi') || h.includes('para turmas')) &&
            !h.includes('agregada')
              ? idx
              : -1
          )
          .filter(idx => idx !== -1),
        tipoAEE: headers.findIndex(h => h.includes('atendimento educacional especializado') || h.includes('tipo de aee') || h.includes('tipo aee') || h.includes('aee')),
        regimeHosp: headers.findIndex(h => h.includes('hospitalar') || h.includes('domiciliar')),
        transporte: transpCol,
        poderPublico: headers.findIndex(h => h.includes('poder público') || h.includes('poder publico') || h.includes('responsável pelo transporte') || h.includes('responsavel pelo transporte')),
        tipoVeiculo: headers.findIndex(h => h.includes('tipo de veículo') || h.includes('tipo de veiculo') || h.includes('veículo') || h.includes('veiculo')),
        totalHoras: headers.findIndex(h => h.includes('total de horas') || h.includes('horas dos vínculos') || h.includes('jornada') || h.includes('carga horária'))
      };

      // Smart value-based fallback for Etapa de Vínculo (Multi) column if header wasn't matched OR matched an empty merged cell
      if (dataRows.length > 0) {
        const specificGradeRegex = /\b([1-9]\s*(?:º|°|ª|o|a)?\s*(?:ano|s[ée]rie)|pr[ée]-?escola|creche|educa[çc][ãa]o infantil|eja)\b/i;
        const multiRangeTurmaRegex = /\b[1-9]\s*(?:º|°|ª|o|a)?\s*(?:ao|a|e|,|\/|-)\s*[1-9]\b/i;
        const isMultiCandidateRow = (rowEt: string, rowTurma: string) =>
          rowEt.includes('multi') ||
          rowEt.includes('fluxo') ||
          rowEt.includes('unificad') ||
          rowTurma.includes('multi') ||
          multiRangeTurmaRegex.test(rowTurma);

        let currentMultiColHits = 0;
        if (col.etapaVinculoMultiCol !== -1) {
          for (let r = 0; r < dataRows.length; r++) {
            const rowEt = col.etapa !== -1 ? cleanStr(dataRows[r]?.[col.etapa]).toLowerCase() : '';
            const rowTurma = col.nomeTurma !== -1 ? cleanStr(dataRows[r]?.[col.nomeTurma]).toLowerCase() : '';
            if (!isMultiCandidateRow(rowEt, rowTurma)) continue;
            const val = cleanStr(dataRows[r]?.[col.etapaVinculoMultiCol]);
            if (val && !val.toLowerCase().includes('nao se aplica') && !val.toLowerCase().includes('não se aplica') && specificGradeRegex.test(val)) {
              currentMultiColHits++;
            }
          }
        }

        if (col.etapaVinculoMultiCol === -1 || currentMultiColHits === 0) {
          const excludedCols = new Set([
            col.ordem, col.identificacao, col.nome, col.nascimento, col.cpf,
            col.nomeTurma, col.etapa, col.codTurma, col.codMatricula
          ].filter(idx => idx !== -1));
          const maxCols = Math.max(headers.length, ...dataRows.slice(0, 30).map(r => r.length));

          let bestCol = -1;
          let bestMatches = 0;
          for (let c = 0; c < maxCols; c++) {
            if (excludedCols.has(c)) continue;
            let matchesOnMultiRows = 0;
            for (let r = 0; r < dataRows.length; r++) {
              const rowEt = col.etapa !== -1 ? cleanStr(dataRows[r]?.[col.etapa]).toLowerCase() : '';
              const rowTurma = col.nomeTurma !== -1 ? cleanStr(dataRows[r]?.[col.nomeTurma]).toLowerCase() : '';
              if (!isMultiCandidateRow(rowEt, rowTurma)) continue;
              const val = cleanStr(dataRows[r]?.[c]);
              if (val && !val.toLowerCase().includes('nao se aplica') && !val.toLowerCase().includes('não se aplica') && specificGradeRegex.test(val)) {
                matchesOnMultiRows++;
              }
            }
            if (matchesOnMultiRows > bestMatches) {
              bestMatches = matchesOnMultiRows;
              bestCol = c;
            }
          }
          if (bestCol !== -1 && bestMatches >= 1) {
            col.etapaVinculoMultiCol = bestCol;
          }
        }
      }

      // Automatic value-based fallback detection for CPF column if not found by header
      if (col.cpf === -1 && dataRows.length > 0) {
        const numCols = dataRows[0]?.length || 0;
        for (let c = 0; c < numCols; c++) {
          if (c === col.nome || c === col.nascimento) continue;
          let matchCount = 0;
          const sampleSize = Math.min(20, dataRows.length);
          for (let r = 0; r < sampleSize; r++) {
            const cellVal = cleanStr(dataRows[r]?.[c] || '');
            const digitsOnly = cellVal.replace(/\D/g, '');
            if (digitsOnly.length === 11) matchCount++;
          }
          if (matchCount >= 1) {
            col.cpf = c;
            break;
          }
        }
      }

      // Automatic value-based fallback detection for Identificação Única (ID INEP) column
      if (col.identificacao === -1 && dataRows.length > 0) {
        const numCols = dataRows[0]?.length || 0;
        for (let c = 0; c < numCols; c++) {
          if (c === col.nome || c === col.nascimento || c === col.cpf) continue;
          let matchCount = 0;
          const sampleSize = Math.min(20, dataRows.length);
          for (let r = 0; r < sampleSize; r++) {
            const cellVal = cleanStr(dataRows[r]?.[c] || '');
            const digitsOnly = cellVal.replace(/\D/g, '');
            if (digitsOnly.length === 12) matchCount++;
          }
          if (matchCount >= 1) {
            col.identificacao = c;
            break;
          }
        }
      }

      const isIgnoredNonDataRow = (keyCell: string, expectedHeaderWords: string[]) => {
        const low = keyCell.toLowerCase().trim();
        if (!low) return true;
        if (
          low.startsWith('fonte:') ||
          low.startsWith('emitido em') ||
          low.startsWith('total de ') ||
          low.startsWith('filtros') ||
          low.startsWith('usuário:') ||
          low.startsWith('usuario:')
        ) {
          return true;
        }
        return expectedHeaderWords.includes(low);
      };

      dataRows.forEach((row, idx) => {
        const nome = col.nome !== -1 ? cleanStr(row[col.nome]) : '';
        if (isIgnoredNonDataRow(nome, ['nome', 'nome do aluno', 'nome do(a) aluno(a)', 'nome do estudante', 'nome completo'])) return;

        const defRaw = col.deficiencia !== -1 ? cleanStr(row[col.deficiencia]) : '';
        const defsArr = defRaw ? defRaw.split('|').map(s => s.trim()).filter(Boolean) : [];

        const transtRaw = col.transtornos !== -1 ? cleanStr(row[col.transtornos]) : '';
        const transtArr = transtRaw ? transtRaw.split('|').map(s => s.trim()).filter(Boolean) : [];

        const saebRaw = col.recursosSaeb !== -1 ? cleanStr(row[col.recursosSaeb]) : '';
        const saebArr = saebRaw ? saebRaw.split('|').map(s => s.trim()).filter(Boolean) : [];

        const dob = col.nascimento !== -1 ? cleanStr(row[col.nascimento]) : '';
        const age = calculateAge(dob);

        const transpStr = col.transporte !== -1 ? cleanStr(row[col.transporte]) : '';
        const poderPubStr = col.poderPublico !== -1 ? cleanStr(row[col.poderPublico]) : '';
        const veicStr = col.tipoVeiculo !== -1 ? cleanStr(row[col.tipoVeiculo]) : '';

        const lowerTransp = transpStr.toLowerCase();
        let isTransported = false;

        const isNegated = lowerTransp === 'não' || lowerTransp === 'nao' || lowerTransp === 'n' || lowerTransp === '0' || lowerTransp === 'false' ||
          lowerTransp.startsWith('não') || lowerTransp.startsWith('nao') || lowerTransp.includes('não utiliza') || lowerTransp.includes('nao utiliza') ||
          lowerTransp.includes('não usufrui') || lowerTransp.includes('nao usufrui');

        if (lowerTransp === 'sim' || lowerTransp === 's' || lowerTransp === '1' || lowerTransp === 'true' ||
            lowerTransp.startsWith('sim') || lowerTransp.includes('usufrui') || lowerTransp.includes('utiliza') ||
            lowerTransp.includes('público') || lowerTransp.includes('publico') ||
            lowerTransp.includes('rodoviár') || lowerTransp.includes('rodoviar') ||
            lowerTransp.includes('aquaviár') || lowerTransp.includes('aquaviar') ||
            lowerTransp.includes('urbano') || lowerTransp.includes('rural') ||
            lowerTransp.includes('ônibus') || lowerTransp.includes('onibus') ||
            lowerTransp.includes('van') || lowerTransp.includes('kombi') ||
            lowerTransp.includes('embarcação') || lowerTransp.includes('embarcacao') ||
            lowerTransp.includes('municipal') || lowerTransp.includes('estadual')) {
          isTransported = true;
        } else if (!isNegated && (poderPubStr || veicStr)) {
          const combined = (poderPubStr + ' ' + veicStr).toLowerCase();
          if (combined && !combined.includes('não') && !combined.includes('nao') && combined !== '--' && combined !== '-' && combined !== 'null') {
            isTransported = true;
          }
        }

        let inferredVeiculo = veicStr;
        if (!inferredVeiculo && isTransported) {
          if (lowerTransp.includes('ônibus') || lowerTransp.includes('onibus')) inferredVeiculo = 'Ônibus';
          else if (lowerTransp.includes('van') || lowerTransp.includes('kombi') || lowerTransp.includes('micro')) inferredVeiculo = 'Van / Micro-ônibus';
          else if (lowerTransp.includes('aquaviár') || lowerTransp.includes('aquaviar') || lowerTransp.includes('embarcação') || lowerTransp.includes('embarcacao') || lowerTransp.includes('barco')) inferredVeiculo = 'Aquaviário / Barco';
          else inferredVeiculo = 'Rodoviário';
        }

        const nomeTurma = col.nomeTurma !== -1 ? cleanupTurmaString(cleanStr(row[col.nomeTurma])) : '';
        let etapa = col.etapa !== -1 ? cleanStr(row[col.etapa]) : '';
        let etapaVinculoMulti = '';
        const isValidSpecificStage = (v?: string) => {
          if (!v) return false;
          const low = v.toLowerCase().trim();
          if (
            low === '-' ||
            low === '--' ||
            low.includes('não se aplica') ||
            low.includes('nao se aplica')
          ) {
            return false;
          }
          const isEarlyChildhood =
            low.includes('creche') ||
            low.includes('pré-escola') ||
            low.includes('pre-escola') ||
            low.includes('pre escola') ||
            low.includes('pré escola');
          // Reject multi-grade range descriptions like "1º ao 5º ano" or pure "multi" without a specific grade
          // Ignore age brackets in Educação Infantil (e.g. "Pré-escola (4 e 5 anos)", "Creche (1 a 3 anos)")
          const lowWithoutAgeParens = low.replace(/\([^)]*ano[^)]*\)/g, '');
          const isRange = /\b[1-9]\s*(?:º|°|ª|o|a)?\s*(?:ao|a|e|,|\/|-)\s*[1-9]\b/.test(lowWithoutAgeParens);
          if (isRange && !isEarlyChildhood) return false;
          const hasExplicitSingleGrade =
            /\b[1-9]\s*(?:º|°|ª|o|a)?\s*(?:ano|s[ée]rie)\b/i.test(low) ||
            /\b[1-9](?:º|°|ª)\b/i.test(low) ||
            isEarlyChildhood ||
            low.includes('pré');
          if (hasExplicitSingleGrade) return true;
          return !low.includes('multi') && !low.includes('correção de fluxo') && !low.includes('correcao de fluxo');
        };

        if (col.etapaVinculoMultiCol !== -1) {
          const directMultiVal = cleanStr(row[col.etapaVinculoMultiCol]);
          if (isValidSpecificStage(directMultiVal)) {
            etapaVinculoMulti = directMultiVal;
          }
        }

        if (!etapaVinculoMulti && col.allEtapaCols && col.allEtapaCols.length > 0) {
          const etapaValues = col.allEtapaCols
            .filter(cIdx => cIdx !== col.etapa && cIdx !== col.etapaAdicional)
            .map(cIdx => cleanStr(row[cIdx]))
            .filter(v => v && v !== '-' && v !== '--' && !v.toLowerCase().includes('não se aplica') && !v.toLowerCase().includes('nao se aplica'));
          const specificMultiStage = etapaValues.find(v => isValidSpecificStage(v));
          if (specificMultiStage) {
            etapaVinculoMulti = specificMultiStage;
          }
        }

        const etapaAlreadyHasSpecificGrade =
          /\b[1-9]\s*(?:º|°|ª|o|a)?\s*(?:ano|s[ée]rie)\b/i.test(etapa) ||
          etapa.toLowerCase().includes('creche') ||
          etapa.toLowerCase().includes('pré') ||
          etapa.toLowerCase().includes('pre-escola');
        if (
          etapaVinculoMulti &&
          (!etapa ||
            etapa.toLowerCase().includes('multi') ||
            etapa.toLowerCase().includes('fluxo') ||
            etapa.toLowerCase().includes('unificad') ||
            etapa.toLowerCase().includes('não se aplica') ||
            etapa.toLowerCase().includes('nao se aplica') ||
            !etapaAlreadyHasSpecificGrade)
        ) {
          etapa = etapaVinculoMulti;
        }
        const tipoAEE = col.tipoAEE !== -1 ? cleanStr(row[col.tipoAEE]) : '';

        const totalHorasStr = col.totalHoras !== -1 ? cleanStr(row[col.totalHoras]) : '';
        let totalHorasVinculo = parseHoursStr(totalHorasStr);
        const isAEEClass = (nomeTurma || '').toUpperCase().includes('AEE') || !!tipoAEE;

        // AEE classes are specialized weekly support (typically 1h weekly), NOT full-time (15h/35h)
        if (isAEEClass && (!totalHorasVinculo || totalHorasVinculo >= 15)) {
          totalHorasVinculo = 1;
        }

        const isIntegral = !isAEEClass && ((totalHorasVinculo && totalHorasVinculo >= 35) || false);

        const rawNomeTurmaAdic = (type === 'jornada_escolar' && col.nomeTurmaAdicional !== -1 && cleanStr(row[col.nomeTurmaAdicional]))
          ? cleanupTurmaString(cleanStr(row[col.nomeTurmaAdicional]))
          : '';
        const isAdicAEE = (rawNomeTurmaAdic || '').toUpperCase().includes('AEE');
        const hasNonAeeAdditionalTurma = !!(rawNomeTurmaAdic && rawNomeTurmaAdic !== nomeTurma && !isAdicAEE);

        // Auto-extract class if importing Jornada Escolar
        if (type === 'jornada_escolar' && nomeTurma) {
          const normNomeTurma = nomeTurma.toLowerCase().trim();
          const existingClass = classes.find(c => c.nomeTurma.toLowerCase().trim() === normNomeTurma);
          const inferredClassIntegral = !hasNonAeeAdditionalTurma && isIntegral;
          const inferredClassWorkload = hasNonAeeAdditionalTurma
            ? '20:00'
            : (totalHorasStr || (inferredClassIntegral ? '35:00' : '20:00'));

          if (!existingClass) {
            classes.push({
              id: `turma_jornada_${idx}_${nomeTurma}`,
              codigoTurma: col.codTurma !== -1 ? cleanStr(row[col.codTurma]) : '',
              nomeTurma,
              etapaEnsino: etapa,
              cargaHorariaTotal: inferredClassWorkload,
              turno: inferredClassIntegral ? 'Integral' : determineShift('', nomeTurma, inferredClassWorkload),
              isIntegral: inferredClassIntegral
            });
          } else if (inferredClassIntegral && !existingClass.isIntegral) {
            // Upgrade only if a single-link (no additional non-AEE turma) student proves this class is Integral
            existingClass.isIntegral = true;
            existingClass.turno = 'Integral';
            if (totalHorasStr) existingClass.cargaHorariaTotal = totalHorasStr;
          }
        }

        rawStudents.push({

          id: `${nome.toLowerCase().trim()}_${dob}`,
          ordem: col.ordem !== -1 ? parseInt(row[col.ordem], 10) || idx + 1 : idx + 1,
          identificacaoUnica: col.identificacao !== -1 ? cleanStr(row[col.identificacao]) : '',
          nome,
          dataNascimento: dob,
          idade: age,
          cpf: col.cpf !== -1 ? cleanStr(row[col.cpf]) : '',
          nacionalidade: col.nacionalidade !== -1 ? cleanStr(row[col.nacionalidade]) : '',
          municipioNascimento: col.municipioNasc !== -1 ? cleanStr(row[col.municipioNasc]) : '',
          corRaca: col.corRaca !== -1 ? normalizeCorRaca(row[col.corRaca]) : 'Não declarada',
          povoIndigena: col.povoIndigena !== -1 ? cleanStr(row[col.povoIndigena]) : '',
          sexo: col.sexo !== -1 ? normalizeSexo(row[col.sexo]) : 'Não informado',
          deficiencias: defsArr,
          deficienciasRaw: defRaw,
          transtornos: transtArr,
          transtornosRaw: transtRaw,
          recursosSaeb: saebArr,
          zonaResidencia: col.zona !== -1 ? cleanStr(row[col.zona]) : '',
          localizacaoDiferenciada: col.localizacaoDiferenciada !== -1 ? cleanStr(row[col.localizacaoDiferenciada]) : '',
          codigoMatricula: col.codMatricula !== -1 ? cleanStr(row[col.codMatricula]) : '',
          codigoTurma: col.codTurma !== -1 ? cleanStr(row[col.codTurma]) : '',
          nomeTurma,
          etapaEnsino: etapa,
          etapaVinculoMulti: etapaVinculoMulti || undefined,
          tipoAEE,
          regimeHospitalarDomiciliar: col.regimeHosp !== -1 ? cleanStr(row[col.regimeHosp]) : '',
          transporteEscolar: isTransported,
          poderPublicoResponsavel: col.poderPublico !== -1 ? cleanStr(row[col.poderPublico]) : '',
          tipoVeiculoTransporte: inferredVeiculo,
          totalHorasVinculo,
          isIntegral,
          hasAEE: !!tipoAEE || (nomeTurma || '').toUpperCase().includes('AEE'),
          hasEE: !!(
            (defRaw && defRaw.toLowerCase() !== 'não informado' && defRaw.toLowerCase() !== 'nenhuma' && defRaw.toLowerCase() !== 'não' && defRaw.toLowerCase() !== '-') ||
            (transtRaw && transtRaw.toLowerCase() !== 'não informado' && transtRaw.toLowerCase() !== 'nenhum' && transtRaw.toLowerCase() !== 'não' && transtRaw.toLowerCase() !== '-') ||
            defsArr.length > 0 ||
            transtArr.length > 0 ||
            saebArr.length > 0 ||
            !!tipoAEE ||
            (nomeTurma || '').toUpperCase().includes('AEE')
          )
        });

        if (type === 'jornada_escolar' && rawNomeTurmaAdic) {
          const nomeTurmaAdic = rawNomeTurmaAdic;
          const etapaAdic = col.etapaAdicional !== -1 ? cleanStr(row[col.etapaAdicional]) : '';
          const codTurmaAdic = col.codTurmaAdicional !== -1 ? cleanStr(row[col.codTurmaAdicional]) : '';
          const isAEEAdic = (nomeTurmaAdic || '').toUpperCase().includes('AEE');
          
          if (nomeTurmaAdic && nomeTurmaAdic !== nomeTurma) {
            const extraStudent = {

          id: `${nome.toLowerCase().trim()}_${dob}`,
          ordem: col.ordem !== -1 ? parseInt(row[col.ordem], 10) || idx + 1 : idx + 1,
          identificacaoUnica: col.identificacao !== -1 ? cleanStr(row[col.identificacao]) : '',
          nome,
          dataNascimento: dob,
          idade: age,
          cpf: col.cpf !== -1 ? cleanStr(row[col.cpf]) : '',
          nacionalidade: col.nacionalidade !== -1 ? cleanStr(row[col.nacionalidade]) : '',
          municipioNascimento: col.municipioNasc !== -1 ? cleanStr(row[col.municipioNasc]) : '',
          corRaca: col.corRaca !== -1 ? normalizeCorRaca(row[col.corRaca]) : 'Não declarada',
          povoIndigena: col.povoIndigena !== -1 ? cleanStr(row[col.povoIndigena]) : '',
          sexo: col.sexo !== -1 ? normalizeSexo(row[col.sexo]) : 'Não informado',
          deficiencias: defsArr,
          deficienciasRaw: defRaw,
          transtornos: transtArr,
          transtornosRaw: transtRaw,
          recursosSaeb: saebArr,
          zonaResidencia: col.zona !== -1 ? cleanStr(row[col.zona]) : '',
          localizacaoDiferenciada: col.localizacaoDiferenciada !== -1 ? cleanStr(row[col.localizacaoDiferenciada]) : '',
          codigoMatricula: col.codMatricula !== -1 ? cleanStr(row[col.codMatricula]) : '',
          codigoTurma: col.codTurma !== -1 ? cleanStr(row[col.codTurma]) : '',
          nomeTurma,
          etapaEnsino: etapa,
          tipoAEE,
          regimeHospitalarDomiciliar: col.regimeHosp !== -1 ? cleanStr(row[col.regimeHosp]) : '',
          transporteEscolar: isTransported,
          poderPublicoResponsavel: col.poderPublico !== -1 ? cleanStr(row[col.poderPublico]) : '',
          tipoVeiculoTransporte: inferredVeiculo,
          totalHorasVinculo,
          isIntegral,
          hasAEE: !!tipoAEE || (nomeTurma || '').toUpperCase().includes('AEE'),
          hasEE: !!(
            (defRaw && defRaw.toLowerCase() !== 'não informado' && defRaw.toLowerCase() !== 'nenhuma' && defRaw.toLowerCase() !== 'não' && defRaw.toLowerCase() !== '-') ||
            (transtRaw && transtRaw.toLowerCase() !== 'não informado' && transtRaw.toLowerCase() !== 'nenhum' && transtRaw.toLowerCase() !== 'não' && transtRaw.toLowerCase() !== '-') ||
            defsArr.length > 0 ||
            transtArr.length > 0 ||
            saebArr.length > 0 ||
            !!tipoAEE ||
            (nomeTurma || '').toUpperCase().includes('AEE')
          )
                    };
            extraStudent.nomeTurma = nomeTurmaAdic;
            extraStudent.etapaEnsino = etapaAdic;
            extraStudent.codigoTurma = codTurmaAdic;
            extraStudent.tipoAEE = isAEEAdic ? 'AEE' : '';
            extraStudent.hasAEE = isAEEAdic;
            rawStudents.push(extraStudent);
            
            const normTurmaAdic = nomeTurmaAdic.toLowerCase().trim();
            const existingClassAdic = classes.find(c => c.nomeTurma.toLowerCase().trim() === normTurmaAdic);
            if (!existingClassAdic) {
              classes.push({
                id: `turma_jornada_adic_${idx}_${nomeTurmaAdic}`,
                codigoTurma: codTurmaAdic,
                nomeTurma: nomeTurmaAdic,
                etapaEnsino: etapaAdic,
                cargaHorariaTotal: isAEEAdic ? '1' : '15:00',
                turno: determineShift('', nomeTurmaAdic),
                isIntegral: false
              });
            }
          }
        }
      });
    }

    else if (type === 'profissionais') {
      const col = {
        ordem: headers.findIndex(h => h.includes('ordem')),
        identificacao: headers.findIndex(h => h.includes('identificação') || h.includes('identificacao') || h.includes('inep') || h.includes('matrícula') || h.includes('matricula')),
        nome: headers.findIndex(h => h.includes('nome') && !h.includes('turma')),
        nascimento: headers.findIndex(h => h.includes('nascimento')),
        cpf: headers.findIndex(h => h.includes('cpf') || h.includes('c.p.f') || h.includes('documento')),
        corRaca: findCorRacaColumn(headers, dataRows),
        sexo: headers.findIndex(h => h.includes('sexo') || h.includes('gênero') || h.includes('genero') || h.includes('tp_sexo')),
        zona: headers.findIndex(h => h.includes('zona')),
        escolaridade: headers.findIndex(h => h.includes('escolaridade')),
        posGrad: headers.findIndex(h => h.includes('pós-graduação')),
        nomeTurma: findTurmaColumn(headers),
        codTurma: headers.findIndex(h => h.includes('código da turma') || h.includes('codigo da turma') || h.includes('cod_turma') || h.includes('cod turma')),
        etapa: headers.findIndex(h => h.includes('etapa de ensino')),
        regime: headers.findIndex(h => h.includes('situação funcional') || h.includes('regime')),
        funcao: headers.findIndex(h => h.includes('função') || h.includes('cargo') || h.includes('tipo de profissional')),
        componentes: headers.findIndex(h => h.includes('áreas do conhecimento') || h.includes('componentes'))
      };

      dataRows.forEach((row, idx) => {
        const nome = col.nome !== -1 ? cleanStr(row[col.nome]) : '';
        const lowNome = nome.toLowerCase().trim();
        if (
          !lowNome ||
          lowNome.startsWith('fonte:') ||
          lowNome.startsWith('emitido em') ||
          lowNome.startsWith('total de ') ||
          lowNome.startsWith('filtros') ||
          lowNome === 'nome' ||
          lowNome === 'nome do profissional' ||
          lowNome === 'nome do(a) profissional' ||
          lowNome === 'nome do docente'
        ) {
          return;
        }

        const compRaw = col.componentes !== -1 ? cleanStr(row[col.componentes]) : '';
        const compArr = compRaw ? compRaw.split(/[,|;]+/).map(c => c.trim()).filter(Boolean) : [];
        const normName = nome.toLowerCase().trim();
        const cpfVal = col.cpf !== -1 ? cleanStr(row[col.cpf]) : '';
        const turmaVal = col.nomeTurma !== -1 ? cleanupTurmaString(cleanStr(row[col.nomeTurma])) : '';
        const codTurmaVal = col.codTurma !== -1 ? cleanStr(row[col.codTurma]) : '';

        // Push every allocation record so teacher assignments to multiple turmas are preserved
        teachers.push({
          id: `prof_${idx}_${normName}_${turmaVal}_${codTurmaVal}`,
          ordem: col.ordem !== -1 ? parseInt(row[col.ordem], 10) || idx + 1 : idx + 1,
          identificacaoUnica: col.identificacao !== -1 ? cleanStr(row[col.identificacao]) : '',
          nome,
          dataNascimento: col.nascimento !== -1 ? cleanStr(row[col.nascimento]) : '',
          cpf: cpfVal,
          corRaca: col.corRaca !== -1 ? normalizeCorRaca(row[col.corRaca]) : 'Não declarada',
          sexo: col.sexo !== -1 ? normalizeSexo(row[col.sexo]) : 'Não informado',
          zonaResidencia: col.zona !== -1 ? cleanStr(row[col.zona]) : '',
          escolaridadeMax: col.escolaridade !== -1 ? cleanStr(row[col.escolaridade]) : '',
          posGraduacao: col.posGrad !== -1 ? cleanStr(row[col.posGrad]) : '',
          nomeTurma: turmaVal,
          codigoTurma: codTurmaVal,
          etapaEnsino: col.etapa !== -1 ? cleanStr(row[col.etapa]) : '',
          situacaoFuncional: col.regime !== -1 ? cleanStr(row[col.regime]) : '',
          funcao: col.funcao !== -1 ? cleanStr(row[col.funcao]) : 'Docente',
          componentesCurriculares: compArr,
          componentesCurricularesRaw: compRaw
        });
      });
    }

    else if (type === 'turmas') {
      const col = {
        codTurma: headers.findIndex(h => h.includes('código da turma') || h.includes('codigo da turma')),
        nomeTurma: findTurmaColumn(headers),
        mediacao: headers.findIndex(h => h.includes('mediação') || h.includes('mediacao')),
        tipoTurma: headers.findIndex(h => h.includes('tipo de turma') || h.includes('tipo_turma')),
        etapaAgregada: headers.findIndex(h => h.includes('etapa agregada')),
        etapaEnsino: headers.findIndex(h => h.includes('etapa de ensino') || h.includes('etapa')),
        cargaHorariaTotal: headers.findIndex(h => h.includes('carga horária') || h.includes('carga horaria')),
        diasHorarios: headers.findIndex(h => h.includes('dias da semana') || h.includes('horário') || h.includes('horario')),
        turmaEspecial: headers.findIndex(h => h.includes('classe especial')),
        turmaBilingue: headers.findIndex(h => h.includes('bilingue') || h.includes('bilíngue')),
        qtdAlunos: headers.findIndex(h => h.includes('quantidade de alunos') || h.includes('qtd alunos') || h.includes('matrículas')),
        qtdProfissional: headers.findIndex(h => h.includes('quantidade de profissionais') || h.includes('qtd profissionais'))
      };

      dataRows.forEach((row, idx) => {
        const nomeTurma = col.nomeTurma !== -1 ? cleanupTurmaString(cleanStr(row[col.nomeTurma])) : '';
        const lowTurma = nomeTurma.toLowerCase().trim();
        if (
          !lowTurma ||
          lowTurma.startsWith('fonte:') ||
          lowTurma.startsWith('emitido em') ||
          lowTurma.startsWith('total de ') ||
          lowTurma.startsWith('filtros') ||
          lowTurma === 'nome da turma' ||
          lowTurma === 'turma'
        ) {
          return;
        }

        const rowCodTurma = col.codTurma !== -1 ? cleanStr(row[col.codTurma]) : '';
        const horarios = col.diasHorarios !== -1 ? cleanStr(row[col.diasHorarios]) : '';
        const cargaHorariaTotalStr = col.cargaHorariaTotal !== -1 ? cleanStr(row[col.cargaHorariaTotal]) : '';
        const parsedWorkload = parseHoursStr(cargaHorariaTotalStr);
        const shift = determineShift(horarios, nomeTurma, cargaHorariaTotalStr);
        const isAeeOrComp = nomeTurma.toUpperCase().includes('AEE');
        const isClassIntegral = !isAeeOrComp && (shift === 'Integral' || (parsedWorkload !== undefined && parsedWorkload >= 35));
        const normTurma = nomeTurma.toLowerCase().trim();

        const existingClass = classes.find(
          c => (rowCodTurma && c.codigoTurma && c.codigoTurma.trim() === rowCodTurma.trim()) ||
               c.nomeTurma.toLowerCase().trim() === normTurma
        );
        if (!existingClass) {
          classes.push({
            id: `turma_${idx}_${rowCodTurma || nomeTurma}`,
            codigoTurma: rowCodTurma,
            nomeTurma,
            tipoMediacao: col.mediacao !== -1 ? cleanStr(row[col.mediacao]) : '',
            tipoTurma: col.tipoTurma !== -1 ? cleanStr(row[col.tipoTurma]) : '',
            etapaAgregada: col.etapaAgregada !== -1 ? cleanStr(row[col.etapaAgregada]) : '',
            etapaEnsino: col.etapaEnsino !== -1 ? cleanStr(row[col.etapaEnsino]) : '',
            cargaHorariaTotal: cargaHorariaTotalStr,
            diasHorarios: horarios,
            turmaEspecial: col.turmaEspecial !== -1 ? cleanStr(row[col.turmaEspecial]).toLowerCase() === 'sim' : false,
            turmaBilingue: col.turmaBilingue !== -1 ? cleanStr(row[col.turmaBilingue]).toLowerCase() === 'sim' : false,
            qtdAlunosInformada: col.qtdAlunos !== -1 ? parseInt(row[col.qtdAlunos], 10) || 0 : 0,
            qtdProfissionaisInformada: col.qtdProfissional !== -1 ? parseInt(row[col.qtdProfissional], 10) || 0 : 0,
            turno: shift,
            isIntegral: isClassIntegral
          });
        } else {
          if (rowCodTurma && !existingClass.codigoTurma) existingClass.codigoTurma = rowCodTurma;
          if (col.mediacao !== -1 && cleanStr(row[col.mediacao])) existingClass.tipoMediacao = cleanStr(row[col.mediacao]);
          if (col.tipoTurma !== -1 && cleanStr(row[col.tipoTurma])) existingClass.tipoTurma = cleanStr(row[col.tipoTurma]);
          if (col.etapaAgregada !== -1 && cleanStr(row[col.etapaAgregada])) existingClass.etapaAgregada = cleanStr(row[col.etapaAgregada]);
          if (col.etapaEnsino !== -1 && cleanStr(row[col.etapaEnsino])) existingClass.etapaEnsino = cleanStr(row[col.etapaEnsino]);
          if (cargaHorariaTotalStr) existingClass.cargaHorariaTotal = cargaHorariaTotalStr;
          if (horarios) existingClass.diasHorarios = horarios;
          if (horarios || cargaHorariaTotalStr) {
            existingClass.turno = shift;
            existingClass.isIntegral = isClassIntegral;
          } else if (isClassIntegral) {
            existingClass.isIntegral = true;
          }
          const qAlunos = col.qtdAlunos !== -1 ? parseInt(row[col.qtdAlunos], 10) || 0 : 0;
          if (qAlunos > 0) existingClass.qtdAlunosInformada = qAlunos;
          const qProf = col.qtdProfissional !== -1 ? parseInt(row[col.qtdProfissional], 10) || 0 : 0;
          if (qProf > 0) existingClass.qtdProfissionaisInformada = qProf;
        }
      });
    }

    else if (type === 'vinculos_aee') {
      const turmaRegularIdx = headers.findIndex(h => h.includes('nome da turma') && !h.includes('adicional'));
      const afterMainIdx = turmaRegularIdx !== -1 ? turmaRegularIdx : 12;
      const col = {
        nome: headers.findIndex(h => h.includes('nome') && !h.includes('turma') && !h.includes('escola')),
        identificacao: headers.findIndex(h => h.includes('identificação') || h.includes('identificacao')),
        turmaRegular: turmaRegularIdx,
        etapaRegular: headers.findIndex(h => h.includes('etapa de ensino')),
        tipoVinculoAdicional: headers.findIndex(h => h.includes('tipo de vínculo') || h.includes('tipo de vinculo')),
        turmaAdicional: headers.findIndex((h, idx) => h.includes('nome da turma') && idx > afterMainIdx),
        diasHorariosAdic: headers.findIndex((h, idx) => h.includes('dias da semana') && idx > afterMainIdx),
        cargaHorariaAdic: headers.findIndex((h, idx) => (h.includes('carga horária') || h.includes('carga horaria')) && idx > afterMainIdx)
      };

      dataRows.forEach(row => {
        const nome = col.nome !== -1 ? cleanStr(row[col.nome]) : '';
        const lowNome = nome.toLowerCase().trim();
        if (
          !lowNome ||
          lowNome.startsWith('fonte:') ||
          lowNome.startsWith('emitido em') ||
          lowNome.startsWith('total de ') ||
          lowNome === 'nome' ||
          lowNome === 'nome do aluno'
        ) {
          return;
        }

        aeeLinks.push({
          nomeAluno: nome,
          identificacaoUnica: col.identificacao !== -1 ? cleanStr(row[col.identificacao]) : '',
          turmaRegular: col.turmaRegular !== -1 ? cleanStr(row[col.turmaRegular]) : '',
          etapaRegular: col.etapaRegular !== -1 ? cleanStr(row[col.etapaRegular]) : '',
          turmaAEE: col.turmaAdicional !== -1 ? cleanStr(row[col.turmaAdicional]) : '',
          diasHorariosAEE: col.diasHorariosAdic !== -1 ? cleanStr(row[col.diasHorariosAdic]) : '',
          cargaHorariaAEE: col.cargaHorariaAdic !== -1 ? cleanStr(row[col.cargaHorariaAdic]) : ''
        });
      });
    }
  }

  // CRUCIAL DEDUPLICATION LOGIC FOR STUDENTS!
  // Combine rows belonging to the same student into 1 unique StudentRecord,
  // while never merging homonyms who have distinct INEP IDs or distinct birth dates.
  const studentMap = new Map<string, StudentRecord>();

  rawStudents.forEach(st => {
    const normName = (st.nome || '').toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
    if (!normName) return;

    const stInep = (st.identificacaoUnica || '').trim();
    const stCpf = (st.cpf || '').trim();
    const stDob = (st.dataNascimento || '').trim();

    let existing: StudentRecord | undefined;

    // 1. Primary Match: Exact INEP ID (Identificação Única)
    if (stInep) {
      for (const [, s] of studentMap.entries()) {
        if (s.identificacaoUnica && s.identificacaoUnica.trim() === stInep) {
          existing = s;
          break;
        }
      }
    }

    // 2. Secondary Match: Exact CPF (only if INEP IDs don't conflict)
    if (!existing && stCpf) {
      for (const [, s] of studentMap.entries()) {
        if (s.cpf && s.cpf.trim() === stCpf) {
          if (!stInep || !s.identificacaoUnica || s.identificacaoUnica.trim() === stInep) {
            existing = s;
            break;
          }
        }
      }
    }

    // 3. Tertiary Match: Normalized Name (ONLY if INEP IDs and Birth Dates do NOT conflict!)
    if (!existing) {
      for (const [, s] of studentMap.entries()) {
        const sNormName = (s.nome || '').toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
        if (sNormName === normName) {
          const inepConflict = stInep && s.identificacaoUnica && s.identificacaoUnica.trim() !== stInep;
          const dobConflict = stDob && s.dataNascimento && s.dataNascimento.trim() !== stDob;
          if (!inepConflict && !dobConflict) {
            existing = s;
            break;
          }
        }
      }
    }

    const classLink = {
      codigoTurma: st.codigoTurma,
      nomeTurma: st.nomeTurma || 'Turma não informada',
      etapaEnsino: st.etapaEnsino,
      tipoAEE: st.tipoAEE
    };

    if (!existing) {
      const mapKey = stInep || (stDob ? `${normName}_${stDob}` : `${normName}_${studentMap.size}`);
      studentMap.set(mapKey, {
        id: stInep || stCpf || mapKey,
        ordem: st.ordem,
        identificacaoUnica: st.identificacaoUnica,
        nome: st.nome || '',
        dataNascimento: st.dataNascimento,
        idade: st.idade,
        cpf: st.cpf,
        nacionalidade: st.nacionalidade,
        municipioNascimento: st.municipioNascimento,
        corRaca: st.corRaca,
        povoIndigena: st.povoIndigena,
        sexo: st.sexo && st.sexo !== 'Não informado' ? st.sexo : 'Não informado',
        deficiencias: st.deficiencias || [],
        deficienciasRaw: st.deficienciasRaw,
        transtornos: st.transtornos || [],
        transtornosRaw: st.transtornosRaw,
        recursosSaeb: st.recursosSaeb || [],
        zonaResidencia: st.zonaResidencia,
        codigoMatricula: st.codigoMatricula,
        codigoTurma: st.codigoTurma,
        nomeTurma: st.nomeTurma || 'Turma não informada',
        etapaEnsino: st.etapaEnsino || '',
        etapaVinculoMulti: st.etapaVinculoMulti || undefined,
        tipoAEE: st.tipoAEE,
        regimeHospitalarDomiciliar: st.regimeHospitalarDomiciliar,
        transporteEscolar: !!st.transporteEscolar,
        poderPublicoResponsavel: st.poderPublicoResponsavel,
        tipoVeiculoTransporte: st.tipoVeiculoTransporte,
        totalHorasVinculo: st.totalHorasVinculo,
        isIntegral: st.isIntegral,
        allTurmas: classLink.nomeTurma ? [classLink] : [],
        hasAEE: !!st.hasAEE,
        hasEE: !!st.hasEE
      });
    } else {
      // Merge records
      if (st.hasAEE) existing.hasAEE = true;
      if (st.hasEE) existing.hasEE = true;

      // Prefer regular class over AEE/Complementar/Secondary for primary class name and stage
      const isSec = (name?: string, et?: string) => {
        const text = `${name || ''} ${et || ''}`.toUpperCase();
        return text.includes('AEE') || text.includes('ESPECIAL') || text.includes('COMPLEMENTAR') || text.includes('SALA DE RECURSO') || text.includes('MAIS EDUCAÇÃO') || text.includes('OFICINA');
      };

      const existingIsSec = isSec(existing.nomeTurma, existing.etapaEnsino) || !existing.nomeTurma || existing.nomeTurma === 'Turma não informada' || existing.nomeTurma === '-';
      const newIsRegular = st.nomeTurma && st.nomeTurma !== 'Turma não informada' && st.nomeTurma !== '-' && !isSec(st.nomeTurma, st.etapaEnsino);

      const isGenericMultiOrEmpty = (et?: string) => {
        if (!et) return true;
        const low = et.toLowerCase();
        return low.includes('não se aplica') || low.includes('nao se aplica') || low.includes('multi') || low.includes('fluxo');
      };

      const incomingSpecificStage = st.etapaVinculoMulti || st.etapaEnsino;

      if (!existing.etapaVinculoMulti && st.etapaVinculoMulti) {
        existing.etapaVinculoMulti = st.etapaVinculoMulti;
      }

      if (existingIsSec && newIsRegular) {
        existing.nomeTurma = st.nomeTurma;
        if (st.codigoTurma) existing.codigoTurma = st.codigoTurma;
        if (incomingSpecificStage) existing.etapaEnsino = incomingSpecificStage;
      } else if (isGenericMultiOrEmpty(existing.etapaEnsino) && incomingSpecificStage && !isGenericMultiOrEmpty(incomingSpecificStage)) {
        existing.etapaEnsino = incomingSpecificStage;
      }
      if ((!existing.sexo || existing.sexo === 'Não informado' || existing.sexo === '-') && st.sexo && st.sexo !== 'Não informado' && st.sexo !== '-') {
        existing.sexo = st.sexo;
      }
      if ((!existing.corRaca || existing.corRaca.toLowerCase().includes('não declar') || existing.corRaca === '-' || existing.corRaca === '') && st.corRaca && !st.corRaca.toLowerCase().includes('não declar')) {
        existing.corRaca = st.corRaca;
      }
      if (st.transporteEscolar) {
        existing.transporteEscolar = true;
      }
      if ((!existing.zonaResidencia || existing.zonaResidencia === 'Não informado') && st.zonaResidencia) {
        existing.zonaResidencia = st.zonaResidencia;
      }
      if (!existing.identificacaoUnica && st.identificacaoUnica) {
        existing.identificacaoUnica = st.identificacaoUnica;
      }
      if (!existing.cpf && st.cpf) {
        existing.cpf = st.cpf;
      }
      if (!existing.deficienciasRaw && st.deficienciasRaw) {
        existing.deficienciasRaw = st.deficienciasRaw;
      }
      if (!existing.transtornosRaw && st.transtornosRaw) {
        existing.transtornosRaw = st.transtornosRaw;
      }
      if (!existing.tipoAEE && st.tipoAEE) {
        existing.tipoAEE = st.tipoAEE;
      }
      if (!existing.poderPublicoResponsavel && st.poderPublicoResponsavel) {
        existing.poderPublicoResponsavel = st.poderPublicoResponsavel;
      }
      if (!existing.tipoVeiculoTransporte && st.tipoVeiculoTransporte) {
        existing.tipoVeiculoTransporte = st.tipoVeiculoTransporte;
      }
      if (st.totalHorasVinculo) {
        const isAEE = (st.nomeTurma || '').toUpperCase().includes('AEE') || !!st.tipoAEE;
        if (!isAEE) {
          existing.totalHorasVinculo = Math.max(existing.totalHorasVinculo || 0, st.totalHorasVinculo);
          if (existing.totalHorasVinculo >= 35) existing.isIntegral = true;
        } else {
          // AEE row: add AEE workload (1h) without erasing an already >= 35h regular/integral total
          const aeeHours = (st.totalHorasVinculo && st.totalHorasVinculo < 10) ? st.totalHorasVinculo : 1;
          const currentRegular = existing.totalHorasVinculo || 20;
          existing.totalHorasVinculo = currentRegular + aeeHours;
        }
      }
      if (st.isIntegral && !((st.nomeTurma || '').toUpperCase().includes('AEE'))) {
        existing.isIntegral = true;
      }
      if (st.etapaVinculoMulti && !existing.etapaVinculoMulti) {
        existing.etapaVinculoMulti = st.etapaVinculoMulti;
      }
      const cleanNewLinkName = cleanupTurmaString(classLink.nomeTurma).toLowerCase().trim();
      const existingMatchingLink = existing.allTurmas?.find(
        t =>
          (classLink.codigoTurma && t.codigoTurma && t.codigoTurma.trim() === classLink.codigoTurma.trim()) ||
          (cleanNewLinkName && cleanupTurmaString(t.nomeTurma).toLowerCase().trim() === cleanNewLinkName)
      );
      const preferredLinkStage = st.etapaVinculoMulti || classLink.etapaEnsino;
      if (classLink.nomeTurma && !existingMatchingLink) {
        existing.allTurmas = [...(existing.allTurmas || []), { ...classLink, etapaEnsino: preferredLinkStage || classLink.etapaEnsino }];
      } else if (existingMatchingLink) {
        if (!existingMatchingLink.codigoTurma && classLink.codigoTurma) {
          existingMatchingLink.codigoTurma = classLink.codigoTurma;
        }
        if (
          (!existingMatchingLink.etapaEnsino || isGenericMultiOrEmpty(existingMatchingLink.etapaEnsino)) &&
          preferredLinkStage &&
          !isGenericMultiOrEmpty(preferredLinkStage)
        ) {
          existingMatchingLink.etapaEnsino = preferredLinkStage;
        }
      }
      if (st.tipoAEE || (st.nomeTurma || '').toUpperCase().includes('AEE')) {
        existing.hasAEE = true;
      }
      // Fill missing fields
      if (!existing.deficiencias || existing.deficiencias.length === 0) existing.deficiencias = st.deficiencias || [];
      if (!existing.transtornos || existing.transtornos.length === 0) existing.transtornos = st.transtornos || [];
      if (!existing.recursosSaeb || existing.recursosSaeb.length === 0) existing.recursosSaeb = st.recursosSaeb || [];
      if (!existing.dataNascimento && st.dataNascimento) {
        existing.dataNascimento = st.dataNascimento;
        existing.idade = st.idade;
      }
    }
  });

  const uniqueStudents = Array.from(studentMap.values());

  // Build lookup map of classes to cross-reference class workloads and types
  const classLookupByCode = new Map<string, ClassRecord>();
  const classLookupByName = new Map<string, ClassRecord>();
  classes.forEach(c => {
    if (c.codigoTurma && c.codigoTurma.trim()) {
      classLookupByCode.set(c.codigoTurma.trim(), c);
    }
    if (c.nomeTurma && c.nomeTurma.trim()) {
      classLookupByName.set(c.nomeTurma.toLowerCase().trim(), c);
    }
  });

  // Post-pass: recalculate integral status & total hours across all enrolled turmas
  uniqueStudents.forEach(st => {
    const turmas = st.allTurmas || [];
    let calculatedNonAeeHours = 0;
    let hasDirectIntegralClass = false;
    let hasComplementarClass = false;
    let hasRegularClass = false;

    turmas.forEach(t => {
      const matchedCls = (t.codigoTurma && classLookupByCode.get(t.codigoTurma.trim())) ||
                         (t.nomeTurma && classLookupByName.get(t.nomeTurma.toLowerCase().trim()));
      const combinedText = `${t.nomeTurma || ''} ${t.etapaEnsino || ''} ${matchedCls?.tipoTurma || ''} ${matchedCls?.etapaEnsino || ''}`.toUpperCase();
      const isAee = combinedText.includes('AEE') || combinedText.includes('ATENDIMENTO EDUCACIONAL ESPECIALIZADO') || !!t.tipoAEE;
      const isComp = !isAee && (combinedText.includes('COMPLEMENTAR') || combinedText.includes('MAIS EDUCAÇÃO') || combinedText.includes('MAIS EDUCACAO'));

      if (isAee) return;

      if (isComp) {
        hasComplementarClass = true;
      } else {
        hasRegularClass = true;
      }

      const clsHours = parseHoursStr(matchedCls?.cargaHorariaTotal);
      if (clsHours && clsHours > 0) {
        calculatedNonAeeHours += clsHours;
        if (!isComp && clsHours >= 35) {
          hasDirectIntegralClass = true;
        }
      } else {
        if (isComp) {
          calculatedNonAeeHours += 15;
        } else if (matchedCls?.turno === 'Integral' || combinedText.includes('INTEGRAL') || combinedText.includes('JORNADA AMPLIADA')) {
          calculatedNonAeeHours += 35;
          hasDirectIntegralClass = true;
        } else {
          calculatedNonAeeHours += 20;
        }
      }
    });

    if ((!st.totalHorasVinculo || st.totalHorasVinculo < calculatedNonAeeHours) && calculatedNonAeeHours > 0) {
      st.totalHorasVinculo = calculatedNonAeeHours;
    }

    if (hasDirectIntegralClass || calculatedNonAeeHours >= 35 || (st.totalHorasVinculo && st.totalHorasVinculo >= 35)) {
      st.isIntegral = true;
      if (!st.totalHorasVinculo || st.totalHorasVinculo < 35) {
        st.totalHorasVinculo = 35;
      }
    } else {
      st.isIntegral = false;
    }
  });

  // Post-pass: recalculate class student counts if missing or 0
  classes.forEach(c => {
    const normName = (c.nomeTurma || '').toLowerCase().trim();
    const cleanCode = (c.codigoTurma || '').trim();

    const count = uniqueStudents.filter(st => {
      const stName = (st.nomeTurma || '').toLowerCase().trim();
      const stCode = (st.codigoTurma || '').trim();
      if (cleanCode && stCode === cleanCode) return true;
      if (normName && stName === normName) return true;
      return st.allTurmas?.some(alt => {
        const altName = (alt.nomeTurma || '').toLowerCase().trim();
        const altCode = (alt.codigoTurma || '').trim();
        return (cleanCode && altCode === cleanCode) || (normName && altName === normName);
      }) || false;
    }).length;

    if (count > 0 && (!c.qtdAlunosInformada || c.qtdAlunosInformada === 0)) {
      c.qtdAlunosInformada = count;
    }
  });

  const uniqueTeachers = getDeduplicatedTeachers(teachers);
  const studentEnrollmentsCount = uniqueStudents.reduce(
    (sum, st) => sum + Math.max(1, st.allTurmas?.length || 0),
    0
  );

  return {
    year: '2026',
    students: uniqueStudents,
    studentEnrollmentsCount,
    teachers: uniqueTeachers,
    teachersSchoolEnrollmentsCount: uniqueTeachers.length,
    classes,
    aeeLinks,
    rawFilesCount,
    lastUpdated: new Date().toISOString()
  };
}

