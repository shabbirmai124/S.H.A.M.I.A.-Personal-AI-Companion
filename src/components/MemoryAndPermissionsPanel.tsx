import { useMemo, useState, type FormEvent } from 'react';
import {
  Bell,
  BookOpen,
  Brain,
  CalendarClock,
  Check,
  CheckSquare,
  Download,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { formatCountdown, searchMemoryFacts } from '../lib/memoryStore';
import type {
  AlarmItem,
  DeviceControlState,
  MemoryFact,
  NoteItem,
  OpenSourceModelSpec,
  PermissionCapability,
  PermissionPolicy,
  PermissionRule,
  RoutineItem,
  SyllabusItem,
  TaskItem,
  VoicePersona,
} from '../types/shamia';
import { DeviceControlDeck } from './DeviceControlDeck';
import {
  OpenSourceModelHub,
  type ServerModelVerifyEntry,
  type ServerProviderStatus,
} from './OpenSourceModelHub';

interface MemoryAndPermissionsPanelProps {
  tasks: TaskItem[];
  notes: NoteItem[];
  alarms: AlarmItem[];
  routine: RoutineItem[];
  syllabus: SyllabusItem[];
  memoryFacts: MemoryFact[];
  nowMs: number;
  permissions: PermissionRule[];
  deviceControls: DeviceControlState;
  selectedModelId: string;
  ollamaUrl: string;
  webSearchEnabled: boolean;
  strictModelMatch: boolean;
  ensembleEnabled: boolean;
  ensembleModelIds: string[];
  verifiedModelStatus: Record<string, ServerModelVerifyEntry>;
  serverProviders?: ServerProviderStatus;
  localOllamaTags: string[];
  voicePersona?: VoicePersona;
  onChangeVoicePersona?: (persona: VoicePersona) => void;
  onAddTask: (title: string, priority: 'high' | 'normal') => void;
  onToggleTask: (id: string) => void;
  onClearCompleted: () => void;
  onAddNote: (content: string) => void;
  onDeleteNote: (id: string) => void;
  onAddMemoryFact: (key: string, value: string, category: MemoryFact['category']) => void;
  onUpdateMemoryFact: (
    id: string,
    patch: Partial<Pick<MemoryFact, 'key' | 'value' | 'category'>>
  ) => void;
  onDeleteMemoryFact: (id: string) => void;
  onExportData: () => void;
  onWipeAllData: () => void;
  onDismissAlarm: (id: string) => void;
  onAddRoutine: (timeLabel: string, title: string, category: RoutineItem['category']) => void;
  onToggleRoutine: (id: string) => void;
  onDeleteRoutine: (id: string) => void;
  onAddSyllabus: (courseCode: string, courseTitle: string, topic: string, examNote?: string) => void;
  onToggleSyllabus: (id: string) => void;
  onDeleteSyllabus: (id: string) => void;
  onBuildRoutineStudyPlan: () => void;
  onUpdatePermission: (capability: PermissionCapability, policy: PermissionPolicy) => void;
  onRequestToggleControl: (
    setting: 'wifi' | 'bluetooth' | 'dnd' | 'flashlight',
    nextVal: boolean
  ) => void;
  onRequestBrightness: (level: number) => void;
  onRequestDial: (target: string) => void;
  onRequestOpenApp: (appName: string) => void;
  onSelectModel: (spec: OpenSourceModelSpec) => void;
  onChangeOllamaUrl: (url: string) => void;
  onUpdateLocalOllamaTags?: (tags: string[]) => void;
  onToggleWebSearch: (enabled: boolean) => void;
  onToggleStrictModelMatch: (enabled: boolean) => void;
  onToggleEnsemble: (enabled: boolean) => void;
  onToggleEnsembleModel: (modelId: string) => void;
  onFallbackNotice?: (reason: string) => void;
  activeTab?: PanelTab;
  onTabChange?: (tab: PanelTab) => void;
  hideTabBar?: boolean;
}

export type PanelTab = 'memory' | 'device' | 'models' | 'vault';

export function MemoryAndPermissionsPanel({
  tasks,
  notes,
  alarms,
  routine,
  syllabus,
  memoryFacts,
  nowMs,
  permissions,
  deviceControls,
  selectedModelId,
  ollamaUrl,
  webSearchEnabled,
  strictModelMatch,
  ensembleEnabled,
  ensembleModelIds,
  verifiedModelStatus,
  serverProviders,
  localOllamaTags,
  voicePersona,
  onChangeVoicePersona,
  onAddTask,
  onToggleTask,
  onClearCompleted,
  onAddNote,
  onDeleteNote,
  onAddMemoryFact,
  onUpdateMemoryFact,
  onDeleteMemoryFact,
  onExportData,
  onWipeAllData,
  onDismissAlarm,
  onAddRoutine,
  onToggleRoutine,
  onDeleteRoutine,
  onAddSyllabus,
  onToggleSyllabus,
  onDeleteSyllabus,
  onBuildRoutineStudyPlan,
  onUpdatePermission,
  onRequestToggleControl,
  onRequestBrightness,
  onRequestDial,
  onRequestOpenApp,
  onSelectModel,
  onChangeOllamaUrl,
  onUpdateLocalOllamaTags,
  onToggleWebSearch,
  onToggleStrictModelMatch,
  onToggleEnsemble,
  onToggleEnsembleModel,
  onFallbackNotice,
  activeTab: controlledTab,
  onTabChange,
  hideTabBar = false,
}: MemoryAndPermissionsPanelProps) {
  const [internalTab, setInternalTab] = useState<PanelTab>('memory');
  const activeTab = controlledTab ?? internalTab;
  const setActiveTab = (tab: PanelTab) => {
    setInternalTab(tab);
    onTabChange?.(tab);
  };

  const [memorySection, setMemorySection] = useState<'tasks' | 'study' | 'facts'>('tasks');
  const [taskInput, setTaskInput] = useState('');
  const [taskPriority, setTaskPriority] = useState<'normal' | 'high'>('normal');
  const [noteInput, setNoteInput] = useState('');
  const [routineTime, setRoutineTime] = useState('08:30 AM');
  const [routineTitle, setRoutineTitle] = useState('');
  const [syllabusCode, setSyllabusCode] = useState('');
  const [syllabusCourse, setSyllabusCourse] = useState('');
  const [syllabusTopic, setSyllabusTopic] = useState('');

  // Long-term memory ledger state
  const [memorySearch, setMemorySearch] = useState('');
  const [factKey, setFactKey] = useState('');
  const [factValue, setFactValue] = useState('');
  const [factCategory, setFactCategory] = useState<MemoryFact['category']>('fact');
  const [editingFactId, setEditingFactId] = useState<string | null>(null);
  const [editFactKey, setEditFactKey] = useState('');
  const [editFactValue, setEditFactValue] = useState('');
  const [confirmWipe, setConfirmWipe] = useState(false);

  const pendingCount = tasks.filter((t) => !t.completed).length;
  const completedCount = tasks.length - pendingCount;
  const filteredFacts = useMemo(
    () => searchMemoryFacts(memoryFacts, memorySearch),
    [memoryFacts, memorySearch]
  );

  const handleTaskSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!taskInput.trim()) return;
    onAddTask(taskInput.trim(), taskPriority);
    setTaskInput('');
  };

  const handleNoteSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!noteInput.trim()) return;
    onAddNote(noteInput.trim());
    setNoteInput('');
  };

  const handleRoutineSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!routineTitle.trim()) return;
    onAddRoutine(routineTime, routineTitle.trim(), 'study');
    setRoutineTitle('');
  };

  const handleSyllabusSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!syllabusCourse.trim() && !syllabusTopic.trim()) return;
    onAddSyllabus(syllabusCode, syllabusCourse, syllabusTopic);
    setSyllabusCode('');
    setSyllabusCourse('');
    setSyllabusTopic('');
  };

  const handleFactSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!factKey.trim() || !factValue.trim()) return;
    onAddMemoryFact(factKey.trim(), factValue.trim(), factCategory);
    setFactKey('');
    setFactValue('');
  };

  const startEditFact = (fact: MemoryFact) => {
    setEditingFactId(fact.id);
    setEditFactKey(fact.key);
    setEditFactValue(fact.value);
  };

  const saveEditFact = () => {
    if (!editingFactId || !editFactKey.trim() || !editFactValue.trim()) return;
    onUpdateMemoryFact(editingFactId, { key: editFactKey.trim(), value: editFactValue.trim() });
    setEditingFactId(null);
  };

  return (
    <div className="flex flex-col h-full min-h-0 gap-3.5">
      {/* 3-tab switcher (hidden when driven by NavigationRail / NavigationBar) */}
      {!hideTabBar && (
        <div
          role="tablist"
          aria-label="Workspace panels"
          className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-bg border border-outline shrink-0"
        >
          {(
            [
              { id: 'memory', label: 'Tasks', badge: pendingCount },
              { id: 'models', label: 'Models', badge: 0 },
              { id: 'vault', label: 'Vault', badge: 0 },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[40px] px-1.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap inline-flex items-center justify-center gap-1.5 ${
                  active
                    ? 'bg-surface-elevated text-primary border border-primary/40'
                    : 'text-on-surface-muted hover:text-on-surface'
                }`}
              >
                <span>{tab.label}</span>
                {tab.badge > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-primary-container text-primary text-[10px] font-semibold font-mono-tabular">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Dedicated Scroll Area */}
      <div className="flex-1 min-h-0 overflow-y-auto hud-scroll pr-1 pt-0.5">
        {activeTab === 'memory' && (
          <div className="flex flex-col gap-5">
            {/* 3-way Sub-View Toggle */}
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-bg border border-outline">
              <button
                type="button"
                onClick={() => setMemorySection('tasks')}
                className={`min-h-[36px] px-1.5 rounded-lg text-[11px] font-medium transition-colors truncate ${
                  memorySection === 'tasks'
                    ? 'bg-surface-elevated text-on-surface border border-outline-strong'
                    : 'text-on-surface-muted hover:text-on-surface'
                }`}
              >
                Tasks
              </button>
              <button
                type="button"
                onClick={() => setMemorySection('study')}
                className={`min-h-[36px] px-1.5 rounded-lg text-[11px] font-medium transition-colors truncate ${
                  memorySection === 'study'
                    ? 'bg-surface-elevated text-primary border border-primary/35'
                    : 'text-on-surface-muted hover:text-on-surface'
                }`}
              >
                Study
              </button>
              <button
                type="button"
                onClick={() => setMemorySection('facts')}
                className={`min-h-[36px] px-1.5 rounded-lg text-[11px] font-medium transition-colors truncate ${
                  memorySection === 'facts'
                    ? 'bg-surface-elevated text-primary border border-primary/35'
                    : 'text-on-surface-muted hover:text-on-surface'
                }`}
              >
                Memory ({memoryFacts.length})
              </button>
            </div>

            {/* Long-Term Memory Facts Sub-View */}
            {memorySection === 'facts' && (
              <div className="flex flex-col gap-4">
                <p className="text-xs text-on-surface-muted leading-relaxed">
                  Persistent facts stored in local storage and included in assistant context.
                </p>

                <label className="relative flex items-center">
                  <Search
                    className="w-4 h-4 text-on-surface-muted absolute left-3 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={memorySearch}
                    onChange={(e) => setMemorySearch(e.target.value)}
                    placeholder="Search memory facts..."
                    aria-label="Search memory facts"
                    className="w-full min-h-[42px] pl-9 pr-3 py-2 rounded-xl bg-bg border border-outline text-xs text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:border-primary"
                  />
                </label>

                <form
                  onSubmit={handleFactSubmit}
                  className="rounded-xl bg-bg border border-outline p-3 flex flex-col gap-2"
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-on-surface-secondary">
                    <Brain className="w-4 h-4 text-primary" aria-hidden="true" />
                    <span>Add Memory Fact</span>
                  </div>
                  <input
                    type="text"
                    value={factKey}
                    onChange={(e) => setFactKey(e.target.value)}
                    placeholder="Topic (e.g. Exam Date)"
                    aria-label="Memory topic"
                    className="min-h-[40px] px-3 py-1.5 rounded-lg bg-surface border border-outline-strong text-xs text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:border-primary"
                  />
                  <input
                    type="text"
                    value={factValue}
                    onChange={(e) => setFactValue(e.target.value)}
                    placeholder="Detail to remember..."
                    aria-label="Memory detail"
                    className="min-h-[40px] px-3 py-1.5 rounded-lg bg-surface border border-outline-strong text-xs text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:border-primary"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <select
                      aria-label="Memory category"
                      value={factCategory}
                      onChange={(e) =>
                        setFactCategory(e.target.value as MemoryFact['category'])
                      }
                      className="min-h-[40px] px-2.5 rounded-lg bg-surface border border-outline-strong text-xs text-on-surface focus:outline-none focus:border-primary"
                    >
                      <option value="fact">Fact</option>
                      <option value="preference">Preference</option>
                      <option value="academic">Academic</option>
                      <option value="personal">Personal</option>
                    </select>
                    <button
                      type="submit"
                      className="min-h-[40px] px-3.5 rounded-lg bg-primary text-on-primary text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-primary-hover"
                    >
                      <Plus className="w-4 h-4" aria-hidden="true" />
                      <span>Save</span>
                    </button>
                  </div>
                </form>

                {filteredFacts.length === 0 ? (
                  <p className="text-xs text-on-surface-muted py-4 text-center">
                    {memorySearch
                      ? 'No memory facts matched your search.'
                      : 'No long-term memory facts saved yet.'}
                  </p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {filteredFacts.map((fact) => {
                      const isEditing = editingFactId === fact.id;
                      return (
                        <li
                          key={fact.id}
                          className="rounded-xl bg-bg border border-outline p-3 flex flex-col gap-2"
                        >
                          {isEditing ? (
                            <>
                              <input
                                type="text"
                                value={editFactKey}
                                onChange={(e) => setEditFactKey(e.target.value)}
                                aria-label="Edit memory topic"
                                className="min-h-[38px] px-2.5 rounded-lg bg-surface border border-outline-strong text-xs text-on-surface"
                              />
                              <input
                                type="text"
                                value={editFactValue}
                                onChange={(e) => setEditFactValue(e.target.value)}
                                aria-label="Edit memory value"
                                className="min-h-[38px] px-2.5 rounded-lg bg-surface border border-outline-strong text-xs text-on-surface"
                              />
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setEditingFactId(null)}
                                  className="min-h-[36px] px-2.5 rounded-lg bg-surface-elevated border border-outline text-xs text-on-surface-secondary inline-flex items-center gap-1"
                                >
                                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Cancel</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={saveEditFact}
                                  className="min-h-[36px] px-2.5 rounded-lg bg-primary text-on-primary text-xs font-semibold inline-flex items-center gap-1"
                                >
                                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Save</span>
                                </button>
                              </div>
                            </>
                          ) : (
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-semibold text-primary">
                                  {fact.key}{' '}
                                  <span className="font-mono-tabular text-[11px] font-normal text-on-surface-muted">
                                    · {fact.category}
                                  </span>
                                </p>
                                <p className="text-xs text-on-surface-secondary mt-0.5 leading-relaxed break-words">
                                  {fact.value}
                                </p>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => startEditFact(fact)}
                                  aria-label={`Edit memory "${fact.key}"`}
                                  className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-on-surface-muted hover:text-primary hover:bg-surface-variant"
                                >
                                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeleteMemoryFact(fact.id)}
                                  aria-label={`Delete memory "${fact.key}"`}
                                  className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-on-surface-muted hover:text-error hover:bg-error-container"
                                >
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}

                {/* Data Export & Inline Wipe Confirmation */}
                <div className="pt-3 border-t border-outline flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={onExportData}
                    className="min-h-[42px] px-3 rounded-xl bg-surface-elevated border border-outline-strong text-xs font-medium text-on-surface hover:border-primary inline-flex items-center justify-center gap-2"
                  >
                    <Download className="w-4 h-4 text-primary" aria-hidden="true" />
                    <span>Export Local Data (JSON)</span>
                  </button>

                  {!confirmWipe ? (
                    <button
                      type="button"
                      onClick={() => setConfirmWipe(true)}
                      className="min-h-[42px] px-3 rounded-xl bg-error-container border border-error/35 text-xs font-semibold text-error inline-flex items-center justify-center gap-2"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                      <span>Wipe All Local Data</span>
                    </button>
                  ) : (
                    <div className="rounded-xl bg-error-container border border-error/45 p-3 flex flex-col gap-2">
                      <p className="text-xs text-on-surface">
                        Permanently clear saved chats, tasks, notes, memory facts, routine, and syllabus from this device?
                      </p>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmWipe(false)}
                          className="min-h-[38px] px-3 rounded-lg bg-surface-elevated border border-outline text-xs text-on-surface"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onWipeAllData();
                            setConfirmWipe(false);
                          }}
                          className="min-h-[38px] px-3 rounded-lg bg-error text-on-primary text-xs font-semibold"
                        >
                          Confirm Wipe
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Routine & University Syllabus Sub-View */}
            {memorySection === 'study' && (
              <div className="flex flex-col gap-5">
                <button
                  type="button"
                  onClick={onBuildRoutineStudyPlan}
                  className="min-h-[44px] px-3 py-2 rounded-xl bg-primary-container border border-primary/40 text-xs font-semibold text-primary-hover hover:opacity-90 transition-opacity inline-flex items-center justify-center gap-1.5"
                >
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                  <span>Build Study Plan from Routine &amp; Syllabus</span>
                </button>

                <section aria-label="Daily Routine" className="flex flex-col gap-2.5">
                  <h2 className="text-xs font-semibold tracking-wide text-on-surface-secondary flex items-center gap-1.5">
                    <CalendarClock className="w-4 h-4 text-primary" aria-hidden="true" />
                    <span>Daily Routine</span>
                  </h2>
                  <form onSubmit={handleRoutineSubmit} className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={routineTime}
                      onChange={(e) => setRoutineTime(e.target.value)}
                      aria-label="Routine time"
                      placeholder="08:00 AM"
                      className="w-24 min-h-[40px] px-2.5 py-1.5 rounded-xl bg-bg border border-outline text-xs font-mono text-on-surface focus:outline-none focus:border-primary"
                    />
                    <input
                      type="text"
                      value={routineTitle}
                      onChange={(e) => setRoutineTitle(e.target.value)}
                      aria-label="Routine activity"
                      placeholder="Add routine block..."
                      className="flex-1 min-w-0 min-h-[40px] px-2.5 py-1.5 rounded-xl bg-bg border border-outline text-xs text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:border-primary"
                    />
                    <button
                      type="submit"
                      aria-label="Add routine item"
                      className="min-h-[40px] min-w-[40px] rounded-xl bg-primary-container text-primary hover:opacity-90 flex items-center justify-center shrink-0"
                    >
                      <Plus className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </form>

                  {routine.length === 0 ? (
                    <p className="text-xs text-on-surface-muted py-3">
                      No daily routine blocks added yet.
                    </p>
                  ) : (
                    <ul className="flex flex-col divide-y divide-outline">
                      {routine.map((item) => (
                        <li key={item.id} className="py-2 flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0">
                            <button
                              type="button"
                              onClick={() => onToggleRoutine(item.id)}
                              aria-label={`Toggle "${item.title}"`}
                              className="min-h-[36px] min-w-[36px] -ml-1.5 flex items-center justify-center text-primary shrink-0"
                            >
                              {item.completed ? (
                                <CheckSquare className="w-4 h-4 text-success" />
                              ) : (
                                <Square className="w-4 h-4 text-on-surface-muted" />
                              )}
                            </button>
                            <div className="min-w-0 pt-1">
                              <p className="text-[11px] font-mono-tabular text-primary">
                                {item.timeLabel}
                              </p>
                              <p
                                className={`text-xs leading-snug ${
                                  item.completed
                                    ? 'line-through text-on-surface-muted'
                                    : 'text-on-surface'
                                }`}
                              >
                                {item.title}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onDeleteRoutine(item.id)}
                            aria-label={`Delete routine "${item.title}"`}
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center text-on-surface-muted hover:text-error shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section
                  aria-label="University Syllabus"
                  className="flex flex-col gap-2.5 pt-3 border-t border-outline"
                >
                  <h2 className="text-xs font-semibold tracking-wide text-on-surface-secondary flex items-center gap-1.5">
                    <BookOpen className="w-4 h-4 text-primary" aria-hidden="true" />
                    <span>University Syllabus</span>
                  </h2>
                  <form onSubmit={handleSyllabusSubmit} className="flex flex-col gap-1.5">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={syllabusCode}
                        onChange={(e) => setSyllabusCode(e.target.value)}
                        aria-label="Course code"
                        placeholder="CS-301"
                        className="w-20 min-h-[40px] px-2.5 py-1.5 rounded-xl bg-bg border border-outline text-xs font-mono text-on-surface focus:outline-none focus:border-primary"
                      />
                      <input
                        type="text"
                        value={syllabusCourse}
                        onChange={(e) => setSyllabusCourse(e.target.value)}
                        aria-label="Course name"
                        placeholder="Course name..."
                        className="flex-1 min-w-0 min-h-[40px] px-2.5 py-1.5 rounded-xl bg-bg border border-outline text-xs text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:border-primary"
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={syllabusTopic}
                        onChange={(e) => setSyllabusTopic(e.target.value)}
                        aria-label="Syllabus units or topic"
                        placeholder="Units / Chapters to cover..."
                        className="flex-1 min-w-0 min-h-[40px] px-2.5 py-1.5 rounded-xl bg-bg border border-outline text-xs text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:border-primary"
                      />
                      <button
                        type="submit"
                        aria-label="Add syllabus item"
                        className="min-h-[40px] min-w-[40px] rounded-xl bg-primary-container text-primary hover:opacity-90 flex items-center justify-center shrink-0"
                      >
                        <Plus className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </form>

                  {syllabus.length === 0 ? (
                    <p className="text-xs text-on-surface-muted py-3">
                      No syllabus entries recorded yet.
                    </p>
                  ) : (
                    <ul className="flex flex-col gap-2">
                      {syllabus.map((syl) => (
                        <li
                          key={syl.id}
                          className="rounded-xl bg-bg border border-outline p-2.5 flex items-start justify-between gap-2"
                        >
                          <div className="flex items-start gap-2 min-w-0">
                            <button
                              type="button"
                              onClick={() => onToggleSyllabus(syl.id)}
                              aria-label={`Toggle "${syl.courseTitle}"`}
                              className="min-h-[36px] min-w-[36px] -ml-1.5 flex items-center justify-center text-primary shrink-0"
                            >
                              {syl.completed ? (
                                <CheckSquare className="w-4 h-4 text-success" />
                              ) : (
                                <Square className="w-4 h-4 text-on-surface-muted" />
                              )}
                            </button>
                            <div className="min-w-0 pt-1">
                              <p className="text-[11px] font-semibold text-primary">
                                {syl.courseCode} · {syl.courseTitle}
                              </p>
                              <p
                                className={`text-xs mt-0.5 leading-snug ${
                                  syl.completed
                                    ? 'line-through text-on-surface-muted'
                                    : 'text-on-surface-secondary'
                                }`}
                              >
                                {syl.topic}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onDeleteSyllabus(syl.id)}
                            aria-label={`Delete "${syl.courseTitle}"`}
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center text-on-surface-muted hover:text-error shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            )}

            {/* Tasks & Notes Sub-View */}
            {memorySection === 'tasks' && (
              <>
                {alarms.length > 0 && (
                  <section aria-label="Active alarms" className="flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <h2 className="text-xs font-semibold tracking-wide text-on-surface-secondary">
                        Active Alarms
                      </h2>
                      <span className="font-mono-tabular text-xs text-primary">
                        {alarms.length}
                      </span>
                    </div>
                    <ul className="flex flex-col gap-2">
                      {alarms.map((alarm) => (
                        <li
                          key={alarm.id}
                          className="flex items-center justify-between gap-2 rounded-xl bg-bg border border-primary/35 px-3 py-2.5"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <Bell className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-on-surface truncate">
                                {alarm.label}
                              </p>
                              <p className="font-mono-tabular text-xs text-primary">
                                {alarm.triggered
                                  ? 'Ring active'
                                  : formatCountdown(alarm.triggerAt, nowMs)}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onDismissAlarm(alarm.id)}
                            aria-label={`Dismiss ${alarm.label}`}
                            className="min-h-[38px] px-3 rounded-lg text-xs text-on-surface-secondary hover:text-error hover:bg-error-container transition-colors"
                          >
                            Dismiss
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                <section aria-label="Priorities ledger" className="flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-xs font-semibold tracking-wide text-on-surface-secondary">
                      Priorities
                    </h2>
                    {completedCount > 0 && (
                      <button
                        type="button"
                        onClick={onClearCompleted}
                        className="min-h-[32px] text-xs text-primary-hover hover:underline whitespace-nowrap"
                      >
                        Clear Completed
                      </button>
                    )}
                  </div>

                  <form onSubmit={handleTaskSubmit} className="flex flex-col gap-2">
                    <div className="flex items-center gap-1.5">
                      <label className="sr-only" htmlFor="new-task-input">
                        Add a priority task
                      </label>
                      <input
                        id="new-task-input"
                        type="text"
                        value={taskInput}
                        onChange={(e) => setTaskInput(e.target.value)}
                        placeholder="Remember a priority..."
                        className="flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-bg border border-outline text-sm text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:border-primary"
                      />
                      <button
                        type="submit"
                        aria-label="Add task"
                        className="min-h-[42px] min-w-[42px] rounded-xl bg-primary-container text-primary hover:opacity-90 transition-opacity flex items-center justify-center shrink-0"
                      >
                        <Plus className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-on-surface-muted">
                      <span>Priority:</span>
                      <button
                        type="button"
                        aria-pressed={taskPriority === 'normal'}
                        onClick={() => setTaskPriority('normal')}
                        className={`min-h-[34px] px-3 rounded-lg transition-colors border ${
                          taskPriority === 'normal'
                            ? 'bg-surface-elevated text-on-surface border-outline-strong'
                            : 'border-transparent hover:text-on-surface'
                        }`}
                      >
                        Normal
                      </button>
                      <button
                        type="button"
                        aria-pressed={taskPriority === 'high'}
                        onClick={() => setTaskPriority('high')}
                        className={`min-h-[34px] px-3 rounded-lg transition-colors border ${
                          taskPriority === 'high'
                            ? 'bg-warning-container text-warning border-warning/40'
                            : 'border-transparent hover:text-on-surface'
                        }`}
                      >
                        High
                      </button>
                    </div>
                  </form>

                  {tasks.length === 0 ? (
                    <p className="text-xs text-on-surface-muted py-3">
                      No priorities recorded yet.
                    </p>
                  ) : (
                    <ul className="flex flex-col divide-y divide-outline">
                      {tasks.map((task) => (
                        <li key={task.id} className="py-2 flex items-start gap-2">
                          <button
                            type="button"
                            onClick={() => onToggleTask(task.id)}
                            aria-label={
                              task.completed
                                ? `Mark "${task.title}" incomplete`
                                : `Mark "${task.title}" complete`
                            }
                            className="min-h-[40px] min-w-[40px] -ml-1.5 flex items-center justify-center text-primary hover:opacity-80 shrink-0"
                          >
                            {task.completed ? (
                              <CheckSquare className="w-4 h-4 text-success" />
                            ) : (
                              <Square className="w-4 h-4 text-on-surface-muted" />
                            )}
                          </button>
                          <div className="min-w-0 flex-1 pt-2">
                            <p
                              className={`text-sm leading-snug ${
                                task.completed
                                  ? 'line-through text-on-surface-muted'
                                  : 'text-on-surface'
                              }`}
                            >
                              {task.title}
                            </p>
                            {task.priority === 'high' && !task.completed && (
                              <span className="text-[11px] text-warning">High priority</span>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section
                  aria-label="Quick notes"
                  className="flex flex-col gap-2.5 pt-3 border-t border-outline"
                >
                  <h2 className="text-xs font-semibold tracking-wide text-on-surface-secondary">
                    Local Notes
                  </h2>
                  <form onSubmit={handleNoteSubmit} className="flex items-center gap-1.5">
                    <label className="sr-only" htmlFor="new-note-input">
                      Add a quick note
                    </label>
                    <input
                      id="new-note-input"
                      type="text"
                      value={noteInput}
                      onChange={(e) => setNoteInput(e.target.value)}
                      placeholder="Save a quick note..."
                      className="flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-bg border border-outline text-sm text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:border-primary"
                    />
                    <button
                      type="submit"
                      aria-label="Save note"
                      className="min-h-[42px] min-w-[42px] rounded-xl bg-primary-container text-primary hover:opacity-90 transition-opacity flex items-center justify-center shrink-0"
                    >
                      <Plus className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </form>

                  {notes.length === 0 ? (
                    <p className="text-xs text-on-surface-muted py-2">No archived notes.</p>
                  ) : (
                    <ul className="flex flex-col gap-2">
                      {notes.map((note) => (
                        <li
                          key={note.id}
                          className="rounded-xl bg-bg border border-outline px-3 py-2.5 flex items-start justify-between gap-2"
                        >
                          <p className="text-xs text-on-surface-secondary leading-relaxed break-words">
                            {note.content}
                          </p>
                          <button
                            type="button"
                            onClick={() => onDeleteNote(note.id)}
                            aria-label={`Delete note "${note.content.slice(0, 24)}"`}
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center text-on-surface-muted hover:text-error transition-colors shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </>
            )}
          </div>
        )}

        {activeTab === 'device' && (
          <DeviceControlDeck
            controls={deviceControls}
            onRequestToggle={onRequestToggleControl}
            onRequestBrightness={onRequestBrightness}
            onRequestDial={onRequestDial}
            onRequestOpenApp={onRequestOpenApp}
          />
        )}

        {activeTab === 'models' && (
          <OpenSourceModelHub
            selectedModelId={selectedModelId}
            ollamaUrl={ollamaUrl}
            webSearchEnabled={webSearchEnabled}
            strictModelMatch={strictModelMatch}
            ensembleEnabled={ensembleEnabled}
            ensembleModelIds={ensembleModelIds}
            verifiedModelStatus={verifiedModelStatus}
            serverProviders={serverProviders}
            localOllamaTags={localOllamaTags}
            voicePersona={voicePersona}
            onChangeVoicePersona={onChangeVoicePersona}
            onSelectModel={onSelectModel}
            onChangeOllamaUrl={onChangeOllamaUrl}
            onUpdateLocalOllamaTags={onUpdateLocalOllamaTags}
            onToggleWebSearch={onToggleWebSearch}
            onToggleStrictModelMatch={onToggleStrictModelMatch}
            onToggleEnsemble={onToggleEnsemble}
            onToggleEnsembleModel={onToggleEnsembleModel}
            onFallbackNotice={onFallbackNotice}
          />
        )}

        {activeTab === 'vault' && (
          <div className="flex flex-col gap-3">
            <p className="text-xs text-on-surface-muted leading-relaxed">
              Every sensitive capability is enforced at the executor layer and honors your policy below.
            </p>

            {permissions.length === 0 ? (
              <p className="text-xs text-on-surface-muted py-4 text-center">
                No permission rules configured.
              </p>
            ) : (
              <ul className="flex flex-col gap-3">
                {permissions.map((rule) => (
                  <li
                    key={rule.capability}
                    data-testid={`permission-rule-${rule.capability}`}
                    className="rounded-xl bg-bg border border-outline p-3 flex flex-col gap-2.5"
                  >
                    <div>
                      <p className="text-sm font-medium text-on-surface">{rule.label}</p>
                      <p className="text-xs text-on-surface-muted mt-0.5 leading-relaxed">
                        {rule.description}
                      </p>
                    </div>
                    <div
                      role="group"
                      aria-label={`${rule.label} permission policy`}
                      className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-surface border border-outline"
                    >
                      {(
                        [
                          { value: 'ask', label: 'Ask' },
                          { value: 'always', label: 'Allow' },
                          { value: 'deny', label: 'Deny' },
                        ] as const
                      ).map((opt) => {
                        const active = rule.policy === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            aria-pressed={active}
                            onClick={() => onUpdatePermission(rule.capability, opt.value)}
                            className={`min-h-[40px] rounded-md text-xs font-medium transition-colors border ${
                              active
                                ? opt.value === 'deny'
                                  ? 'bg-error-container text-error border-error/40'
                                  : opt.value === 'always'
                                    ? 'bg-success-container text-success border-success/40'
                                    : 'bg-primary-container text-primary-hover border-primary/40'
                                : 'border-transparent text-on-surface-muted hover:text-on-surface'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
