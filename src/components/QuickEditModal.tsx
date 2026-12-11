import React, { useState, useEffect } from 'react';
import { StudentRecord, TeacherRecord, ClassRecord } from '../types';
import { X, Trash2, Edit3, Save, AlertTriangle, ShieldCheck } from 'lucide-react';

interface QuickEditModalProps {
  type: 'student' | 'teacher' | 'class';
  item: StudentRecord | TeacherRecord | ClassRecord | null;
  onClose: () => void;
  onSave: (updatedItem: any) => void;
  onDelete?: (id: string, type: 'student' | 'teacher' | 'class') => void;
  onConfirmAudit?: (id: string, type: 'student' | 'teacher' | 'class') => void;
}

export const QuickEditModal: React.FC<QuickEditModalProps> = ({
  type,
  item,
  onClose,
  onSave,
  onDelete,
  onConfirmAudit
}) => {
  const [formData, setFormData] = useState<any>(() => (item ? { ...item } : {}));
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  useEffect(() => {
    setFormData(item ? { ...item } : {});
    setShowDeleteConfirm(false);
  }, [item]);

  if (!item) return null;

  const handleChange = (field: string, value: any) => {
    setFormData((prev: any) => ({ ...prev, [field]: value }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      ...formData,
      auditStatus: 'editado'
    });
    onClose();
  };

  const handleConfirmAction = () => {
    if (onConfirmAudit) {
      onConfirmAudit(item.id, type);
    }
    onClose();
  };

  const handleDeleteAction = () => {
    if (onDelete) {
      onDelete(item.id, type);
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">

        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-slate-800 bg-slate-900/80 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="p-2 bg-blue-500/10 text-blue-400 rounded-xl border border-blue-500/20">
              <Edit3 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-100">
                Editar Registro {type === 'student' ? 'do Aluno' : type === 'teacher' ? 'do Professor' : 'da Turma'}
              </h3>
              <p className="text-xs text-slate-400">Correção direta de inconsistências do Censo</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body Form */}
        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4 flex-1">

          {type === 'student' && (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Nome Completo do Aluno</label>
                <input
                  type="text"
                  value={formData.nome || ''}
                  onChange={(e) => handleChange('nome', e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100 focus:outline-hidden focus:border-blue-500"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">CPF</label>
                  <input
                    type="text"
                    value={formData.cpf || ''}
                    onChange={(e) => handleChange('cpf', e.target.value)}
                    placeholder="000.000.000-00"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100 focus:outline-hidden focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Data de Nascimento</label>
                  <input
                    type="text"
                    value={formData.dataNascimento || ''}
                    onChange={(e) => handleChange('dataNascimento', e.target.value)}
                    placeholder="DD/MM/AAAA"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100 focus:outline-hidden focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Turma Principal</label>
                  <input
                    type="text"
                    value={formData.nomeTurma || ''}
                    onChange={(e) => handleChange('nomeTurma', e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100 focus:outline-hidden focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Etapa de Ensino</label>
                  <input
                    type="text"
                    value={formData.etapaEnsino || ''}
                    onChange={(e) => handleChange('etapaEnsino', e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100 focus:outline-hidden focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Sexo / Gênero</label>
                  <select
                    value={formData.sexo === 'Masculino' || formData.sexo === 'Feminino' ? formData.sexo : ''}
                    onChange={(e) => handleChange('sexo', e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100 focus:outline-hidden focus:border-blue-500"
                  >
                    <option value="">Selecione...</option>
                    <option value="Masculino">Masculino</option>
                    <option value="Feminino">Feminino</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Cor / Raça</label>
                  <input
                    type="text"
                    list="audit-cor-raca-options"
                    value={formData.corRaca || ''}
                    onChange={(e) => handleChange('corRaca', e.target.value)}
                    placeholder="Parda, Branca, Preta, Indígena..."
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100 focus:outline-hidden focus:border-blue-500"
                  />
                  <datalist id="audit-cor-raca-options">
                    <option value="Branca" />
                    <option value="Preta" />
                    <option value="Parda" />
                    <option value="Amarela" />
                    <option value="Indígena" />
                  </datalist>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2">
                <label className="flex items-center space-x-2 cursor-pointer bg-slate-950 p-3 rounded-xl border border-slate-800">
                  <input
                    type="checkbox"
                    checked={!!formData.transporteEscolar}
                    onChange={(e) => handleChange('transporteEscolar', e.target.checked)}
                    className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4 bg-slate-900 border-slate-700"
                  />
                  <span className="text-xs font-semibold text-slate-200">Usa Transporte Escolar</span>
                </label>

                <label className="flex items-center space-x-2 cursor-pointer bg-slate-950 p-3 rounded-xl border border-slate-800">
                  <input
                    type="checkbox"
                    checked={!!formData.hasAEE}
                    onChange={(e) => handleChange('hasAEE', e.target.checked)}
                    className="rounded text-purple-600 focus:ring-purple-500 w-4 h-4 bg-slate-900 border-slate-700"
                  />
                  <span className="text-xs font-semibold text-slate-200">Possui Atendimento AEE</span>
                </label>
              </div>

              {formData.transporteEscolar && (
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Tipo de Veículo do Transporte</label>
                  <input
                    type="text"
                    value={formData.tipoVeiculoTransporte || ''}
                    onChange={(e) => handleChange('tipoVeiculoTransporte', e.target.value)}
                    placeholder="Ônibus, Van, Embarcação, etc."
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100 focus:outline-hidden focus:border-blue-500"
                  />
                </div>
              )}
            </>
          )}

          {type === 'teacher' && (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Nome Completo do Docente</label>
                <input
                  type="text"
                  value={formData.nome || ''}
                  onChange={(e) => handleChange('nome', e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100 focus:outline-hidden focus:border-blue-500"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">CPF</label>
                  <input
                    type="text"
                    value={formData.cpf || ''}
                    onChange={(e) => handleChange('cpf', e.target.value)}
                    placeholder="000.000.000-00"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100 focus:outline-hidden focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">ID Única Inep</label>
                  <input
                    type="text"
                    value={formData.identificacaoUnica || ''}
                    onChange={(e) => handleChange('identificacaoUnica', e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100 focus:outline-hidden focus:border-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Turma Vinculada</label>
                <input
                  type="text"
                  value={formData.nomeTurma || ''}
                  onChange={(e) => handleChange('nomeTurma', e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100 focus:outline-hidden focus:border-blue-500"
                />
              </div>
            </>
          )}

          {type === 'class' && (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Nome da Turma</label>
                <input
                  type="text"
                  value={formData.nomeTurma || ''}
                  onChange={(e) => handleChange('nomeTurma', e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100 focus:outline-hidden focus:border-blue-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Etapa de Ensino</label>
                <input
                  type="text"
                  value={formData.etapaEnsino || ''}
                  onChange={(e) => handleChange('etapaEnsino', e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100 focus:outline-hidden focus:border-blue-500"
                />
              </div>
            </>
          )}

          {showDeleteConfirm && (
            <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-3 text-red-200 text-xs space-y-2 animate-in fade-in">
              <div className="flex items-center space-x-2 font-bold text-red-400">
                <AlertTriangle className="w-4 h-4" />
                <span>Confirmar Exclusão Definitiva?</span>
              </div>
              <p>Esta ação removerá este registro da base de dados do Censo nesta escola.</p>
              <div className="flex justify-end space-x-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(false)}
                  className="px-3 py-1 bg-slate-800 text-slate-300 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleDeleteAction}
                  className="px-3 py-1 bg-red-600 hover:bg-red-500 text-white rounded-lg text-xs font-bold cursor-pointer"
                >
                  Sim, Excluir Registro
                </button>
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="pt-4 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center space-x-2">
              {onConfirmAudit && (
                <button
                  type="button"
                  onClick={handleConfirmAction}
                  className="px-3 py-2 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 rounded-xl text-xs font-bold transition-all flex items-center space-x-1.5 cursor-pointer"
                  title="Marcar como analisado e verificado"
                >
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  <span>Marcar como Confirmado</span>
                </button>
              )}

              {onDelete && !showDeleteConfirm && (
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(true)}
                  className="p-2 bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20 rounded-xl text-xs font-semibold transition-all cursor-pointer"
                  title="Excluir Registro Inconsistente"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold rounded-xl transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold rounded-xl shadow transition-all flex items-center space-x-1.5 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>Salvar Alterações</span>
              </button>
            </div>
          </div>

        </form>

      </div>
    </div>
  );
};
