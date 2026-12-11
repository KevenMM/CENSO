import localforage from 'localforage';
import { SchoolInfo, ReportHeaderConfig } from '../types';
import { DEFAULT_HEADER_CONFIG } from '../components/ReportHeaderConfigModal';
import { getInitialCensoSchools } from '../data/censoSchools';
import { fixMojibakeDeep } from './csvParser';

const STORAGE_KEY = 'analisador_escolas_v1';
const CLEARED_FLAG_KEY = 'analisador_escolas_zeroed_v1';
const HEADER_CONFIG_KEY = 'report_header_config_v1';
const REPORT_PREFS_KEY = 'report_display_prefs_v1';

export interface ReportDisplayPrefs {
  showCPFInReports: boolean;
  showInepInReports: boolean;
}

export function loadReportDisplayPrefs(): ReportDisplayPrefs {
  try {
    const raw = localStorage.getItem(REPORT_PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return {
          showCPFInReports: parsed.showCPFInReports !== false,
          showInepInReports: parsed.showInepInReports !== false
        };
      }
    }
  } catch (err) {
    console.warn('Erro ao carregar preferências de exibição:', err);
  }
  return { showCPFInReports: true, showInepInReports: true };
}

export function saveReportDisplayPrefs(prefs: ReportDisplayPrefs): void {
  try {
    localStorage.setItem(REPORT_PREFS_KEY, JSON.stringify(prefs));
  } catch (err) {
    console.error('Erro ao salvar preferências de exibição:', err);
  }
}

export function loadHeaderConfigFromStorage(): ReportHeaderConfig {
  try {
    const data = localStorage.getItem(HEADER_CONFIG_KEY);
    if (data) {
      const parsed = JSON.parse(data);
      if (parsed && typeof parsed === 'object') {
        return { ...DEFAULT_HEADER_CONFIG, ...parsed };
      }
    }
  } catch (err) {
    console.warn('Erro ao carregar configuracao de cabecalho:', err);
  }
  return DEFAULT_HEADER_CONFIG;
}

export function saveHeaderConfigToStorage(config: ReportHeaderConfig): void {
  try {
    localStorage.setItem(HEADER_CONFIG_KEY, JSON.stringify(config));
  } catch (err) {
    console.error('Erro ao salvar configuracao de cabecalho:', err);
  }
}

function sanitizeSchools(raw: unknown): SchoolInfo[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((s): s is SchoolInfo => !!s && typeof s === 'object' && typeof (s as SchoolInfo).id === 'string')
    .map((s) => {
      const datasets: SchoolInfo['datasets'] = {};
      if (s.datasets && typeof s.datasets === 'object') {
        Object.entries(s.datasets).forEach(([yr, ds]) => {
          if (ds && typeof ds === 'object') {
            datasets[yr] = {
              ...ds,
              year: ds.year || yr,
              students: Array.isArray(ds.students) ? ds.students : [],
              teachers: Array.isArray(ds.teachers) ? ds.teachers : [],
              teachersBySchool: Array.isArray(ds.teachersBySchool) ? ds.teachersBySchool : undefined,
              classes: Array.isArray(ds.classes) ? ds.classes : [],
              aeeLinks: Array.isArray(ds.aeeLinks) ? ds.aeeLinks : [],
              rawFilesCount: typeof ds.rawFilesCount === 'number' ? ds.rawFilesCount : 0,
              lastUpdated: ds.lastUpdated || new Date().toISOString()
            };
          }
        });
      }
      return {
        ...s,
        nome: s.nome || 'Escola',
        datasets
      };
    });
}

export async function loadSchoolsFromStorage(): Promise<SchoolInfo[]> {
  try {
    const isZeroed = localStorage.getItem(CLEARED_FLAG_KEY) === 'true';
    const data = await localforage.getItem<SchoolInfo[]>(STORAGE_KEY);
    if (data && Array.isArray(data)) {
      const sanitized = sanitizeSchools(data);
      if (sanitized.length > 0) {
        localStorage.removeItem(CLEARED_FLAG_KEY);
        return fixMojibakeDeep(sanitized);
      }
      if (isZeroed) {
        return [];
      }
    } else if (isZeroed) {
      return [];
    }
  } catch (err) {
    console.warn('Erro ao carregar dados do localforage:', err);
  }

  const initial = fixMojibakeDeep(getInitialCensoSchools());
  await saveSchoolsToStorage(initial);
  return initial;
}

export async function saveSchoolsToStorage(schools: SchoolInfo[]): Promise<void> {
  try {
    if (schools.length > 0) {
      localStorage.removeItem(CLEARED_FLAG_KEY);
    }
    await localforage.setItem(STORAGE_KEY, schools);
    await localforage.setItem(STORAGE_KEY + '_last_updated', new Date().toISOString());
  } catch (err) {
    console.error('Erro ao salvar no localforage:', err);
  }
}

export interface SystemBackupPayload {
  version: string;
  timestamp: string;
  appName: string;
  schools: SchoolInfo[];
  headerConfig: ReportHeaderConfig;
  meta?: {
    exportedBy?: string;
    totalSchools?: number;
  };
}

export async function exportFullBackupJSON(): Promise<void> {
  const schools = await loadSchoolsFromStorage();
  const headerConfig = loadHeaderConfigFromStorage();
  const payload: SystemBackupPayload = {
    version: '2.0',
    timestamp: new Date().toISOString(),
    appName: 'Analisador de Relatórios Escolares & Censo',
    schools,
    headerConfig,
    meta: {
      totalSchools: schools.length
    }
  };
  const jsonStr = JSON.stringify(payload, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const dateStr = new Date().toISOString().split('T')[0];
  a.href = url;
  a.download = 'BACKUP_SISTEMA_CENSO_' + dateStr + '.json';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function importFullBackupJSON(file: File): Promise<{ schools: SchoolInfo[]; headerConfig: ReportHeaderConfig }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const text = e.target?.result as string;
        const parsed = JSON.parse(text);
        if (!parsed || !Array.isArray(parsed.schools)) {
          throw new Error('Formato de arquivo de backup inválido.');
        }

        const schools: SchoolInfo[] = fixMojibakeDeep(sanitizeSchools(parsed.schools));
        if (schools.length === 0 && parsed.schools.length > 0) {
          throw new Error('Nenhuma escola válida encontrada no arquivo de backup.');
        }
        const headerConfig: ReportHeaderConfig =
          parsed.headerConfig && typeof parsed.headerConfig === 'object'
            ? { ...DEFAULT_HEADER_CONFIG, ...parsed.headerConfig }
            : DEFAULT_HEADER_CONFIG;

        saveSchoolsToStorage(schools)
          .then(() => {
            saveHeaderConfigToStorage(headerConfig);
            resolve({ schools, headerConfig });
          })
          .catch((err) => {
            reject(new Error(err?.message || 'Erro ao salvar backup importado.'));
          });
      } catch (err: any) {
        reject(new Error(err.message || 'Erro ao processar arquivo de backup.'));
      }
    };
    reader.onerror = () => reject(new Error('Erro ao ler o arquivo de backup.'));
    reader.readAsText(file);
  });
}

export async function getLastBackupTimestamp(): Promise<string | null> {
  return await localforage.getItem<string>(STORAGE_KEY + '_last_updated');
}

export async function resetToDefaultData(): Promise<SchoolInfo[]> {
  localStorage.removeItem(CLEARED_FLAG_KEY);
  const initial = fixMojibakeDeep(getInitialCensoSchools());
  await saveSchoolsToStorage(initial);
  return initial;
}

export async function resetToCenso32Schools(): Promise<SchoolInfo[]> {
  localStorage.removeItem(CLEARED_FLAG_KEY);
  const initial = fixMojibakeDeep(getInitialCensoSchools());
  await saveSchoolsToStorage(initial);
  return initial;
}

export async function clearAllData(): Promise<SchoolInfo[]> {
  try {
    localStorage.setItem(CLEARED_FLAG_KEY, 'true');
    localStorage.removeItem('selected_school_ids_v2');
    await localforage.setItem(STORAGE_KEY, []);
  } catch (err) {
    console.error('Erro ao limpar localforage:', err);
  }
  return [];
}
