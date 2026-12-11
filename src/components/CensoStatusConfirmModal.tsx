import React from 'react';
import { AlertTriangle, CheckCircle, X } from 'lucide-react';

interface CensoStatusConfirmModalProps {
  isOpen: boolean;
  schoolName: string;
  currentStatus: string;
  targetStatus: string;
  onConfirm: () => void;
  onClose: () => void;
}

export const CensoStatusConfirmModal: React.FC<CensoStatusConfirmModalProps> = ({
  isOpen,
  schoolName,
  currentStatus,
  targetStatus,
  onConfirm,
  onClose
}) => {
  if (!isOpen) return null;

  const isParalyzing = targetStatus === 'Paralisada';
  const isActivating = targetStatus === 'Em atividade';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        
        {/* Header */}
        <div className={`p-4 text-white flex items-center justify-between ${
          isParalyzing ? 'bg-amber-600' : isActivating ? 'bg-emerald-600' : 'bg-blue-600'
        }`}>
          <div className="flex items-center space-x-2.5">
            <div className="p-2 bg-white/20 rounded-xl text-white">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-sm text-white">Confirmar Alteração de Situação</h3>
              <p className="text-xs text-white/80 font-medium">Censo Escolar / Fechamento de Unidade</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 space-y-4 text-slate-800">
          <div>
            <p className="text-xs text-slate-500 font-bold uppercase tracking-wider mb-1">Escola Selecionada</p>
            <p className="text-sm font-extrabold text-slate-900 leading-snug">{schoolName}</p>
          </div>

          <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-600">Situação Atual:</span>
              <span className="font-extrabold px-2 py-0.5 rounded bg-slate-200 text-slate-800">
                {currentStatus}
              </span>
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-600">Nova Situação:</span>
              <span className={`font-extrabold px-2 py-0.5 rounded ${
                isActivating
                  ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                  : isParalyzing
                  ? 'bg-amber-100 text-amber-900 border border-amber-300'
                  : 'bg-slate-200 text-slate-800'
              }`}>
                {targetStatus}
              </span>
            </div>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed">
            {isParalyzing && (
              <span>
                Ao mudar para <strong>Paralisada</strong>, esta escola precisará ter seu relatório de acompanhamento de fechamento do censo e gestor responsável verificados.
              </span>
            )}
            {isActivating && (
              <span>
                Ao mudar para <strong>Em atividade</strong>, a escola voltará a ser monitorada ativamente com oferta de turmas, matrículas e alimentação escolar.
              </span>
            )}
          </p>
        </div>

        {/* Footer */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end space-x-2">
          <button
            onClick={onClose}
            className="px-4 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-bold rounded-xl transition-colors cursor-pointer"
          >
            Cancelar
          </button>
          <button
            onClick={() => {
              onConfirm();
              onClose();
            }}
            className={`px-4 py-2 text-white text-xs font-extrabold rounded-xl transition-colors cursor-pointer flex items-center space-x-1.5 shadow-sm ${
              isParalyzing
                ? 'bg-amber-600 hover:bg-amber-700'
                : isActivating
                ? 'bg-emerald-600 hover:bg-emerald-700'
                : 'bg-blue-600 hover:bg-blue-700'
            }`}
          >
            <CheckCircle className="w-4 h-4" />
            <span>Confirmar Alteração</span>
          </button>
        </div>

      </div>
    </div>
  );
};
