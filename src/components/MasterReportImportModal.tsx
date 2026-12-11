import React, { useState, useEffect } from 'react';
import { SchoolInfo } from '../types';
import { parseFileToMatrix } from '../utils/csvParser';
import { isMasterReport, parseMasterReport, MasterReportParseResult } from '../utils/masterReportParser';
import { FileSpreadsheet, Upload, CheckCircle2, AlertTriangle, Building2, ShieldCheck, X } from 'lucide-react';

interface MasterReportImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingSchools: SchoolInfo[];
  onSchoolsImported: (updatedSchools: SchoolInfo[], importedYear: string) => void;
}

export const MasterReportImportModal: React.FC<MasterReportImportModalProps> = ({
  isOpen,
  onClose,
  existingSchools,
  onSchoolsImported,
}) => {
  const [file, setFile] = useState<File | null>(null);
  const [parseResult, setParseResult] = useState<MasterReportParseResult | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setFile(null);
      setParseResult(null);
      setErrorMessage(null);
      setIsProcessing(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    e.target.value = '';
    if (!selectedFile) return;
    processFile(selectedFile);
  };

  const processFile = async (selectedFile: File) => {
    setFile(selectedFile);
    setErrorMessage(null);
    setIsProcessing(true);

    try {
      const matrix = await parseFileToMatrix(selectedFile);
      if (!isMasterReport(matrix)) {
        setErrorMessage(
          'O arquivo selecionado não parece ser um Relatório de Acompanhamento de Coleta do Educacenso. Verifique se o arquivo possui colunas como "Código da escola", "Situação de Funcionamento" e "Data de Referência".'
        );
        setParseResult(null);
        setIsProcessing(false);
        return;
      }

      const result = parseMasterReport(matrix, existingSchools);
      if (result.totalImported === 0) {
        setErrorMessage('Nenhuma escola foi identificada no arquivo.');
        setParseResult(null);
      } else {
        setParseResult(result);
      }
    } catch (err: any) {
      console.error('Erro ao ler arquivo mestre:', err);
      setErrorMessage('Falha ao ler o arquivo: ' + (err.message || 'Formato inválido.'));
      setParseResult(null);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleConfirmImport = () => {
    if (!parseResult) return;

    onSchoolsImported(parseResult.schools, parseResult.year);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl border border-slate-200 overflow-hidden my-8">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center space-x-3">
            <div className="p-2 bg-blue-600/30 text-blue-400 rounded-xl border border-blue-500/30">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold leading-tight">Importar Relatório Mestre de Coleta</h2>
              <p className="text-xs text-slate-400">
                Acompanhamento do Censo Escolar (Carregamento Geral de Escolas)
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-5">
          {/* Instructions Box */}
          <div className="p-4 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-900 leading-relaxed">
            <p className="font-bold flex items-center space-x-1.5 mb-1 text-blue-950">
              <ShieldCheck className="w-4 h-4 text-blue-600" />
              <span>Arquivo Geral do Município (Arquivo Mestre)</span>
            </p>
            Anexe a planilha em formato <strong className="font-semibold text-blue-950">.CSV ou .XLSX</strong> do 
            Relatório de Acompanhamento de Coleta do Educacenso. Ao enviar este arquivo, o sistema irá cadastrar e atualizar automaticamente todas as 
            escolas do município, com seus respectivos códigos INEP, situação de funcionamento (em atividade, paralisada, extinta), telefone, e-mail e gestor.
          </div>

          {/* Upload Area */}
          <div className="border-2 border-dashed border-slate-300 hover:border-blue-500 rounded-2xl p-6 text-center bg-slate-50 hover:bg-blue-50/40 transition-all cursor-pointer relative">
            <input
              type="file"
              accept=".csv,.xlsx,.xls,.txt,.tsv"
              onChange={handleFileChange}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />
            <div className="flex flex-col items-center justify-center space-y-2">
              <div className="p-3 bg-white rounded-2xl shadow-xs border border-slate-200 text-blue-600">
                <FileSpreadsheet className="w-8 h-8" />
              </div>
              <p className="text-sm font-bold text-slate-800">
                {file ? file.name : 'Clique para selecionar ou arraste o relatório mestre (.csv ou .xlsx)'}
              </p>
              <p className="text-xs text-slate-500">
                Modelo: Relatório de Acompanhamento de Coleta - Educacenso / Inep
              </p>
            </div>
          </div>

          {/* Error Message */}
          {errorMessage && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-start space-x-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <div>{errorMessage}</div>
            </div>
          )}

          {/* Loading Indicator */}
          {isProcessing && (
            <div className="py-8 text-center text-xs text-slate-500 flex flex-col items-center justify-center space-y-2">
              <div className="w-6 h-6 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
              <span>Processando dados do relatório mestre...</span>
            </div>
          )}

          {/* Preview Results */}
          {parseResult && (
            <div className="space-y-4 pt-2">
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl">
                <div className="flex items-center space-x-2 text-emerald-900 font-extrabold text-sm mb-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                  <span>
                    Relatório Mestre Identificado! {parseResult.totalImported} escolas mapeadas (Ano {parseResult.year})
                  </span>
                </div>

                {/* Status Badges */}
                <div className="grid grid-cols-3 gap-3">
                  <div className="bg-white p-3 rounded-xl border border-emerald-200/80 text-center shadow-2xs">
                    <p className="text-xs text-slate-500 font-medium">Em Atividade</p>
                    <p className="text-xl font-extrabold text-emerald-600">{parseResult.countActive}</p>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-amber-200/80 text-center shadow-2xs">
                    <p className="text-xs text-slate-500 font-medium">Paralisadas</p>
                    <p className="text-xl font-extrabold text-amber-600">{parseResult.countPaused}</p>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-rose-200/80 text-center shadow-2xs">
                    <p className="text-xs text-slate-500 font-medium">Extintas</p>
                    <p className="text-xl font-extrabold text-rose-600">{parseResult.countExtinct}</p>
                  </div>
                </div>
              </div>

              {/* Schools Table Preview */}
              <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100 text-slate-700 font-bold sticky top-0 border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-3">INEP</th>
                      <th className="py-2 px-3">Escola</th>
                      <th className="py-2 px-3">Situação</th>
                      <th className="py-2 px-3">Localização</th>
                      <th className="py-2 px-3">Forma Coleta</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {parseResult.schools.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50">
                        <td className="py-1.5 px-3 font-mono text-[11px] text-slate-600">
                          {s.codigoInep || 'Sem INEP'}
                        </td>
                        <td className="py-1.5 px-3 font-bold text-slate-900 truncate max-w-xs">
                          {s.nome}
                        </td>
                        <td className="py-1.5 px-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              s.situacaoFuncionamento?.toLowerCase().includes('atividade')
                                ? 'bg-emerald-100 text-emerald-800'
                                : s.situacaoFuncionamento?.toLowerCase().includes('paralisad')
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {s.situacaoFuncionamento || 'Desconhecida'}
                          </span>
                        </td>
                        <td className="py-1.5 px-3 text-slate-600">{s.localizacao || 'Urbana'}</td>
                        <td className="py-1.5 px-3 text-slate-500">{s.formaColeta || 'Não iniciou'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
          <button
            onClick={onClose}
            className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 rounded-xl hover:bg-slate-200/70 transition-colors cursor-pointer"
          >
            Cancelar
          </button>
          <button
            onClick={handleConfirmImport}
            disabled={!parseResult || isProcessing}
            className={`px-5 py-2.5 text-xs font-extrabold text-white rounded-xl shadow-md transition-all flex items-center space-x-2 cursor-pointer ${
              parseResult && !isProcessing
                ? 'bg-blue-600 hover:bg-blue-700 hover:shadow-lg'
                : 'bg-slate-300 cursor-not-allowed opacity-60'
            }`}
          >
            <Upload className="w-4 h-4" />
            <span>Confirmar e Cadastrar Escolas Mestre</span>
          </button>
        </div>
      </div>
    </div>
  );
};
