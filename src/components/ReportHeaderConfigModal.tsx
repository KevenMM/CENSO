import React, { useState, useEffect } from 'react';
import { ReportHeaderConfig, SignatureConfig } from '../types';
import { X, Image as ImageIcon, Trash2, Plus, Save, RotateCcw, FileText, Check, AlertCircle } from 'lucide-react';

interface ReportHeaderConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: ReportHeaderConfig;
  onSave: (newConfig: ReportHeaderConfig) => void;
  schoolName?: string;
  codigoInep?: string;
}

export const DEFAULT_HEADER_CONFIG: ReportHeaderConfig = {
  line1: 'ESTADO DE ALAGOAS',
  line2: 'PREFEITURA MUNICIPAL DE PORTO DE PEDRAS',
  line3: 'SECRETARIA MUNICIPAL DE EDUCAÇÃO',
  line4: 'CENSO ESCOLAR - 2026',
  line5: '',
  footerText: '',
  showSignaturesInPdf: true,
  fontFamily: 'times',
  fontSize: '11',
  leftLogoUrl: '',
  rightLogoUrl: '',
  signatures: [
    { id: 'sig1', name: '', role: 'DIREÇÃO ESCOLAR', document: '' },
    { id: 'sig2', name: '', role: 'SECRETARIA MUNICIPAL DE EDUCAÇÃO', document: '' }
  ]
};

export const ReportHeaderConfigModal: React.FC<ReportHeaderConfigModalProps> = ({
  isOpen,
  onClose,
  config,
  onSave,
  schoolName = 'ESCOLA MUNICIPAL',
  codigoInep = ''
}) => {
  const [formConfig, setFormConfig] = useState<ReportHeaderConfig>(() => ({
    ...DEFAULT_HEADER_CONFIG,
    ...config,
    signatures: config?.signatures?.length ? config.signatures : DEFAULT_HEADER_CONFIG.signatures
  }));
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setFormConfig({
        ...DEFAULT_HEADER_CONFIG,
        ...config,
        signatures: config?.signatures?.length ? config.signatures : DEFAULT_HEADER_CONFIG.signatures
      });
      setFeedbackMsg(null);
      setConfirmReset(false);
      setSavedSuccess(false);
    }
  }, [isOpen, config]);

  if (!isOpen) return null;

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>, side: 'left' | 'right') => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 3 * 1024 * 1024) {
      setFeedbackMsg('A imagem selecionada é muito grande. Escolha uma imagem de até 3MB.');
      return;
    }

    setFeedbackMsg(null);
    const reader = new FileReader();
    reader.onload = (evt) => {
      const base64 = evt.target?.result as string;
      setFormConfig(prev => ({
        ...prev,
        [side === 'left' ? 'leftLogoUrl' : 'rightLogoUrl']: base64
      }));
    };
    reader.readAsDataURL(file);
  };

  const removeLogo = (side: 'left' | 'right') => {
    setFormConfig(prev => ({
      ...prev,
      [side === 'left' ? 'leftLogoUrl' : 'rightLogoUrl']: ''
    }));
  };

  const handleAddSignature = () => {
    if (formConfig.signatures.length >= 4) {
      setFeedbackMsg('Limite máximo de 4 assinaturas por relatório.');
      return;
    }
    setFeedbackMsg(null);
    const newSig: SignatureConfig = {
      id: `sig_${Date.now()}`,
      name: '',
      role: 'RESPONSÁVEL TÉCNICO',
      document: ''
    };
    setFormConfig(prev => ({
      ...prev,
      signatures: [...prev.signatures, newSig]
    }));
  };

  const handleRemoveSignature = (id: string) => {
    setFormConfig(prev => ({
      ...prev,
      signatures: prev.signatures.filter(s => s.id !== id)
    }));
  };

  const handleUpdateSignature = (id: string, field: keyof SignatureConfig, val: string) => {
    setFormConfig(prev => ({
      ...prev,
      signatures: prev.signatures.map(s => s.id === id ? { ...s, [field]: val } : s)
    }));
  };

  const handleResetToDefault = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    setFormConfig({ ...DEFAULT_HEADER_CONFIG });
    setConfirmReset(false);
    setFeedbackMsg(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(formConfig);
    setSavedSuccess(true);
    setTimeout(() => {
      setSavedSuccess(false);
      onClose();
    }, 500);
  };

  const defaultLine5 = schoolName + (codigoInep ? ` (INEP: ${codigoInep})` : '');
  const previewFooter = (formConfig.footerText || '').trim() || `Censo Escolar - ${formConfig.line5 || defaultLine5}`;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-3xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        
        {/* Modal Header */}
        <div className="bg-slate-900 text-white p-5 flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 bg-blue-600/30 text-blue-400 rounded-xl border border-blue-500/30">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white">Personalizar Cabeçalho, Rodapé e Assinaturas</h2>
              <p className="text-xs text-slate-400">Configure o timbrado da escola, brasões e rodapé oficial de todos os relatórios PDF</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Form Scrollable */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6 text-slate-800">
          
          {feedbackMsg && (
            <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{feedbackMsg}</span>
            </div>
          )}

          {/* Live Preview Box */}
          <div className="space-y-2">
            <label className="text-xs font-bold uppercase tracking-wider text-slate-600">Pré-Visualização do Timbrado e Rodapé</label>
            <div className="bg-slate-50 border-2 border-dashed border-slate-300 rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-start justify-between gap-4">
                {/* Left Logo */}
                <div className="w-16 h-16 shrink-0 border border-slate-200 rounded-xl bg-white flex items-center justify-center overflow-hidden">
                  {formConfig.leftLogoUrl ? (
                    <img src={formConfig.leftLogoUrl} alt="Logo Esquerda" className="max-w-full max-h-full object-contain" />
                  ) : (
                    <span className="text-[10px] text-slate-400 text-center font-semibold">Logo Esquerda</span>
                  )}
                </div>

                {/* Center Header Text */}
                <div 
                  className="flex-1 text-center space-y-0.5 leading-tight"
                  style={{
                    fontFamily: formConfig.fontFamily === 'times' ? 'Times New Roman, serif' : formConfig.fontFamily === 'courier' ? 'Courier, monospace' : 'Arial, sans-serif',
                    fontSize: formConfig.fontSize === '10' ? '10px' : formConfig.fontSize === '12' ? '12px' : '11px'
                  }}
                >
                  <p className="font-bold uppercase text-slate-900">{formConfig.line1 || 'ESTADO DE ALAGOAS'}</p>
                  <p className="font-bold uppercase text-slate-900">{formConfig.line2 || 'PREFEITURA MUNICIPAL DE PORTO DE PEDRAS'}</p>
                  <p className="font-bold uppercase text-slate-900">{formConfig.line3 || 'SECRETARIA MUNICIPAL DE EDUCAÇÃO'}</p>
                  <p className="font-bold uppercase text-blue-900 mt-1">{formConfig.line4 || 'CENSO ESCOLAR - 2026'}</p>
                  <p className="font-bold uppercase text-slate-800">{formConfig.line5 || defaultLine5}</p>
                </div>

                {/* Right Logo */}
                <div className="w-16 h-16 shrink-0 border border-slate-200 rounded-xl bg-white flex items-center justify-center overflow-hidden">
                  {formConfig.rightLogoUrl ? (
                    <img src={formConfig.rightLogoUrl} alt="Logo Direita" className="max-w-full max-h-full object-contain" />
                  ) : (
                    <span className="text-[10px] text-slate-400 text-center font-semibold">Logo Direita</span>
                  )}
                </div>
              </div>

              <div className="pt-2 border-t border-slate-300/80 flex items-center justify-between text-[10px] text-slate-500">
                <span className="truncate">{previewFooter}</span>
                <span className="shrink-0 ml-2 font-semibold">Página 1 de 1</span>
              </div>
            </div>
          </div>

          {/* Logotypes Section */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              <ImageIcon className="w-4 h-4 text-blue-600" />
              <span>Logotipos do Cabeçalho (Esquerda e Direita)</span>
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Left Logo Control */}
              <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 space-y-2">
                <span className="text-xs font-bold text-slate-800">Brasão / Logo Esquerda</span>
                <div className="flex items-center space-x-3">
                  <input
                    type="file"
                    accept="image/*"
                    id="leftLogoInputModal"
                    className="hidden"
                    onChange={(e) => handleImageUpload(e, 'left')}
                  />
                  <label
                    htmlFor="leftLogoInputModal"
                    className="px-3 py-1.5 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-xl border border-blue-200 text-xs font-bold transition cursor-pointer"
                  >
                    {formConfig.leftLogoUrl ? 'Alterar Imagem' : 'Carregar Imagem'}
                  </label>
                  {formConfig.leftLogoUrl && (
                    <button
                      type="button"
                      onClick={() => removeLogo('left')}
                      className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg transition cursor-pointer"
                      title="Remover Imagem"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Right Logo Control */}
              <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 space-y-2">
                <span className="text-xs font-bold text-slate-800">Selo / Logo Direita</span>
                <div className="flex items-center space-x-3">
                  <input
                    type="file"
                    accept="image/*"
                    id="rightLogoInputModal"
                    className="hidden"
                    onChange={(e) => handleImageUpload(e, 'right')}
                  />
                  <label
                    htmlFor="rightLogoInputModal"
                    className="px-3 py-1.5 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-xl border border-blue-200 text-xs font-bold transition cursor-pointer"
                  >
                    {formConfig.rightLogoUrl ? 'Alterar Imagem' : 'Carregar Imagem'}
                  </label>
                  {formConfig.rightLogoUrl && (
                    <button
                      type="button"
                      onClick={() => removeLogo('right')}
                      className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg transition cursor-pointer"
                      title="Remover Imagem"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Typography & Font Settings */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Fonte do Documento PDF</label>
              <select
                value={formConfig.fontFamily}
                onChange={(e) => setFormConfig({ ...formConfig, fontFamily: e.target.value as any })}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-medium focus:ring-2 focus:ring-blue-500 outline-none"
              >
                <option value="times">Times New Roman (Serifada Clássica)</option>
                <option value="helvetica">Helvetica / Arial (Moderna Sem Serifa)</option>
                <option value="courier">Courier (Monoespaçada)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Tamanho da Fonte</label>
              <select
                value={formConfig.fontSize}
                onChange={(e) => setFormConfig({ ...formConfig, fontSize: e.target.value as any })}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-medium focus:ring-2 focus:ring-blue-500 outline-none"
              >
                <option value="10">Fonte 10 pt (Compacta)</option>
                <option value="11">Fonte 11 pt (Padrão Oficial)</option>
                <option value="12">Fonte 12 pt (Destaque Ampliado)</option>
              </select>
            </div>
          </div>

          {/* Lines & Footer Customization */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">Textos do Cabeçalho e Rodapé da Escola</h3>
            
            <div className="space-y-2 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 mb-0.5">Linha 1 (Estado / Órgão Superior)</label>
                <input
                  type="text"
                  value={formConfig.line1}
                  onChange={(e) => setFormConfig({ ...formConfig, line1: e.target.value })}
                  placeholder="Ex: ESTADO DE ALAGOAS"
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-xl font-bold uppercase text-xs"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-600 mb-0.5">Linha 2 (Prefeitura / Ente)</label>
                <input
                  type="text"
                  value={formConfig.line2}
                  onChange={(e) => setFormConfig({ ...formConfig, line2: e.target.value })}
                  placeholder="Ex: PREFEITURA MUNICIPAL DE PORTO DE PEDRAS"
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-xl font-bold uppercase text-xs"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-600 mb-0.5">Linha 3 (Secretaria)</label>
                <input
                  type="text"
                  value={formConfig.line3}
                  onChange={(e) => setFormConfig({ ...formConfig, line3: e.target.value })}
                  placeholder="Ex: SECRETARIA MUNICIPAL DE EDUCAÇÃO"
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-xl font-bold uppercase text-xs"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-600 mb-0.5">Linha 4 (Título do Documento / Programa)</label>
                <input
                  type="text"
                  value={formConfig.line4}
                  onChange={(e) => setFormConfig({ ...formConfig, line4: e.target.value })}
                  placeholder="Ex: CENSO ESCOLAR - 2026"
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-xl font-bold uppercase text-xs text-blue-900"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-600 mb-0.5">Linha 5 (Nome da Escola e INEP — deixe em branco para usar a escola selecionada)</label>
                <input
                  type="text"
                  value={formConfig.line5}
                  onChange={(e) => setFormConfig({ ...formConfig, line5: e.target.value })}
                  placeholder={`Padrão automático: ${defaultLine5}`}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-xl font-bold uppercase text-xs"
                />
              </div>

              <div className="pt-1">
                <label className="block font-semibold text-slate-700 mb-0.5">
                  Texto do Rodapé da Escola (aparece na parte inferior de cada página do PDF)
                </label>
                <input
                  type="text"
                  value={formConfig.footerText || ''}
                  onChange={(e) => setFormConfig({ ...formConfig, footerText: e.target.value })}
                  placeholder="Ex: Escola Municipal José Aloísio da Cunha • Rua Principal, s/n • Tel: (82) 99999-0000"
                  className="w-full px-3 py-1.5 border border-blue-300 bg-blue-50/40 rounded-xl font-medium text-xs"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Se deixado em branco, o rodapé mostrará automaticamente o nome da escola, INEP e numeração de páginas.
                </p>
              </div>
            </div>
          </div>

          {/* Signatures Section */}
          <div className="space-y-3 pt-2 border-t border-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">Quadros de Assinatura nos Relatórios</h3>
                <label className="inline-flex items-center gap-2 mt-1 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formConfig.showSignaturesInPdf !== false}
                    onChange={(e) => setFormConfig({ ...formConfig, showSignaturesInPdf: e.target.checked })}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>Imprimir linhas de assinatura ao final dos relatórios PDF de Burocracia</span>
                </label>
              </div>
              <button
                type="button"
                onClick={handleAddSignature}
                className="flex items-center space-x-1 px-3 py-1 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-xl text-xs font-bold border border-blue-200 transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Adicionar Assinatura</span>
              </button>
            </div>

            <div className="space-y-3">
              {formConfig.signatures.map((sig, idx) => (
                <div key={sig.id || idx} className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-2 relative">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-blue-900">Assinatura #{idx + 1}</span>
                    {formConfig.signatures.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveSignature(sig.id)}
                        className="p-1 text-slate-400 hover:text-red-600 transition cursor-pointer"
                        title="Remover Assinatura"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">Cargo / Função (Ex: DIREÇÃO ESCOLAR)</label>
                      <input
                        type="text"
                        value={sig.role}
                        onChange={(e) => handleUpdateSignature(sig.id, 'role', e.target.value)}
                        placeholder="Ex: DIREÇÃO ESCOLAR"
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-bold uppercase"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">Nome do Responsável (Opcional)</label>
                      <input
                        type="text"
                        value={sig.name}
                        onChange={(e) => handleUpdateSignature(sig.id, 'name', e.target.value)}
                        placeholder="Ex: Maria das Graças Silva"
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-medium"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">Documento / Matrícula (Opcional)</label>
                      <input
                        type="text"
                        value={sig.document || ''}
                        onChange={(e) => handleUpdateSignature(sig.id, 'document', e.target.value)}
                        placeholder="Ex: Portaria nº 045/2025"
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-medium"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Footer Actions */}
          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleResetToDefault}
                className={`flex items-center space-x-1 px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                  confirmReset
                    ? 'bg-red-600 text-white hover:bg-red-700'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{confirmReset ? 'Clique novamente para confirmar' : 'Restaurar Padrão'}</span>
              </button>
              {confirmReset && (
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="text-xs text-slate-500 hover:text-slate-800 px-2 py-1 cursor-pointer"
                >
                  Cancelar
                </button>
              )}
            </div>

            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 border border-slate-300 hover:bg-slate-100 rounded-xl text-xs font-bold text-slate-700 transition cursor-pointer"
              >
                Cancelar
              </button>

              <button
                type="submit"
                className="flex items-center space-x-1.5 px-5 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold transition shadow-md cursor-pointer"
              >
                {savedSuccess ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-300" />
                    <span>Salvo!</span>
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    <span>Salvar Configuração</span>
                  </>
                )}
              </button>
            </div>
          </div>

        </form>

      </div>
    </div>
  );
};
