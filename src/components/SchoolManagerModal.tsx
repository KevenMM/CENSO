import React, { useState, useEffect } from 'react';
import { SchoolInfo } from '../types';
import { X, Building2, Calendar, Check } from 'lucide-react';

interface SchoolManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveSchool: (school: SchoolInfo) => void;
  existingSchools: SchoolInfo[];
  defaultYear?: string;
}

export const SchoolManagerModal: React.FC<SchoolManagerModalProps> = ({
  isOpen,
  onClose,
  onSaveSchool,
  defaultYear = '2026'
}) => {
  const [nome, setNome] = useState('');
  const [apelido, setApelido] = useState('');
  const [codigoInep, setCodigoInep] = useState('');
  const [municipio, setMunicipio] = useState('Porto de Pedras');
  const [uf, setUf] = useState('AL');
  const [year, setYear] = useState(defaultYear || '2026');

  useEffect(() => {
    if (isOpen) {
      setYear(defaultYear || '2026');
    }
  }, [isOpen, defaultYear]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nome.trim()) return;
    const cleanYear = year.trim() || defaultYear || '2026';

    const newSchool: SchoolInfo = {
      id: `escola_${Date.now()}`,
      codigoInep: codigoInep.trim(),
      nome: nome.trim().toUpperCase(),
      apelido: apelido.trim() || undefined,
      municipio: municipio.trim() || 'Porto de Pedras',
      uf: uf.trim().toUpperCase() || 'AL',
      situacaoFuncionamento: 'Em atividade',
      situacaoFechamento: 'Aberta',
      localizacao: 'Urbana',
      dependenciaAdministrativa: 'Municipal',
      datasets: {
        [cleanYear]: {
          year: cleanYear,
          students: [],
          studentEnrollmentsCount: 0,
          teachers: [],
          classes: [],
          aeeLinks: [],
          rawFilesCount: 0,
          lastUpdated: new Date().toISOString()
        }
      }
    };

    onSaveSchool(newSchool);
    setNome('');
    setApelido('');
    setCodigoInep('');
    setMunicipio('Porto de Pedras');
    setUf('AL');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-6 text-slate-800 shadow-xl relative animate-in fade-in zoom-in-95">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center space-x-3 mb-5">
          <div className="p-2.5 bg-blue-50 text-blue-600 rounded-xl border border-blue-100">
            <Building2 className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">Cadastrar Nova Escola</h2>
            <p className="text-xs text-slate-500">Município de Porto de Pedras - AL</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Nome Completo Oficial da Escola *
            </label>
            <input
              type="text"
              required
              placeholder="Ex: CENTRO MUNICIPAL DE EDUCACAO INFANTIL SEBASTIAO FALCAO DE LIMA"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-medium text-slate-900 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Apelido / Nome Abreviado <span className="font-normal text-slate-500">(Opcional, apenas para acompanhamento)</span>
            </label>
            <input
              type="text"
              placeholder="Ex: Sebastião Falcão"
              value={apelido}
              onChange={(e) => setApelido(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-medium text-slate-900 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Código INEP (Opcional)
              </label>
              <input
                type="text"
                placeholder="27033501"
                value={codigoInep}
                onChange={(e) => setCodigoInep(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-medium text-slate-900 focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Ano Letivo Inicial
              </label>
              <div className="relative">
                <Calendar className="w-4 h-4 text-slate-400 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-8 pr-3 py-2 text-xs font-medium text-slate-900 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Município
              </label>
              <input
                type="text"
                value={municipio}
                onChange={(e) => setMunicipio(e.target.value)}
                placeholder="Porto de Pedras"
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-medium text-slate-900 focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                UF
              </label>
              <input
                type="text"
                value={uf}
                onChange={(e) => setUf(e.target.value)}
                placeholder="AL"
                maxLength={2}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-medium text-slate-900 focus:outline-none focus:border-blue-500 uppercase"
              />
            </div>
          </div>

          <div className="pt-2 flex justify-end space-x-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="flex items-center space-x-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-colors shadow-xs"
            >
              <Check className="w-4 h-4" />
              <span>Criar Escola</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
