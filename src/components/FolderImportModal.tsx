import React, { useState, useRef, useEffect } from 'react';
import { SchoolInfo, RawFileItem } from '../types';
import { parseFileToMatrix, detectReportType, processRawData, FileReportType, fixMojibake } from '../utils/csvParser';
import { INITIAL_CENSO_SCHOOLS } from '../data/censoSchools';
import { X, FolderOpen, FileSpreadsheet, CheckCircle2, RefreshCw, UploadCloud, Building2, Check, Calendar, AlertCircle } from 'lucide-react';

interface FolderImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingSchools: SchoolInfo[];
  onSchoolsUpdated: (updatedSchools: SchoolInfo[], importedYear?: string) => void;
  defaultYear?: string;
}

interface ParsedFileItem {
  id: string;
  file: File;
  relativePath: string;
  fileName: string;
  folderName: string;
  matrix: string[][];
  detectedType: FileReportType | 'ignore';
  selectedType: FileReportType | 'ignore';
  rowCount: number;
  schoolInep?: string;
  detectedSchoolName?: string;
  selected: boolean;
}

interface SchoolGroup {
  folderName: string;
  schoolInep?: string;
  schoolName: string;
  files: ParsedFileItem[];
}

function normalizeSearchStr(val?: string): string {
  if (!val) return '';
  return fixMojibake(val)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanValidInep(val?: string): string {
  if (!val) return '';
  const norm = normalizeSearchStr(val);
  if (!norm || norm === 'nao informado' || norm === 'sem inep') return '';
  const digits = val.replace(/\D/g, '');
  return digits.length >= 6 ? val.trim() : '';
}

export const FolderImportModal: React.FC<FolderImportModalProps> = ({
  isOpen,
  onClose,
  existingSchools,
  onSchoolsUpdated,
  defaultYear = '2026',
}) => {
  const [isReading, setIsReading] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [schoolGroups, setSchoolGroups] = useState<SchoolGroup[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successSummary, setSuccessSummary] = useState<string | null>(null);
  const [targetYear, setTargetYear] = useState<string>(defaultYear || '2026');

  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setTargetYear(defaultYear || '2026');
      setErrorMsg(null);
      if (schoolGroups.length === 0) {
        setStatusMsg(null);
        setSuccessSummary(null);
      }
    }
  }, [isOpen, defaultYear]);

  if (!isOpen) return null;

  // Auto detect report type from filename or matrix content
  const autoDetectType = (fileName: string, matrix: string[][]): FileReportType | 'ignore' => {
    const normName = fileName.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

    if (normName.includes('jornada') || normName.includes('horas')) {
      return 'jornada_escolar';
    }
    if (normName.includes('relacaoprofissional') || normName.includes('profissional') || normName.includes('docente') || normName.includes('professor')) {
      return 'profissionais';
    }
    if (normName.includes('relacaoaluno') || (normName.includes('aluno') && !normName.includes('turma'))) {
      return 'alunos';
    }
    if (normName.includes('relacaoturma') || (normName.includes('turma') && !normName.includes('aluno'))) {
      return 'turmas';
    }
    if (normName.includes('aee') || normName.includes('vinculo')) {
      return 'vinculos_aee';
    }

    // Matrix content fallback
    const contentDetected = detectReportType(matrix, fileName);
    if (contentDetected !== 'desconhecido') {
      return contentDetected;
    }

    return 'ignore';
  };

  // Inspect file matrix and filename for INEP code (8 digits starting with 27 for AL or any 8 digits) and School Name
  const extractSchoolDetails = (matrix: string[][], fileName: string, folderName: string): { inep?: string; schoolName?: string } => {
    let inep: string | undefined;
    let schoolName: string | undefined;

    // 1. Check folderName or fileName for 8-digit INEP code
    const folderInepMatch = (folderName || '').match(/\b(27\d{6}|\d{8})\b/);
    const fileInepMatch = (fileName || '').match(/\b(27\d{6}|\d{8})\b/);
    if (folderInepMatch) inep = folderInepMatch[1];
    else if (fileInepMatch) inep = fileInepMatch[1];

    if (matrix && Array.isArray(matrix) && matrix.length > 0) {
      // Check first 20 rows for "Código da Escola" / "INEP" or school name
      for (let r = 0; r < Math.min(20, matrix.length); r++) {
        const row = matrix[r];
        if (!row || !Array.isArray(row)) continue;

        for (let c = 0; c < row.length; c++) {
          const cell = row[c];
          if (cell === undefined || cell === null) continue;
          const cleanCell = String(cell).trim();
          if (!cleanCell) continue;

          // Match standalone 8-digit INEP or embedded INEP like "27033414 - GRUPO ESCOLAR LUIZ CUNHA" or "Código da Escola: 27033414"
          if (/^\d{8}$/.test(cleanCell)) {
            if (!inep || cleanCell.startsWith('27')) {
              inep = cleanCell;
            }
          } else {
            const embeddedInep = cleanCell.match(/(?:escola|inep|codigo|código)?[\s:;-]*(27\d{6})\b/i);
            if (embeddedInep && !inep) {
              inep = embeddedInep[1];
            }
          }

          const upperCell = cleanCell.toUpperCase();
          if (
            (upperCell.startsWith('ESCOLA ') ||
              upperCell.startsWith('GRUPO ') ||
              upperCell.startsWith('CRECHE ') ||
              upperCell.startsWith('CENTRO ') ||
              upperCell.startsWith('CMEI ') ||
              upperCell.startsWith('COLEGIO ') ||
              upperCell.startsWith('COLÉGIO ')) &&
            cleanCell.length > 6 &&
            !upperCell.includes('RELACAO DE') &&
            !upperCell.includes('RELAÇÃO DE')
          ) {
            schoolName = cleanCell.toUpperCase();
          } else if (upperCell.includes('NOME DA ESCOLA') && row[c + 1]) {
            const nextVal = String(row[c + 1]).trim();
            if (nextVal.length > 4) {
              schoolName = nextVal.toUpperCase();
            }
          }
        }
      }
    }

    return { inep, schoolName };
  };

  // Match against existingSchools first, then INITIAL_CENSO_SCHOOLS reference catalog
  const findBestMatchingSchool = (inep?: string, detectedName?: string, folderName?: string, fileName?: string): SchoolInfo | undefined => {
    const pool: SchoolInfo[] = [...existingSchools];
    INITIAL_CENSO_SCHOOLS.forEach(refSchool => {
      if (!pool.some(s => s.codigoInep === refSchool.codigoInep || s.id === refSchool.id)) {
        pool.push(refSchool);
      }
    });

    // 1. Exact INEP match
    const validInep = cleanValidInep(inep);
    if (validInep) {
      const byInep = pool.find(s => cleanValidInep(s.codigoInep) === validInep);
      if (byInep) return byInep;
    }

    // 2. Exact normalized name match
    const normDetected = normalizeSearchStr(detectedName);
    const normFolder = normalizeSearchStr(folderName);

    if (normDetected) {
      const exactName = pool.find(
        s => normalizeSearchStr(s.nome) === normDetected || normalizeSearchStr(s.apelido) === normDetected
      );
      if (exactName) return exactName;
    }

    if (normFolder && normFolder !== 'geral') {
      const exactFolder = pool.find(
        s => normalizeSearchStr(s.nome) === normFolder || normalizeSearchStr(s.apelido) === normFolder
      );
      if (exactFolder) return exactFolder;
    }

    // 3. Partial / significant tokens match on detectedName, folderName, or fileName
    const stopWords = new Set([
      'escola', 'grupo', 'escolar', 'municipal', 'mul', 'creche', 'centro', 'educacao',
      'infantil', 'basica', 'ensino', 'de', 'da', 'do', 'dos', 'das', 'e', 'em', 'cmei',
      'colegio', 'relacao', 'alunos', 'aluno', 'profissionais', 'profissional', 'docente',
      'turmas', 'turma', 'jornada', 'vinculos', 'aee', 'censo', 'csv', 'xlsx', 'xls', 'geral'
    ]);

    const candidateText = normDetected || (normFolder !== 'geral' ? normFolder : normalizeSearchStr(fileName));
    if (candidateText) {
      const tokens = candidateText.split(' ').filter(w => w.length >= 3 && !stopWords.has(w) && !/^\d+$/.test(w));
      if (tokens.length > 0) {
        let bestCandidate: SchoolInfo | undefined;
        let bestScore = 0;
        for (const candidate of pool) {
          const candNorm = `${normalizeSearchStr(candidate.nome)} ${normalizeSearchStr(candidate.apelido)}`;
          const matchedCount = tokens.filter(t => candNorm.includes(t)).length;
          const score = matchedCount / tokens.length;
          if (matchedCount >= 1 && score >= 0.6 && matchedCount > bestScore) {
            bestScore = matchedCount;
            bestCandidate = candidate;
          }
        }
        if (bestCandidate) return bestCandidate;
      }
    }

    return undefined;
  };

  const handleFilesSelected = async (rawFiles: Array<{ file: File; customRelativePath?: string }>) => {
    setIsReading(true);
    setErrorMsg(null);
    setStatusMsg('Analisando arquivos e identificando escolas...');
    setSuccessSummary(null);

    const validEntries = rawFiles.filter(({ file }) => {
      const ext = file.name.split('.').pop()?.toLowerCase();
      return (ext === 'csv' || ext === 'xlsx' || ext === 'xls' || ext === 'txt' || ext === 'tsv') && !file.name.startsWith('~$');
    });

    if (validEntries.length === 0) {
      setErrorMsg('Nenhum arquivo .CSV, .XLSX, .XLS ou .TXT/.TSV válido foi encontrado na seleção.');
      setStatusMsg(null);
      setIsReading(false);
      return;
    }

    const parsedItems: ParsedFileItem[] = [];

    for (let i = 0; i < validEntries.length; i++) {
      const { file, customRelativePath } = validEntries[i];
      const relPath = customRelativePath || file.webkitRelativePath || file.name;
      const pathParts = (relPath || '').split(/[/\\]/).filter(p => p && String(p).trim().length > 0);

      // Determine folder name (School Folder)
      let folderName = 'Geral';
      if (pathParts.length > 1) {
        folderName = pathParts[pathParts.length - 2];
      }

      try {
        const matrix = await parseFileToMatrix(file);
        const type = autoDetectType(file.name, matrix);
        const details = extractSchoolDetails(matrix, file.name, folderName);
        const matched = findBestMatchingSchool(details.inep, details.schoolName, folderName, file.name);

        const validItemInep = cleanValidInep(matched?.codigoInep) || cleanValidInep(details.inep);
        parsedItems.push({
          id: `file_${i}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          file,
          relativePath: relPath,
          fileName: file.name,
          folderName,
          matrix,
          detectedType: type,
          selectedType: type,
          rowCount: Math.max(0, (matrix || []).length - 1),
          schoolInep: validItemInep || undefined,
          detectedSchoolName: fixMojibake(matched?.nome || details.schoolName || ''),
          selected: type !== 'ignore',
        });
      } catch (err) {
        console.error('Erro ao ler arquivo da pasta:', file.name, err);
      }
    }

    // Group items intelligently: prioritize school INEP or detected school name so loose files in a single folder group by school!
    const groupsMap = new Map<string, ParsedFileItem[]>();
    parsedItems.forEach(item => {
      const key =
        cleanValidInep(item.schoolInep) ||
        (item.detectedSchoolName ? normalizeSearchStr(item.detectedSchoolName) : '') ||
        item.folderName;
      if (!groupsMap.has(key)) {
        groupsMap.set(key, []);
      }
      groupsMap.get(key)!.push(item);
    });

    const groups: SchoolGroup[] = [];
    groupsMap.forEach((filesInGroup, groupKey) => {
      const inep = cleanValidInep(filesInGroup.find(f => cleanValidInep(f.schoolInep))?.schoolInep) || undefined;
      const detectedName = filesInGroup.find(f => f.detectedSchoolName)?.detectedSchoolName;
      const folderName = filesInGroup[0]?.folderName || 'Geral';

      const matchedSchool = findBestMatchingSchool(inep, detectedName, folderName, filesInGroup[0]?.fileName);
      const finalSchoolName = fixMojibake(
        matchedSchool
          ? matchedSchool.nome
          : detectedName || (folderName !== 'Geral' ? folderName.toUpperCase() : `ESCOLA (${groupKey})`)
      );

      groups.push({
        folderName,
        schoolInep: cleanValidInep(matchedSchool?.codigoInep) || inep,
        schoolName: finalSchoolName,
        files: filesInGroup,
      });
    });

    setSchoolGroups(groups);
    setIsReading(false);
    setStatusMsg(`Leitura concluída! Encontradas ${groups.length} escola(s) com ${parsedItems.length} planilha(s).`);
  };

  const handleFolderInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const list = Array.from<File>(e.target.files).map((file: File) => ({ file }));
      handleFilesSelected(list);
      e.target.value = '';
    }
  };

  const handleLooseFilesInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const list = Array.from<File>(e.target.files).map((file: File) => ({ file }));
      handleFilesSelected(list);
      e.target.value = '';
    }
  };

  // Recursive directory reader for Drag & Drop of folders
  const readEntryRecursively = async (entry: any, parentPath = ''): Promise<Array<{ file: File; customRelativePath: string }>> => {
    if (!entry) return [];
    const currentPath = parentPath ? `${parentPath}/${entry.name}` : entry.name;

    if (entry.isFile) {
      return new Promise(resolve => {
        entry.file(
          (file: File) => resolve([{ file, customRelativePath: currentPath }]),
          () => resolve([])
        );
      });
    }

    if (entry.isDirectory) {
      const dirReader = entry.createReader();
      const allEntries: any[] = [];

      const readBatch = (): Promise<any[]> =>
        new Promise(resolve => {
          dirReader.readEntries(
            (entries: any[]) => resolve(entries || []),
            () => resolve([])
          );
        });

      let batch = await readBatch();
      while (batch.length > 0) {
        allEntries.push(...batch);
        batch = await readBatch();
      }

      const nestedResults = await Promise.all(
        allEntries.map(child => readEntryRecursively(child, currentPath))
      );
      return nestedResults.flat();
    }

    return [];
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();

    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
      const entries: any[] = [];
      for (let i = 0; i < e.dataTransfer.items.length; i++) {
        const item = e.dataTransfer.items[i];
        if (item.webkitGetAsEntry) {
          const entry = item.webkitGetAsEntry();
          if (entry) entries.push(entry);
        }
      }

      if (entries.length > 0) {
        setIsReading(true);
        setStatusMsg('Lendo pastas e subpastas arrastadas...');
        const allDroppedFiles = (await Promise.all(entries.map(ent => readEntryRecursively(ent)))).flat();
        await handleFilesSelected(allDroppedFiles);
        return;
      }
    }

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const list = Array.from<File>(e.dataTransfer.files).map((file: File) => ({ file }));
      await handleFilesSelected(list);
    }
  };

  const toggleFileSelection = (groupIndex: number, fileIndex: number) => {
    setSchoolGroups(prev => {
      const copy = [...prev];
      const g = { ...copy[groupIndex] };
      const fList = [...g.files];
      fList[fileIndex] = { ...fList[fileIndex], selected: !fList[fileIndex].selected };
      g.files = fList;
      copy[groupIndex] = g;
      return copy;
    });
  };

  const changeFileType = (groupIndex: number, fileIndex: number, newType: FileReportType | 'ignore') => {
    setSchoolGroups(prev => {
      const copy = [...prev];
      const g = { ...copy[groupIndex] };
      const fList = [...g.files];
      fList[fileIndex] = {
        ...fList[fileIndex],
        selectedType: newType,
        selected: newType !== 'ignore',
      };
      g.files = fList;
      copy[groupIndex] = g;
      return copy;
    });
  };

  const updateSchoolName = (groupIndex: number, newName: string) => {
    setSchoolGroups(prev => {
      const copy = [...prev];
      copy[groupIndex] = { ...copy[groupIndex], schoolName: newName };
      return copy;
    });
  };

  const updateSchoolInep = (groupIndex: number, newInep: string) => {
    setSchoolGroups(prev => {
      const copy = [...prev];
      copy[groupIndex] = { ...copy[groupIndex], schoolInep: newInep };
      return copy;
    });
  };

  const handleProcessImport = async () => {
    if (schoolGroups.length === 0 || isProcessing) return;

    setIsProcessing(true);
    setErrorMsg(null);
    setStatusMsg('Iniciando consolidação dos relatórios...');

    // Yield to browser UI thread so button state updates cleanly
    await new Promise(resolve => setTimeout(resolve, 25));

    try {
      // Key by stable school.id so schools lacking INEP (e.g. 'Não informado') NEVER collide or overwrite each other
      const updatedSchoolsMap = new Map<string, SchoolInfo>();

      existingSchools.forEach(s => {
        if (s.id) {
          updatedSchoolsMap.set(s.id, {
            ...s,
            datasets: { ...(s.datasets || {}) },
          });
        }
      });

      const effectiveYear = (targetYear || '2026').trim();

      // Step 1: Merge all groups that resolve to the same school so all files of a school are processed together
      const mergedGroupsMap = new Map<
        string,
        {
          schoolInep: string;
          schoolName: string;
          folderName: string;
          catalogMatch?: SchoolInfo;
          existingMatch?: SchoolInfo;
          files: ParsedFileItem[];
        }
      >();

      for (const group of schoolGroups) {
        const selectedFiles = group.files.filter(f => f.selected && f.selectedType !== 'ignore');
        if (selectedFiles.length === 0) continue;

        const groupValidInep = cleanValidInep(group.schoolInep);
        const catalogMatch = findBestMatchingSchool(groupValidInep, group.schoolName, group.folderName, selectedFiles[0]?.fileName);
        const catalogValidInep = cleanValidInep(catalogMatch?.codigoInep);

        let existingMatch: SchoolInfo | undefined;
        for (const s of updatedSchoolsMap.values()) {
          const sValidInep = cleanValidInep(s.codigoInep);
          if (
            (groupValidInep && sValidInep === groupValidInep) ||
            (catalogValidInep && sValidInep === catalogValidInep) ||
            normalizeSearchStr(s.nome) === normalizeSearchStr(group.schoolName)
          ) {
            existingMatch = s;
            break;
          }
        }

        const resolvedInep = (groupValidInep || cleanValidInep(existingMatch?.codigoInep) || catalogValidInep).trim();
        const resolvedName = fixMojibake((group.schoolName || existingMatch?.nome || catalogMatch?.nome || 'Escola Importada').trim());
        const mergeKey = existingMatch?.id || resolvedInep || normalizeSearchStr(resolvedName) || `group_${Math.random()}`;

        if (!mergedGroupsMap.has(mergeKey)) {
          mergedGroupsMap.set(mergeKey, {
            schoolInep: resolvedInep || existingMatch?.codigoInep || '',
            schoolName: resolvedName,
            folderName: group.folderName,
            catalogMatch,
            existingMatch,
            files: [...selectedFiles],
          });
        } else {
          const current = mergedGroupsMap.get(mergeKey)!;
          current.files.push(...selectedFiles);
        }
      }

      if (mergedGroupsMap.size === 0) {
        setErrorMsg('Selecione ao menos um arquivo válido para importar.');
        setIsProcessing(false);
        return;
      }

      let totalSchoolsProcessed = 0;

      // Step 2: Process each merged school dataset
      for (const [, merged] of mergedGroupsMap.entries()) {
        totalSchoolsProcessed++;

        // Combine with any previously imported rawFiles for this school/year (replacing files with the same fileName)
        const existingRawFiles: RawFileItem[] = merged.existingMatch?.datasets?.[effectiveYear]?.rawFiles || [];
        const combinedFilesMap = new Map<string, { fileName: string; type: FileReportType; matrix: string[][]; rowCount: number }>();

        existingRawFiles.forEach(rf => {
          combinedFilesMap.set(rf.fileName.toLowerCase(), {
            fileName: rf.fileName,
            type: rf.type as FileReportType,
            matrix: rf.matrix,
            rowCount: rf.rowCount,
          });
        });

        merged.files.forEach(f => {
          combinedFilesMap.set(f.fileName.toLowerCase(), {
            fileName: f.fileName,
            type: f.selectedType as FileReportType,
            matrix: f.matrix,
            rowCount: f.rowCount,
          });
        });

        const allSchoolFiles = Array.from(combinedFilesMap.values());
        const rawFilesToProcess = allSchoolFiles.map(f => ({
          type: f.type,
          matrix: f.matrix,
        }));

        const processedDataset = processRawData(rawFilesToProcess);
        processedDataset.year = effectiveYear;
        processedDataset.rawFiles = allSchoolFiles;
        processedDataset.rawFilesCount = allSchoolFiles.length;
        processedDataset.lastUpdated = new Date().toISOString();

        const baseSchool = merged.existingMatch || merged.catalogMatch;
        const schoolId = baseSchool?.id || `escola_${cleanValidInep(merged.schoolInep) || Date.now()}_${totalSchoolsProcessed}`;

        const currentDatasets = merged.existingMatch ? { ...(merged.existingMatch.datasets || {}) } : {};
        currentDatasets[effectiveYear] = processedDataset;

        const updatedSchool: SchoolInfo = {
          ...(merged.catalogMatch || {}),
          ...(merged.existingMatch || {}),
          id: schoolId,
          codigoInep: merged.schoolInep,
          nome: merged.schoolName,
          municipio: baseSchool?.municipio || 'Porto de Pedras',
          uf: baseSchool?.uf || 'AL',
          localizacao: baseSchool?.localizacao || 'Urbana',
          dependenciaAdministrativa: baseSchool?.dependenciaAdministrativa || 'Municipal',
          situacaoFuncionamento: baseSchool?.situacaoFuncionamento || 'Em atividade',
          datasets: currentDatasets,
        };

        updatedSchoolsMap.set(schoolId, updatedSchool);
      }

      const finalSchoolsList = Array.from(updatedSchoolsMap.values());
      if (finalSchoolsList.length === 0 || totalSchoolsProcessed === 0) {
        setErrorMsg('Nenhum arquivo válido foi selecionado para importação.');
        setIsProcessing(false);
        return;
      }

      setIsProcessing(false);
      setSchoolGroups([]);
      onSchoolsUpdated(finalSchoolsList, effectiveYear);
      onClose();
    } catch (err: any) {
      console.error('Erro ao consolidar importação:', err);
      setErrorMsg(`Erro ao consolidar arquivos: ${err?.message || 'Verifique os arquivos selecionados.'}`);
      setIsProcessing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      {/* Hidden File Inputs outside clickable areas to prevent event bubbling issues */}
      <input
        type="file"
        ref={(el) => {
          folderInputRef.current = el;
          if (el) {
            el.setAttribute('webkitdirectory', '');
            el.setAttribute('directory', '');
            (el as any).webkitdirectory = true;
          }
        }}
        multiple
        className="hidden"
        onChange={handleFolderInputChange}
      />

      <input
        type="file"
        ref={filesInputRef}
        accept=".csv,.xlsx,.xls,.txt,.tsv"
        multiple
        className="hidden"
        onChange={handleLooseFilesInputChange}
      />

      <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-4xl w-full p-6 text-slate-100 shadow-2xl space-y-5 my-8 max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-800 pb-4 shrink-0 gap-3">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 bg-emerald-500/10 text-emerald-400 rounded-xl flex items-center justify-center border border-emerald-500/20 shrink-0">
              <FolderOpen className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">Importar Pastas de Escolas (Arquivos Educacenso)</h2>
              <p className="text-xs text-slate-400">
                Selecione a pasta geral com as subpastas das escolas ou os arquivos soltos de todas as escolas (.CSV / .XLSX).
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-3 self-end sm:self-auto">
            {/* Target Year Selector */}
            <div className="flex items-center space-x-1.5 bg-slate-800 border border-slate-700 rounded-xl px-3 py-1.5">
              <Calendar className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-xs font-semibold text-slate-300">Ano:</span>
              <select
                value={targetYear}
                onChange={(e) => setTargetYear(e.target.value)}
                className="bg-transparent text-xs font-extrabold text-white focus:outline-hidden cursor-pointer"
              >
                <option value="2024" className="bg-slate-900 text-white">2024</option>
                <option value="2025" className="bg-slate-900 text-white">2025</option>
                <option value="2026" className="bg-slate-900 text-white">2026</option>
                <option value="2027" className="bg-slate-900 text-white">2027</option>
              </select>
            </div>

            <button
              onClick={onClose}
              className="text-slate-400 hover:text-white p-2 rounded-lg hover:bg-slate-800 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content body */}
        <div className="overflow-y-auto space-y-4 flex-1 pr-1">
          {errorMsg && (
            <div className="bg-rose-950/50 border border-rose-500/40 rounded-xl p-3.5 flex items-center space-x-2.5 text-rose-200 text-xs">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Select Folder Area */}
          {schoolGroups.length === 0 && !isReading && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onDrop={handleDrop}
              className="border-2 border-dashed border-emerald-500/30 hover:border-emerald-500/60 bg-emerald-950/10 hover:bg-emerald-950/20 rounded-2xl p-8 sm:p-10 text-center transition flex flex-col items-center justify-center space-y-5"
            >
              <div className="w-16 h-16 bg-emerald-500/10 text-emerald-400 rounded-2xl flex items-center justify-center border border-emerald-500/20 shadow-inner">
                <UploadCloud className="w-8 h-8" />
              </div>

              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-emerald-200">
                  Selecione ou Arraste as Pastas ou Arquivos das Escolas
                </h3>
                <p className="text-xs text-slate-400 max-w-lg mx-auto leading-relaxed">
                  Você pode selecionar uma <strong className="text-slate-200">pasta com subpastas</strong> de cada escola, ou escolher todos os <strong className="text-slate-200">arquivos soltos (.CSV / .XLSX)</strong> de uma única pasta — o sistema agrupa por escola automaticamente!
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => folderInputRef.current?.click()}
                  className="inline-flex items-center space-x-2 bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs px-5 py-3 rounded-xl shadow-lg transition cursor-pointer border border-emerald-400/30"
                >
                  <FolderOpen className="w-4 h-4" />
                  <span>Selecionar Pasta de Escolas no Computador</span>
                </button>

                <button
                  type="button"
                  onClick={() => filesInputRef.current?.click()}
                  className="inline-flex items-center space-x-2 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs px-4 py-3 rounded-xl shadow-md transition cursor-pointer border border-slate-700"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                  <span>Selecionar Arquivos Soltos (.CSV / .XLSX)</span>
                </button>
              </div>
            </div>
          )}

          {/* Loading status */}
          {isReading && (
            <div className="py-12 text-center space-y-3">
              <RefreshCw className="w-8 h-8 text-emerald-400 animate-spin mx-auto" />
              <p className="text-sm font-semibold text-slate-300">{statusMsg}</p>
            </div>
          )}

          {/* Summary Banner */}
          {successSummary && (
            <div className="bg-emerald-950/40 border border-emerald-500/30 rounded-xl p-4 flex items-start space-x-3 text-emerald-200 text-xs leading-relaxed">
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              <div className="flex-1">
                <strong className="font-bold block text-sm text-emerald-300">Importação Concluída!</strong>
                {successSummary}
              </div>
            </div>
          )}

          {/* Grouped Schools List */}
          {schoolGroups.length > 0 && !isReading && (
            <div className="space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                  Escolas Identificadas ({schoolGroups.length})
                </span>
                <div className="flex items-center space-x-3">
                  <button
                    type="button"
                    onClick={() => filesInputRef.current?.click()}
                    className="text-xs text-emerald-400 hover:text-emerald-300 font-semibold underline cursor-pointer"
                  >
                    + Adicionar mais arquivos
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSchoolGroups([]);
                      setSuccessSummary(null);
                      setErrorMsg(null);
                    }}
                    className="text-xs text-slate-400 hover:text-slate-200 underline cursor-pointer"
                  >
                    Limpar seleção
                  </button>
                </div>
              </div>

              {schoolGroups.map((group, gIdx) => (
                <div key={`group_${gIdx}`} className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-800/80 pb-2.5 flex-wrap gap-2">
                    <div className="flex items-center flex-wrap gap-2">
                      <Building2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      <input
                        type="text"
                        value={group.schoolName}
                        onChange={(e) => updateSchoolName(gIdx, e.target.value)}
                        className="bg-slate-900 border border-slate-700/80 rounded-lg px-2.5 py-1 text-sm font-extrabold text-white focus:outline-hidden focus:border-emerald-500 min-w-[260px] sm:min-w-[320px]"
                        placeholder="Nome da Escola"
                      />
                      <div className="flex items-center space-x-1 bg-slate-900 border border-slate-700/80 rounded-lg px-2 py-1">
                        <span className="text-[10px] text-slate-400 font-bold">INEP:</span>
                        <input
                          type="text"
                          value={group.schoolInep || ''}
                          onChange={(e) => updateSchoolInep(gIdx, e.target.value)}
                          placeholder="Opcional"
                          className="bg-transparent text-xs font-mono text-emerald-300 focus:outline-hidden w-20"
                        />
                      </div>
                    </div>
                    <span className="text-[11px] text-slate-400 font-medium">
                      ({group.files.filter(f => f.selected).length}/{group.files.length} arquivos selecionados)
                    </span>
                  </div>

                  {/* Files inside school group */}
                  <div className="space-y-2">
                    {group.files.map((fileItem, fIdx) => (
                      <div
                        key={fileItem.id}
                        className={`flex items-center justify-between p-2.5 rounded-lg border text-xs transition ${
                          fileItem.selected
                            ? 'bg-slate-900/90 border-slate-700 text-slate-200'
                            : 'bg-slate-950/30 border-slate-800/60 text-slate-500 opacity-60'
                        }`}
                      >
                        <div className="flex items-center space-x-3 overflow-hidden">
                          <input
                            type="checkbox"
                            checked={fileItem.selected}
                            onChange={() => toggleFileSelection(gIdx, fIdx)}
                            className="w-4 h-4 rounded-sm border-slate-700 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                          />
                          <FileSpreadsheet className="w-4 h-4 text-emerald-400 shrink-0" />
                          <div className="truncate">
                            <span className="font-semibold text-slate-200 block truncate" title={fileItem.fileName}>
                              {fileItem.fileName}
                            </span>
                            <span className="text-[10px] text-slate-500">
                              {fileItem.rowCount} linhas lidas
                            </span>
                          </div>
                        </div>

                        {/* Dropdown for type classification */}
                        <div className="flex items-center space-x-2 shrink-0">
                          <span className="text-[10px] text-slate-400 hidden sm:inline">Tipo:</span>
                          <select
                            value={fileItem.selectedType}
                            onChange={(e) => changeFileType(gIdx, fIdx, e.target.value as FileReportType | 'ignore')}
                            className="bg-slate-900 border border-slate-700 text-slate-200 font-bold text-xs rounded-lg px-2.5 py-1 focus:outline-hidden focus:border-emerald-500 cursor-pointer"
                          >
                            <option value="jornada_escolar">Jornada Escolar</option>
                            <option value="alunos">Relação de Alunos</option>
                            <option value="profissionais">Relação de Profissionais</option>
                            <option value="turmas">Relação de Turmas</option>
                            <option value="vinculos_aee">Vínculos AEE</option>
                            <option value="ignore">Ignorar Arquivo</option>
                          </select>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-800 pt-4 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs rounded-xl transition cursor-pointer"
          >
            Cancelar
          </button>

          {schoolGroups.length > 0 && (
            <button
              type="button"
              onClick={handleProcessImport}
              disabled={isProcessing}
              className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 text-white font-extrabold text-xs rounded-xl transition shadow-lg flex items-center space-x-2 cursor-pointer border border-emerald-400/30"
            >
              {isProcessing ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Consolidando Dados...</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  <span>Confirmar e Importar {schoolGroups.length} Escola(s) ({targetYear})</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
