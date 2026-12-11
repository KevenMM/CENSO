import React, { useState, useEffect, useCallback } from 'react';
import {
  TeacherStagePreferences,
  DEFAULT_TEACHER_STAGE_PREFERENCES,
  ROLE_PRIORITY_LABELS,
  STAGE_HIERARCHY_LABELS,
  RoleBucket,
  TopStageKey,
  TEACHER_STAGE_PREFS_EVENT,
  loadTeacherStagePreferences,
  saveTeacherStagePreferences
} from '../utils/teacherStageSummaryUtils';
import {
  SlidersHorizontal,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  Users,
  Layers,
  Briefcase,
  Eye
} from 'lucide-react';

export function useTeacherStagePreferences() {
  const [preferences, setPreferences] = useState<TeacherStagePreferences>(() =>
    loadTeacherStagePreferences()
  );

  useEffect(() => {
    const handleSync = (evt: Event) => {
      const customEvt = evt as CustomEvent<TeacherStagePreferences>;
      if (customEvt.detail) {
        setPreferences(customEvt.detail);
      } else {
        setPreferences(loadTeacherStagePreferences());
      }
    };
    window.addEventListener(TEACHER_STAGE_PREFS_EVENT, handleSync);
    return () => window.removeEventListener(TEACHER_STAGE_PREFS_EVENT, handleSync);
  }, []);

  const updatePreferences = useCallback(
    (updater: Partial<TeacherStagePreferences> | ((prev: TeacherStagePreferences) => TeacherStagePreferences)) => {
      setPreferences(prev => {
        const next = typeof updater === 'function' ? updater(prev) : { ...prev, ...updater };
        return saveTeacherStagePreferences(next);
      });
    },
    []
  );

  const resetPreferences = useCallback(() => {
    const saved = saveTeacherStagePreferences({
      ...DEFAULT_TEACHER_STAGE_PREFERENCES,
      stageHierarchy: [...DEFAULT_TEACHER_STAGE_PREFERENCES.stageHierarchy],
      rolePriority: [...DEFAULT_TEACHER_STAGE_PREFERENCES.rolePriority],
      includedRoles: { ...DEFAULT_TEACHER_STAGE_PREFERENCES.includedRoles }
    });
    setPreferences(saved);
  }, []);

  return { preferences, updatePreferences, resetPreferences };
}

interface TeacherStagePreferencesPanelProps {
  preferences: TeacherStagePreferences;
  onChange: (
    updater: Partial<TeacherStagePreferences> | ((prev: TeacherStagePreferences) => TeacherStagePreferences)
  ) => void;
  onReset: () => void;
  allowAmbosCriterion?: boolean;
  onCriterionChange?: (criterion: 'cpf_unico' | 'por_escola' | 'ambos') => void;
  compact?: boolean;
}

export const TeacherStagePreferencesPanel: React.FC<TeacherStagePreferencesPanelProps> = ({
  preferences,
  onChange,
  onReset,
  allowAmbosCriterion = false,
  onCriterionChange,
  compact = false
}) => {
  const moveRole = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= preferences.rolePriority.length) return;
    const nextOrder = [...preferences.rolePriority];
    const [moved] = nextOrder.splice(index, 1);
    nextOrder.splice(target, 0, moved);
    onChange({ rolePriority: nextOrder });
  };

  const moveStage = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= preferences.stageHierarchy.length) return;
    const nextOrder = [...preferences.stageHierarchy];
    const [moved] = nextOrder.splice(index, 1);
    nextOrder.splice(target, 0, moved);
    onChange({ stageHierarchy: nextOrder });
  };

  const toggleRoleIncluded = (role: RoleBucket) => {
    const activeCount = Object.values(preferences.includedRoles).filter(Boolean).length;
    if (preferences.includedRoles[role] && activeCount <= 1) return;
    onChange(prev => ({
      ...prev,
      includedRoles: {
        ...prev.includedRoles,
        [role]: !prev.includedRoles[role]
      }
    }));
  };

  const handleSelectCriterion = (criterion: 'cpf_unico' | 'por_escola' | 'ambos') => {
    onChange({ countCriterion: criterion });
    if (onCriterionChange) onCriterionChange(criterion);
  };

  const effectiveCriterion =
    !allowAmbosCriterion && preferences.countCriterion === 'ambos'
      ? 'cpf_unico'
      : preferences.countCriterion;

  return (
    <div className={`bg-slate-50 border border-slate-200 rounded-2xl ${compact ? 'p-3' : 'p-4'} space-y-3.5 text-xs`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
        <div className="flex items-center space-x-2">
          <SlidersHorizontal className="w-4 h-4 text-indigo-600" />
          <span className="font-black text-slate-900 uppercase tracking-wide text-[11px]">
            Personalização de Contagem e Hierarquia (Salvo Automaticamente)
          </span>
        </div>
        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-100 font-bold text-[11px] transition cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Restaurar Padrão</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        {/* BLOCO 1: Critério + Regras de Múltiplas Funções + Ordem de Prioridade */}
        <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-3">
          {/* Critério de Pessoa */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-extrabold uppercase text-slate-700 flex items-center space-x-1.5">
              <Users className="w-3.5 h-3.5 text-emerald-600" />
              <span>1. Critério de Contagem</span>
            </label>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => handleSelectCriterion('cpf_unico')}
                className={`px-2.5 py-1.5 rounded-lg font-bold text-[11px] border transition cursor-pointer ${
                  effectiveCriterion === 'cpf_unico'
                    ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                CPF Único na Rede
              </button>
              <button
                type="button"
                onClick={() => handleSelectCriterion('por_escola')}
                className={`px-2.5 py-1.5 rounded-lg font-bold text-[11px] border transition cursor-pointer ${
                  effectiveCriterion === 'por_escola'
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                Por Escola (Censo)
              </button>
              {allowAmbosCriterion && (
                <button
                  type="button"
                  onClick={() => handleSelectCriterion('ambos')}
                  className={`px-2.5 py-1.5 rounded-lg font-bold text-[11px] border transition cursor-pointer ${
                    effectiveCriterion === 'ambos'
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Mostrar Ambos
                </button>
              )}
            </div>
          </div>

          {/* Múltiplas Funções */}
          <div className="space-y-1.5 pt-2 border-t border-slate-100">
            <label className="text-[11px] font-extrabold uppercase text-slate-700 flex items-center space-x-1.5">
              <Briefcase className="w-3.5 h-3.5 text-blue-600" />
              <span>2. Funcionários com Mais de uma Função</span>
            </label>
            <select
              value={preferences.multiRoleRule}
              onChange={(e) => onChange({ multiRoleRule: e.target.value as TeacherStagePreferences['multiRoleRule'] })}
              className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-slate-800 cursor-pointer"
            >
              <option value="prioridade">Usar Ordem de Prioridade abaixo (mostra 1 vez)</option>
              <option value="por_etapa">Mostrar a função exercida em cada etapa</option>
              <option value="linha_multiplas">Separar em "Múltiplas Funções (2+)"</option>
            </select>

            <div className="pt-1 space-y-1">
              <span className="text-[10px] font-bold text-slate-500 uppercase block">
                Ordem de prioridade e funções incluídas:
              </span>
              <div className="space-y-1">
                {preferences.rolePriority.map((role, idx) => {
                  const checked = preferences.includedRoles[role];
                  return (
                    <div
                      key={role}
                      className={`flex items-center justify-between px-2 py-1 rounded-lg border text-[11px] ${
                        checked ? 'bg-slate-50 border-slate-200 text-slate-800' : 'bg-slate-100/60 border-slate-200/70 text-slate-400'
                      }`}
                    >
                      <label className="flex items-center space-x-2 cursor-pointer flex-1">
                        <span className="w-5 text-center font-black text-indigo-700">{idx + 1}º</span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleRoleIncluded(role)}
                          className="rounded text-indigo-600"
                        />
                        <span className="font-bold">{ROLE_PRIORITY_LABELS[role]}</span>
                      </label>
                      <div className="flex items-center space-x-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveRole(idx, -1)}
                          className="p-1 rounded hover:bg-slate-200 disabled:opacity-30 cursor-pointer"
                          title="Subir prioridade"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === preferences.rolePriority.length - 1}
                          onClick={() => moveRole(idx, 1)}
                          className="p-1 rounded hover:bg-slate-200 disabled:opacity-30 cursor-pointer"
                          title="Descer prioridade"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* BLOCO 2: Múltiplas Etapas + Hierarquia de Etapas + Exibição */}
        <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-3">
          <div className="space-y-1.5">
            <label className="text-[11px] font-extrabold uppercase text-slate-700 flex items-center space-x-1.5">
              <Layers className="w-3.5 h-3.5 text-indigo-600" />
              <span>3. Funcionários em Mais de uma Etapa</span>
            </label>
            <select
              value={preferences.multiStageRule}
              onChange={(e) => onChange({ multiStageRule: e.target.value as TeacherStagePreferences['multiStageRule'] })}
              className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-slate-800 cursor-pointer"
            >
              <option value="hierarquia">Seguir Hierarquia de Etapas abaixo (mostra 1 vez)</option>
              <option value="principal_turmas">Etapa Principal por nº de turmas (desempate na hierarquia)</option>
              <option value="todas">Contar em todas as etapas onde atua</option>
              <option value="linha_multiplas">Separar na linha "Múltiplas Etapas (2+)"</option>
            </select>

            <div className="pt-1 space-y-1">
              <span className="text-[10px] font-bold text-slate-500 uppercase block">
                Hierarquia das Etapas (1º prevalece sobre os seguintes):
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 max-h-36 overflow-y-auto pr-0.5">
                {preferences.stageHierarchy.map((stageKey: TopStageKey, idx: number) => (
                  <div
                    key={stageKey}
                    className="flex items-center justify-between px-2 py-1 rounded-lg border border-slate-200 bg-slate-50 text-[11px]"
                  >
                    <div className="flex items-center space-x-1.5 min-w-0">
                      <span className="font-black text-indigo-700 shrink-0">{idx + 1}º</span>
                      <span className="font-bold text-slate-800 truncate">{STAGE_HIERARCHY_LABELS[stageKey]}</span>
                    </div>
                    <div className="flex items-center space-x-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveStage(idx, -1)}
                        className="p-0.5 rounded hover:bg-slate-200 disabled:opacity-30 cursor-pointer"
                        title="Subir na hierarquia"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === preferences.stageHierarchy.length - 1}
                        onClick={() => moveStage(idx, 1)}
                        className="p-0.5 rounded hover:bg-slate-200 disabled:opacity-30 cursor-pointer"
                        title="Descer na hierarquia"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Exibição */}
          <div className="space-y-1.5 pt-2 border-t border-slate-100">
            <label className="text-[11px] font-extrabold uppercase text-slate-700 flex items-center space-x-1.5">
              <Eye className="w-3.5 h-3.5 text-slate-600" />
              <span>4. Exibição da Educação Infantil e Colunas</span>
            </label>
            <div className="flex flex-wrap gap-1.5">
              {[
                { key: 'ambos', label: 'Ed. Infantil + Sublinhas' },
                { key: 'agrupado', label: 'Só Ed. Infantil Total' },
                { key: 'separado', label: 'Creche / Pré Separadas' }
              ].map(opt => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => onChange({ infantilDisplay: opt.key as TeacherStagePreferences['infantilDisplay'] })}
                  className={`px-2 py-1 rounded-lg font-bold text-[10.5px] border transition cursor-pointer ${
                    preferences.infantilDisplay === opt.key
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-3 pt-1">
              <label className="flex items-center space-x-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={preferences.hideZeroRows}
                  onChange={(e) => onChange({ hideZeroRows: e.target.checked })}
                  className="rounded text-indigo-600"
                />
                <span>Ocultar etapas zeradas</span>
              </label>

              <label className="flex items-center space-x-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={preferences.showPctColumn}
                  onChange={(e) => onChange({ showPctColumn: e.target.checked })}
                  className="rounded text-indigo-600"
                />
                <span>Exibir coluna %</span>
              </label>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
