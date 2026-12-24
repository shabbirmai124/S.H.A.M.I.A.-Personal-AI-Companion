import type {
  DeviceActionType,
  MemoryFact,
  NoteItem,
  PermissionCapability,
  PermissionPolicy,
  TaskItem,
} from '../types/shamia';
import {
  ACTION_TO_CAPABILITY,
  evaluatePermission,
  resolveSupportedApp,
  validatePhoneNumber,
} from './intentEngine';

export type ToolName =
  | 'open_dialer'
  | 'open_app'
  | 'toggle_device'
  | 'set_brightness'
  | 'set_alarm'
  | 'play_music'
  | 'create_task'
  | 'create_note'
  | 'read_notes'
  | 'save_memory'
  | 'read_memory'
  | 'calculate'
  | 'web_search';

const READ_ONLY_TOOLS = new Set<ToolName>(['read_notes', 'read_memory', 'calculate', 'web_search']);

export function isReadOnlyTool(toolName: string): boolean {
  return READ_ONLY_TOOLS.has(toolName as ToolName);
}

/**
 * Tokenizes natural search queries for FTS-style relevance scoring.
 */
export function tokenizeSearchQuery(query: string): string[] {
  return Array.from(
    new Set(
      query
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, ' ')
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2)
    )
  );
}

/**
 * Ranked relevance scorer inspired by SQLite FTS5/BM25 for offline memory & notes.
 */
export function scoreTextRelevance(haystack: string, rawQuery: string): number {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return 1;
  const text = haystack.toLowerCase();
  const compactText = text.replace(/[^a-z0-9]/g, '');
  let score = 0;

  if (text.includes(query)) {
    score += 6;
  }

  const tokens = tokenizeSearchQuery(query);
  if (tokens.length === 0) return score;

  let matchedCount = 0;
  for (const token of tokens) {
    const compactToken = token.replace(/[^a-z0-9]/g, '');
    if (text.includes(token)) {
      matchedCount += 1;
      score += 2.5;
    } else if (compactToken.length >= 3 && compactText.includes(compactToken)) {
      matchedCount += 1;
      score += 2;
    } else if (token.length >= 4 && text.includes(token.slice(0, Math.max(3, token.length - 1)))) {
      matchedCount += 0.6;
      score += 1;
    }
  }

  if (matchedCount >= tokens.length) {
    score += 2;
  }
  return score;
}

/**
 * Normalizes common percentage expressions (e.g. "25% of 400", "15% off 200", "10% tip on 80")
 * into safe arithmetic before recursive-descent evaluation.
 */
export function normalizePercentageExpression(raw: string): string {
  const s = raw.trim();
  const pctOf = s.match(/^(\d+(?:\.\d+)?)\s*%\s+of\s+(\d+(?:\.\d+)?)$/i);
  if (pctOf) return `(${pctOf[1]}/100)*(${pctOf[2]})`;

  const pctOff = s.match(/^(\d+(?:\.\d+)?)\s*%\s+off\s+(\d+(?:\.\d+)?)$/i);
  if (pctOff) return `(${pctOff[2]})*(1-(${pctOff[1]}/100))`;

  const pctAdd = s.match(/^(\d+(?:\.\d+)?)\s*%\s+(?:tip|tax|more|increase)\s+(?:on|of)\s+(\d+(?:\.\d+)?)$/i);
  if (pctAdd) return `(${pctAdd[2]})*(1+(${pctAdd[1]}/100))`;

  return s;
}

export interface ToolSchemaProperty {
  type: 'string' | 'number' | 'boolean';
  required?: boolean;
  enum?: string[];
  min?: number;
  max?: number;
  minLength?: number;
  maxLength?: number;
  description: string;
}

export interface ToolDefinition {
  name: ToolName;
  description: string;
  capability: PermissionCapability | null;
  actionType?: DeviceActionType;
  properties: Record<string, ToolSchemaProperty>;
}

export const TOOL_REGISTRY: Record<ToolName, ToolDefinition> = {
  open_dialer: {
    name: 'open_dialer',
    description: 'Stage a phone dialer action for a validated phone number or contact label.',
    capability: 'dial_contact',
    actionType: 'dial_contact',
    properties: {
      target: {
        type: 'string',
        required: true,
        minLength: 1,
        maxLength: 64,
        description: 'Contact name or phone number digits.',
      },
      phoneNumber: {
        type: 'string',
        required: false,
        maxLength: 24,
        description: 'Normalized digits if available.',
      },
    },
  },
  open_app: {
    name: 'open_app',
    description: 'Open an allowlisted application (Spotify, YouTube Music, YouTube, Maps, Calendar, Gmail, WhatsApp, GitHub).',
    capability: 'open_app',
    actionType: 'open_app',
    properties: {
      appName: {
        type: 'string',
        required: true,
        minLength: 2,
        maxLength: 40,
        description: 'Allowlisted app name.',
      },
    },
  },
  toggle_device: {
    name: 'toggle_device',
    description: 'Toggle a device control (wifi, bluetooth, dnd, flashlight).',
    capability: 'device_control',
    properties: {
      setting: {
        type: 'string',
        required: true,
        enum: ['wifi', 'bluetooth', 'dnd', 'flashlight'],
        description: 'Device setting identifier.',
      },
      enabled: {
        type: 'boolean',
        required: true,
        description: 'Target enabled state.',
      },
    },
  },
  set_brightness: {
    name: 'set_brightness',
    description: 'Adjust screen brightness percentage between 25 and 100.',
    capability: 'device_control',
    actionType: 'set_brightness',
    properties: {
      level: {
        type: 'number',
        required: true,
        min: 25,
        max: 100,
        description: 'Brightness percentage (25-100).',
      },
    },
  },
  set_alarm: {
    name: 'set_alarm',
    description: 'Schedule a countdown alarm or reminder.',
    capability: 'set_alarm',
    actionType: 'set_alarm',
    properties: {
      label: {
        type: 'string',
        required: true,
        minLength: 1,
        maxLength: 80,
        description: 'Alarm label.',
      },
      minutesFromNow: {
        type: 'number',
        required: true,
        min: 0.1,
        max: 1440,
        description: 'Minutes from now (0.1 to 1440).',
      },
    },
  },
  play_music: {
    name: 'play_music',
    description: 'Play ambient audio from the built-in synth engine.',
    capability: 'play_music',
    actionType: 'play_music',
    properties: {
      query: {
        type: 'string',
        required: true,
        minLength: 1,
        maxLength: 60,
        description: 'Mood or track style (focus, calm, energize).',
      },
    },
  },
  create_task: {
    name: 'create_task',
    description: 'Add a task to the local priority ledger.',
    capability: 'manage_memory',
    actionType: 'add_task',
    properties: {
      title: {
        type: 'string',
        required: true,
        minLength: 1,
        maxLength: 200,
        description: 'Task description.',
      },
      priority: {
        type: 'string',
        required: false,
        enum: ['high', 'normal'],
        description: 'Task priority.',
      },
    },
  },
  create_note: {
    name: 'create_note',
    description: 'Save a quick note in local storage.',
    capability: 'manage_memory',
    actionType: 'add_note',
    properties: {
      content: {
        type: 'string',
        required: true,
        minLength: 1,
        maxLength: 1000,
        description: 'Note content.',
      },
    },
  },
  read_notes: {
    name: 'read_notes',
    description: 'Search or list saved notes and pending tasks.',
    capability: null,
    properties: {
      query: {
        type: 'string',
        required: false,
        maxLength: 120,
        description: 'Optional keyword filter.',
      },
    },
  },
  save_memory: {
    name: 'save_memory',
    description: 'Save a persistent long-term memory fact in local storage.',
    capability: 'manage_memory',
    properties: {
      key: {
        type: 'string',
        required: true,
        minLength: 1,
        maxLength: 80,
        description: 'Short label/topic for the memory.',
      },
      value: {
        type: 'string',
        required: true,
        minLength: 1,
        maxLength: 500,
        description: 'Fact to remember.',
      },
      category: {
        type: 'string',
        required: false,
        enum: ['preference', 'fact', 'academic', 'personal'],
        description: 'Memory category.',
      },
    },
  },
  read_memory: {
    name: 'read_memory',
    description: 'Search long-term memory facts stored locally.',
    capability: null,
    properties: {
      query: {
        type: 'string',
        required: false,
        maxLength: 120,
        description: 'Optional search keyword.',
      },
    },
  },
  calculate: {
    name: 'calculate',
    description: 'Evaluate a deterministic arithmetic expression safely without eval().',
    capability: null,
    properties: {
      expression: {
        type: 'string',
        required: true,
        minLength: 1,
        maxLength: 120,
        description: 'Arithmetic expression (+, -, *, /, %, ^, parentheses).',
      },
    },
  },
  web_search: {
    name: 'web_search',
    description: 'Search the live web when network search is enabled.',
    capability: null,
    properties: {
      query: {
        type: 'string',
        required: true,
        minLength: 2,
        maxLength: 200,
        description: 'Search query string.',
      },
    },
  },
};

export interface SchemaValidationResult {
  valid: boolean;
  sanitizedArgs?: Record<string, string | number | boolean>;
  error?: string;
}

export function validateToolArguments(
  toolName: string,
  rawArgs: unknown
): SchemaValidationResult {
  const def = TOOL_REGISTRY[toolName as ToolName];
  if (!def) {
    return { valid: false, error: `Unknown tool "${toolName}".` };
  }
  if (!rawArgs || typeof rawArgs !== 'object' || Array.isArray(rawArgs)) {
    return { valid: false, error: `Arguments for "${toolName}" must be a JSON object.` };
  }

  const input = rawArgs as Record<string, unknown>;
  const sanitized: Record<string, string | number | boolean> = {};

  // Reject unexpected extra properties to keep calls strictly schema-bound
  for (const key of Object.keys(input)) {
    if (!(key in def.properties)) {
      return { valid: false, error: `Unexpected argument "${key}" for tool "${toolName}".` };
    }
  }

  for (const [propName, rules] of Object.entries(def.properties)) {
    const val = input[propName];
    if (val === undefined || val === null) {
      if (rules.required) {
        return { valid: false, error: `Missing required argument "${propName}" for tool "${toolName}".` };
      }
      continue;
    }

    if (rules.type === 'string') {
      if (typeof val !== 'string') {
        return { valid: false, error: `Argument "${propName}" must be a string.` };
      }
      const trimmed = val.trim();
      if (rules.minLength !== undefined && trimmed.length < rules.minLength) {
        return { valid: false, error: `Argument "${propName}" is too short (min ${rules.minLength}).` };
      }
      if (rules.maxLength !== undefined && trimmed.length > rules.maxLength) {
        return { valid: false, error: `Argument "${propName}" exceeds max length ${rules.maxLength}.` };
      }
      if (rules.enum && !rules.enum.includes(trimmed)) {
        return {
          valid: false,
          error: `Argument "${propName}" must be one of: ${rules.enum.join(', ')}.`,
        };
      }
      sanitized[propName] = trimmed;
    } else if (rules.type === 'number') {
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        return { valid: false, error: `Argument "${propName}" must be a finite number.` };
      }
      if (rules.min !== undefined && val < rules.min) {
        return { valid: false, error: `Argument "${propName}" must be >= ${rules.min}.` };
      }
      if (rules.max !== undefined && val > rules.max) {
        return { valid: false, error: `Argument "${propName}" must be <= ${rules.max}.` };
      }
      sanitized[propName] = val;
    } else if (rules.type === 'boolean') {
      if (typeof val !== 'boolean') {
        return { valid: false, error: `Argument "${propName}" must be a boolean.` };
      }
      sanitized[propName] = val;
    }
  }

  return { valid: true, sanitizedArgs: sanitized };
}

/**
 * Safe recursive-descent arithmetic evaluator (+, -, *, /, %, ^, parentheses).
 * Never uses eval() or Function().
 */
export function evaluateSafeArithmetic(expr: string): { ok: true; value: number } | { ok: false; error: string } {
  const normalized = normalizePercentageExpression(expr);
  const cleaned = normalized.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').trim();
  if (!cleaned) return { ok: false, error: 'Empty arithmetic expression.' };
  if (!/^[\d+\-*/%^().\s]+$/.test(cleaned)) {
    return { ok: false, error: 'Expression contains unsupported characters.' };
  }

  let pos = 0;
  const skipWs = () => {
    while (pos < cleaned.length && /\s/.test(cleaned[pos])) pos += 1;
  };

  const parseExpression = (): number => {
    let left = parseTerm();
    skipWs();
    while (pos < cleaned.length && (cleaned[pos] === '+' || cleaned[pos] === '-')) {
      const op = cleaned[pos++];
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
      skipWs();
    }
    return left;
  };

  const parseTerm = (): number => {
    let left = parsePower();
    skipWs();
    while (
      pos < cleaned.length &&
      (cleaned[pos] === '*' || cleaned[pos] === '/' || cleaned[pos] === '%')
    ) {
      const op = cleaned[pos++];
      const right = parsePower();
      if ((op === '/' || op === '%') && right === 0) {
        throw new Error('Division by zero.');
      }
      left = op === '*' ? left * right : op === '/' ? left / right : left % right;
      skipWs();
    }
    return left;
  };

  const parsePower = (): number => {
    let base = parseUnary();
    skipWs();
    if (pos < cleaned.length && cleaned[pos] === '^') {
      pos += 1;
      const exp = parsePower();
      if (Math.abs(exp) > 1000) {
        throw new Error('Exponent out of safe range.');
      }
      base = Math.pow(base, exp);
    }
    return base;
  };

  const parseUnary = (): number => {
    skipWs();
    if (cleaned[pos] === '+') {
      pos += 1;
      return parseUnary();
    }
    if (cleaned[pos] === '-') {
      pos += 1;
      return -parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): number => {
    skipWs();
    if (cleaned[pos] === '(') {
      pos += 1;
      const value = parseExpression();
      skipWs();
      if (cleaned[pos] !== ')') {
        throw new Error('Unmatched parenthesis.');
      }
      pos += 1;
      return value;
    }

    const start = pos;
    let seenDot = false;
    while (pos < cleaned.length && (/\d/.test(cleaned[pos]) || (cleaned[pos] === '.' && !seenDot))) {
      if (cleaned[pos] === '.') seenDot = true;
      pos += 1;
    }
    if (start === pos) {
      throw new Error(`Unexpected token at position ${pos}.`);
    }
    const num = Number(cleaned.slice(start, pos));
    if (!Number.isFinite(num)) {
      throw new Error('Numeric overflow.');
    }
    return num;
  };

  try {
    const result = parseExpression();
    skipWs();
    if (pos !== cleaned.length) {
      return { ok: false, error: `Unexpected trailing characters starting at "${cleaned.slice(pos)}".` };
    }
    if (!Number.isFinite(result)) {
      return { ok: false, error: 'Result is not a finite number.' };
    }
    const rounded = Math.abs(result) < 1e12 ? Number(result.toPrecision(12)) : result;
    return { ok: true, value: rounded };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Invalid expression.' };
  }
}

export interface ExecutorPermissionCheckResult {
  allowed: boolean;
  verdict: 'allow' | 'ask' | 'deny';
  capability: PermissionCapability;
  reason?: string;
}

/**
 * Executor-layer Permission Vault gate.
 * Rejects any action whose vault state is DENY or unconfirmed ASK,
 * regardless of which caller (UI, chat router, or agent loop) invoked it.
 */
export function verifyActionPermissionAtExecutor(
  policies: Record<PermissionCapability, PermissionPolicy>,
  actionType: DeviceActionType,
  explicitlyApprovedOnce = false
): ExecutorPermissionCheckResult {
  const capability = ACTION_TO_CAPABILITY[actionType];
  const verdict = evaluatePermission(policies, capability);

  if (verdict === 'deny') {
    return {
      allowed: false,
      verdict,
      capability,
      reason: `Blocked at executor: "${capability}" is set to Deny in the Permission Vault.`,
    };
  }

  if (verdict === 'ask' && !explicitlyApprovedOnce) {
    return {
      allowed: false,
      verdict,
      capability,
      reason: `Blocked at executor: "${capability}" requires explicit confirmation (policy: Ask).`,
    };
  }

  return { allowed: true, verdict, capability };
}

export interface ToolExecutionContext {
  policies: Record<PermissionCapability, PermissionPolicy>;
  notes: NoteItem[];
  tasks: TaskItem[];
  memoryFacts: MemoryFact[];
  webSearchEnabled: boolean;
  isOnline: boolean;
  approvedOnce?: boolean;
  onWebSearch?: (query: string, signal?: AbortSignal) => Promise<{ summary: string; links: Array<{ title: string; uri: string; index?: number }> }>;
  onCreateTask?: (title: string, priority: 'high' | 'normal') => void;
  onCreateNote?: (content: string) => void;
  onSaveMemory?: (key: string, value: string, category: MemoryFact['category']) => void;
  signal?: AbortSignal;
}

export interface ToolExecutionResult {
  ok: boolean;
  toolName: ToolName;
  status: 'ok' | 'error' | 'blocked' | 'pending-approval';
  observation: string;
  capability?: PermissionCapability;
  data?: Record<string, unknown>;
}

export async function executeRegisteredTool(
  toolName: string,
  rawArgs: unknown,
  ctx: ToolExecutionContext
): Promise<ToolExecutionResult> {
  if (ctx.signal?.aborted) {
    return {
      ok: false,
      toolName: toolName as ToolName,
      status: 'error',
      observation: 'Tool execution aborted by user.',
    };
  }

  const validation = validateToolArguments(toolName, rawArgs);
  if (!validation.valid || !validation.sanitizedArgs) {
    return {
      ok: false,
      toolName: toolName as ToolName,
      status: 'error',
      observation: `Schema validation failed: ${validation.error}`,
    };
  }

  const args = validation.sanitizedArgs;
  const def = TOOL_REGISTRY[toolName as ToolName];

  // Enforce Permission Vault strictly at the executor layer
  if (def.capability) {
    const verdict = evaluatePermission(ctx.policies, def.capability);
    if (verdict === 'deny') {
      return {
        ok: false,
        toolName: def.name,
        status: 'blocked',
        capability: def.capability,
        observation: `Permission Vault rejected "${def.name}": capability "${def.capability}" is set to Deny.`,
      };
    }
    if (verdict === 'ask' && !ctx.approvedOnce) {
      return {
        ok: false,
        toolName: def.name,
        status: 'pending-approval',
        capability: def.capability,
        observation: `Awaiting user confirmation for "${def.name}" (capability "${def.capability}" is set to Ask).`,
        data: args,
      };
    }
  }

  switch (def.name) {
    case 'calculate': {
      const expr = String(args.expression);
      const res = evaluateSafeArithmetic(expr);
      if (!res.ok) {
        return {
          ok: false,
          toolName: def.name,
          status: 'error',
          observation: `Calculation error for "${expr}": ${res.error}`,
        };
      }
      return {
        ok: true,
        toolName: def.name,
        status: 'ok',
        observation: `${expr} = ${res.value}`,
        data: { expression: expr, result: res.value },
      };
    }

    case 'read_notes': {
      const query = String(args.query || '').trim();
      const matchedNotes = ctx.notes
        .map((n) => ({ item: n, score: scoreTextRelevance(n.content, query) }))
        .filter((r) => r.score > 0)
        .sort((a, b) => b.score - a.score)
        .map((r) => r.item);
      const matchedTasks = ctx.tasks
        .filter((t) => !t.completed)
        .map((t) => ({ item: t, score: scoreTextRelevance(t.title, query) }))
        .filter((r) => r.score > 0)
        .sort((a, b) => b.score - a.score)
        .map((r) => r.item);
      const summaryParts: string[] = [];
      if (matchedTasks.length > 0) {
        summaryParts.push(
          `Pending tasks (${matchedTasks.length}): ${matchedTasks.slice(0, 5).map((t) => t.title).join('; ')}`
        );
      }
      if (matchedNotes.length > 0) {
        summaryParts.push(
          `Notes (${matchedNotes.length}): ${matchedNotes.slice(0, 5).map((n) => n.content).join(' | ')}`
        );
      }
      return {
        ok: true,
        toolName: def.name,
        status: 'ok',
        observation:
          summaryParts.length > 0
            ? summaryParts.join('. ')
            : query
              ? `No notes or pending tasks matched "${query}".`
              : 'No saved notes or pending tasks found.',
        data: { notesCount: matchedNotes.length, tasksCount: matchedTasks.length },
      };
    }

    case 'read_memory': {
      const query = String(args.query || '').trim();
      const matches = ctx.memoryFacts
        .map((m) => ({
          item: m,
          score: scoreTextRelevance(`${m.key} ${m.value} ${m.category}`, query),
        }))
        .filter((r) => r.score > 0)
        .sort((a, b) => b.score - a.score)
        .map((r) => r.item);
      return {
        ok: true,
        toolName: def.name,
        status: 'ok',
        observation:
          matches.length > 0
            ? matches
                .slice(0, 6)
                .map((m) => `${m.key}: ${m.value}`)
                .join(' | ')
            : query
              ? `No long-term memories matched "${query}".`
              : 'Long-term memory is currently empty.',
        data: { count: matches.length, matches: matches.slice(0, 6) },
      };
    }

    case 'create_task': {
      const title = String(args.title);
      const priority = args.priority === 'high' ? 'high' : 'normal';
      if (ctx.onCreateTask) {
        ctx.onCreateTask(title, priority);
        return {
          ok: true,
          toolName: def.name,
          status: 'ok',
          observation: `Added task "${title}" (${priority} priority).`,
          data: { title, priority, persisted: true },
        };
      }
      return {
        ok: true,
        toolName: def.name,
        status: 'ok',
        observation: `Validated task "${title}" (${priority} priority).`,
        data: { title, priority, persisted: false },
      };
    }

    case 'create_note': {
      const content = String(args.content);
      if (ctx.onCreateNote) {
        ctx.onCreateNote(content);
        return {
          ok: true,
          toolName: def.name,
          status: 'ok',
          observation: `Saved note: "${content.slice(0, 80)}"`,
          data: { content, persisted: true },
        };
      }
      return {
        ok: true,
        toolName: def.name,
        status: 'ok',
        observation: `Validated note ready (${content.length} chars).`,
        data: { content, persisted: false },
      };
    }

    case 'save_memory': {
      const key = String(args.key);
      const value = String(args.value);
      const category = (
        ['preference', 'fact', 'academic', 'personal'].includes(String(args.category))
          ? String(args.category)
          : 'fact'
      ) as MemoryFact['category'];
      if (ctx.onSaveMemory) {
        ctx.onSaveMemory(key, value, category);
        return {
          ok: true,
          toolName: def.name,
          status: 'ok',
          observation: `Remembered ${key}: ${value}`,
          data: { key, value, category, persisted: true },
        };
      }
      return {
        ok: true,
        toolName: def.name,
        status: 'ok',
        observation: `Validated memory "${key}" ready.`,
        data: { key, value, category, persisted: false },
      };
    }

    case 'web_search': {
      if (!ctx.webSearchEnabled) {
        return {
          ok: false,
          toolName: def.name,
          status: 'blocked',
          observation: 'Web search is disabled (offline mode enforced). Toggle web search ON to query external sources.',
        };
      }
      if (!ctx.isOnline) {
        return {
          ok: false,
          toolName: def.name,
          status: 'error',
          observation: 'Device is offline; cannot execute web_search.',
        };
      }
      if (!ctx.onWebSearch) {
        return {
          ok: false,
          toolName: def.name,
          status: 'error',
          observation: 'No web search transport configured.',
        };
      }
      try {
        const res = await ctx.onWebSearch(String(args.query), ctx.signal);
        return {
          ok: true,
          toolName: def.name,
          status: 'ok',
          observation: res.summary || 'Search completed with no matching results.',
          data: { links: res.links },
        };
      } catch (err) {
        return {
          ok: false,
          toolName: def.name,
          status: 'error',
          observation: err instanceof Error ? err.message : 'Web search failed.',
        };
      }
    }

    case 'open_app': {
      const appName = String(args.appName);
      const resolved = resolveSupportedApp(appName);
      if (!resolved) {
        return {
          ok: false,
          toolName: def.name,
          status: 'error',
          observation: `App "${appName}" is not in the allowlist. Allowed: Spotify, YouTube Music, YouTube, Google Maps, Google Calendar, Gmail, WhatsApp, GitHub.`,
        };
      }
      return {
        ok: true,
        toolName: def.name,
        status: 'ok',
        observation: `Prepared launch for ${resolved.name} (${resolved.url}).`,
        data: { appName: resolved.name, url: resolved.url },
      };
    }

    case 'open_dialer': {
      const target = String(args.target);
      const phone = validatePhoneNumber(String(args.phoneNumber || target));
      return {
        ok: true,
        toolName: def.name,
        status: 'ok',
        observation: phone
          ? `Prepared dialer link for ${phone}.`
          : `Target "${target}" needs valid phone digits before dialing.`,
        data: { target, phoneNumber: phone || '' },
      };
    }

    default:
      return {
        ok: true,
        toolName: def.name,
        status: 'ok',
        observation: `Validated "${def.name}" call ready.`,
        data: args,
      };
  }
}

/**
 * Validates that a model ID or folder name cannot perform path traversal.
 */
export function isSafeModelIdentifier(id: string): boolean {
  return /^[a-z0-9._-]+$/i.test(id) && !id.includes('..') && id.length <= 100;
}

/**
 * Validates a Hugging Face repo identifier strictly (owner/repo).
 */
export function isSafeHuggingFaceRepo(repo: string): boolean {
  const cleaned = repo.trim().replace(/^https?:\/\/huggingface\.co\//i, '').replace(/\/+$/, '');
  return /^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(cleaned) && !cleaned.includes('..');
}
