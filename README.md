# CENSO

Sistema web **100% offline-first (PWA)** para gestão, auditoria, cruzamento de dados, simulação FUNDEB e geração de relatórios do **Censo Escolar (INEP)**, com suporte à consolidação multi-escola.

## Principais Funcionalidades

- **Importação flexível:** Upload de arquivos CSV/Excel individuais, importação em lote por pasta e importação do Relatório de Acompanhamento de Coleta.
- **Visão Geral e Quadros Oficiais:** Indicadores gerais, quadro resumo oficial e consolidação por série/etapa/modalidade (`OverviewTab`, `OfficialStageModalitiesPanel`, `SeriesNumericReportPanel`).
- **Alunos, Docentes e Turmas:** Controle sem duplicidade de contagem, análise por CPF único ou por escola, turmas e capacidade (`StudentsTab`, `TeachersTab`, `ClassesTab`).
- **Tempo Integral e Atividade Complementar:** Módulos dedicados para jornada 35h+ e atividades complementares (`IntegralTab`, `AtividadeComplementarTab`).
- **Cruzador de Dados:** Filtros combinados multi-escola para alunos e profissionais (`CrossTabulationTab`).
- **Matrículas Ponderadas & FUNDEB:** Projeções conforme Lei 14.113/2020 com parâmetros VAAF/VAAT/VAAR (`WeightedTab`).
- **Relatórios e Auditoria:** Relatórios burocráticos/impressos em PDF e Excel, comparação multianual e auditoria automática de inconsistências (`QuickAnswersTab`, `YearComparisonTab`, `AuditTab`).
- **Armazenamento Local e Backup:** Persistência offline via IndexedDB (`localforage`) com backup e restauração completa em JSON.

## Stack Tecnológica

- **Frontend:** React 19, TypeScript, Vite 6, Tailwind CSS v4
- **Gráficos e Ícones:** Recharts, Lucide React
- **Exportação e Parsing:** PapaParse, SheetJS (`xlsx`), jsPDF, `jspdf-autotable`
- **Persistência e Offline:** `localforage`, `vite-plugin-pwa` (Workbox)

## Como Rodar Localmente

### Pré-requisitos
- Node.js 18+ e npm

### Execução rápida (Windows / Linux / macOS)
- **Windows:** execute `iniciar.bat` (instala dependências, gera build local e abre `http://localhost:3000`).
- **Linux / macOS:** execute `iniciar.sh`.

### Via linha de comando
```bash
npm install
npm run dev
```
Acesse `http://localhost:3000`.

## Scripts Disponíveis

| Comando | Descrição |
| --- | --- |
| `npm run dev` | Inicia o servidor de desenvolvimento Vite na porta `3000` |
| `npm run lint` | Executa verificação de tipos TypeScript (`tsc --noEmit`) |
| `npm run build` | Gera o build de produção + Service Worker PWA em `dist/` |
| `npm run preview` | Visualiza localmente o build de produção |
| `npm run clean` | Remove a pasta `dist/` |

## Autor

Desenvolvido por **Keven Moura**.

## Licença

Este projeto está sob a licença [MIT](LICENSE).

