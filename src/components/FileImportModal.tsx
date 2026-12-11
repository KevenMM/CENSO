import React, { useState, useEffect } from 'react';
import { SchoolDataset } from '../types';
import { parseFileToMatrix, detectReportType, processRawData, FileReportType, fixMojibake } from '../utils/csvParser';
import { X, UploadCloud, FileSpreadsheet, CheckCircle2, AlertCircle, RefreshCw, FileText } from 'lucide-react';

interface FileImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  schoolName: string;
  selectedYear: string;
  currentDataset?: SchoolDataset;
  allDatasets?: Record<string, SchoolDataset>;
  onDatasetImported: (year: string, dataset: SchoolDataset) => void;
}

interface LoadedFileItem {
  fileName: string;
  type: FileReportType;
  matrix: string[][];
  rowCount: number;
  fromStorage?: boolean;
}

export const FileImportModal: React.FC<FileImportModalProps> = ({
  isOpen,
  onClose,
  schoolName,
  selectedYear,
  currentDataset,
  allDatasets,
  onDatasetImported
}) => {
  const [loadedFiles, setLoadedFiles] = useState<LoadedFileItem[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [targetYear, setTargetYear] = useState(selectedYear);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Sync loaded files when modal opens or year changes
  useEffect(() => {
    if (isOpen) {
      setTargetYear(selectedYear);
      setErrorMsg(null);
      const datasetForYear = allDatasets?.[selectedYear] || currentDataset;
      if (datasetForYear?.rawFiles && datasetForYear.rawFiles.length > 0) {
        setLoadedFiles(datasetForYear.rawFiles.map(rf => ({
          fileName: rf.fileName,
          type: rf.type as FileReportType,
          matrix: rf.matrix,
          rowCount: rf.rowCount,
          fromStorage: true
        })));
      } else {
        setLoadedFiles([]);
      }
    }
  }, [isOpen, selectedYear, currentDataset, allDatasets]);

  // Sync files if user changes targetYear in input
  const handleYearChange = (newYear: string) => {
    setTargetYear(newYear);
    setErrorMsg(null);
    const yr = newYear.trim();
    if (yr && allDatasets?.[yr]?.rawFiles && allDatasets[yr].rawFiles!.length > 0) {
      setLoadedFiles(prev => {
        const userDropped = prev.filter(f => !f.fromStorage);
        const stored = allDatasets[yr].rawFiles!.map(rf => ({
          fileName: rf.fileName,
          type: rf.type as FileReportType,
          matrix: rf.matrix,
          rowCount: rf.rowCount,
          fromStorage: true
        }));
        const merged = [...stored];
        userDropped.forEach(u => {
          const idx = merged.findIndex(m => m.fileName.toLowerCase() === u.fileName.toLowerCase());
          if (idx !== -1) merged[idx] = u;
          else merged.push(u);
        });
        return merged;
      });
    } else {
      // Clear stale files loaded from another year's storage while preserving newly dropped files
      setLoadedFiles(prev => prev.filter(f => !f.fromStorage));
    }
  };

  if (!isOpen) return null;

  const handleFileDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.dataTransfer.files) {
      await processFilesList(Array.from(e.dataTransfer.files));
    }
  };

  const handleFileInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      await processFilesList(Array.from(e.target.files));
      e.target.value = '';
    }
  };

  const processFilesList = async (files: File[]) => {
    setIsProcessing(true);
    setErrorMsg(null);

    const newItems: LoadedFileItem[] = [];
    const validFiles = files.filter(f => !f.name.startsWith('~$'));

    for (const file of validFiles) {
      try {
        const matrix = await parseFileToMatrix(file);
        const type = detectReportType(matrix, file.name);
        newItems.push({
          fileName: file.name,
          type,
          matrix,
          rowCount: Math.max(0, matrix.length - 1),
          fromStorage: false
        });
      } catch (err) {
        console.error('Erro ao ler arquivo:', file.name, err);
        setErrorMsg(`Não foi possível processar o arquivo: ${file.name}`);
      }
    }

    setLoadedFiles(prev => {
      let updated = [...prev];
      for (const newItem of newItems) {
        // Replace file if same file name exists (case-insensitive), otherwise add as new file
        const existingIdx = updated.findIndex(item => item.fileName.toLowerCase() === newItem.fileName.toLowerCase());
        if (existingIdx !== -1) {
          updated[existingIdx] = newItem;
        } else {
          updated.push(newItem);
        }
      }
      return updated;
    });

    setIsProcessing(false);
  };

  const removeFile = (index: number) => {
    setLoadedFiles(prev => prev.filter((_, i) => i !== index));
  };

  const changeFileType = (index: number, newType: FileReportType) => {
    setLoadedFiles(prev => {
      const copy = [...prev];
      copy[index] = { ...copy[index], type: newType };
      return copy;
    });
  };

  const handleFinalImport = () => {
    if (loadedFiles.length === 0) return;

    setIsProcessing(true);
    try {
      const yr = targetYear.trim() || selectedYear;
      const processed = processRawData(loadedFiles.map(f => ({ type: f.type, matrix: f.matrix })));
      processed.year = yr;
      processed.rawFiles = loadedFiles.map(f => ({
        fileName: f.fileName,
        type: f.type,
        matrix: f.matrix,
        rowCount: f.rowCount
      }));
      processed.rawFilesCount = loadedFiles.length;

      onDatasetImported(processed.year, processed);
      setIsProcessing(false);
      onClose();
    } catch (err) {
      console.error('Erro no processamento final:', err);
      setErrorMsg('Erro ao consolidar os relatórios. Verifique a estrutura dos arquivos.');
      setIsProcessing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-2xl p-6 text-slate-800 shadow-xl relative animate-in fade-in zoom-in-95">
        
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center space-x-3 mb-4">
          <div className="p-2.5 bg-blue-50 text-blue-600 rounded-xl border border-blue-100">
            <UploadCloud className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">Importar Relatórios (CSV ou Excel)</h2>
            <p className="text-xs text-slate-500">
              Escola: <span className="text-blue-600 font-semibold">{fixMojibake(schoolName)}</span>
            </p>
          </div>
        </div>

        {/* Year configuration */}
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 mb-4 flex flex-wrap items-center justify-between gap-2">
          <label className="text-xs font-semibold text-slate-700">
            Ano Letivo de Destino dos Dados:
          </label>
          <div className="flex items-center space-x-1.5">
            {['2024', '2025', '2026', '2027'].map((yr) => (
              <button
                key={yr}
                type="button"
                onClick={() => handleYearChange(yr)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer border ${
                  targetYear === yr
                    ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                }`}
              >
                {yr}
              </button>
            ))}
            <input
              type="text"
              value={targetYear}
              onChange={(e) => handleYearChange(e.target.value)}
              placeholder="Outro"
              className="w-16 bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs text-center font-extrabold text-slate-900 focus:outline-none focus:border-blue-500"
              title="Digite um ano específico se for diferente das opções acima"
            />
          </div>
        </div>

        {/* Dropzone */}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleFileDrop}
          className="border-2 border-dashed border-slate-300 hover:border-blue-500 bg-slate-50/70 hover:bg-blue-50/30 rounded-2xl p-6 text-center transition-all cursor-pointer relative group"
        >
          <input
            type="file"
            multiple
            accept=".csv,.xlsx,.xls,.txt,.tsv"
            onChange={handleFileInput}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
          <div className="flex flex-col items-center justify-center space-y-2">
            <div className="p-3 bg-white border border-slate-200 group-hover:border-blue-300 group-hover:text-blue-600 rounded-full text-slate-500 transition-colors shadow-xs">
              <FileSpreadsheet className="w-7 h-7" />
            </div>
            <p className="text-xs font-semibold text-slate-800">
              Arraste e solte arquivos <span className="text-blue-600 font-bold">.csv</span>, <span className="text-blue-600 font-bold">.xlsx</span> ou relatório <span className="text-blue-600 font-bold">Jornada Escolar</span>
            </p>
            <p className="text-[11px] text-slate-500">
              Suporta relatórios do Educacenso, Alunos, Profissionais, Turmas e Jornada Escolar
            </p>
          </div>
        </div>

        {errorMsg && (
          <div className="mt-3 p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs flex items-center space-x-2">
            <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* File List */}
        {loadedFiles.length > 0 && (
          <div className="mt-4 space-y-2 max-h-52 overflow-y-auto pr-1">
            <p className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
              Arquivos Selecionados ({loadedFiles.length}):
            </p>

            {loadedFiles.map((item, idx) => (
              <div
                key={idx}
                className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 flex items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-center space-x-2.5 min-w-0">
                  <FileText className="w-4 h-4 text-blue-600 shrink-0" />
                  <div className="truncate">
                    <p className="font-semibold text-slate-800 truncate">{item.fileName}</p>
                    <p className="text-slate-500 text-[11px]">
                      {item.rowCount} registros identificados
                    </p>
                  </div>
                </div>

                <div className="flex items-center space-x-2 shrink-0">
                  <select
                    value={item.type}
                    onChange={(e) => changeFileType(idx, e.target.value as FileReportType)}
                    className="bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                  >
                    <option value="alunos">Alunos & Matrículas</option>
                    <option value="jornada_escolar">Jornada Escolar (Alunos + Turmas)</option>
                    <option value="profissionais">Profissionais Escolares</option>
                    <option value="turmas">Turmas & Horários</option>
                    <option value="vinculos_aee">Vínculos AEE / Adicionais</option>
                    <option value="desconhecido">Outro / Desconhecido</option>
                  </select>

                  <button
                    onClick={() => removeFile(idx)}
                    className="p-1 hover:bg-slate-200 text-slate-500 hover:text-red-600 rounded-lg transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Footer buttons */}
        <div className="mt-5 pt-4 border-t border-slate-200 flex items-center justify-between">
          <p className="text-[11px] text-slate-500">
            Processamento local e seguro no seu navegador.
          </p>

          <div className="flex items-center space-x-2">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100 transition-colors"
            >
              Cancelar
            </button>
            <button
              disabled={loadedFiles.length === 0 || isProcessing}
              onClick={handleFinalImport}
              className="flex items-center space-x-1.5 px-5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white transition-colors shadow-xs"
            >
              {isProcessing ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Processando...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Consolidar Relatórios ({loadedFiles.length})</span>
                </>
              )}
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};
