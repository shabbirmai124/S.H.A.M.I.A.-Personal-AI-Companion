import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  ListChecks,
  Phone,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { SYSTEM_NAME } from '../lib/memoryStore';
import type { GroundingLink, HudMessage, PendingAction } from '../types/shamia';
import { BreathingGuide } from './BreathingGuide';

interface HudMessageCardProps {
  message: HudMessage;
  userLabel: string;
  onResolveAction: (
    messageId: string,
    action: PendingAction,
    decision: 'authorize-once' | 'always-allow' | 'deny',
    overridePhone?: string
  ) => void;
  onSpeakMessage?: (text: string) => void;
  onRetryPrompt?: (prompt: string) => void;
}

const SOURCE_TEXT: Record<NonNullable<HudMessage['source']>, string> = {
  'offline-core': 'Offline Core (Non-LLM)',
  'webgpu-local': 'Local ONNX',
  'ollama-local': 'Local Ollama',
  'cloud-gemini': 'Cloud API',
  'cloud-research': 'Cited Web Search',
  'permission-gate': 'Permission Vault',
};

function renderInlineTokens(text: string, groundingLinks?: GroundingLink[]) {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[\d+\])/g);
  return tokens.map((tok, idx) => {
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-on-surface">
          {tok.slice(2, -2)}
        </strong>
      );
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 rounded bg-surface-variant text-primary-hover font-mono text-[13px]"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    const citeMatch = tok.match(/^\[(\d+)\]$/);
    if (citeMatch && groundingLinks && groundingLinks.length > 0) {
      const citeNum = parseInt(citeMatch[1], 10);
      const target = groundingLinks.find((l, i) => (l.index ?? i + 1) === citeNum);
      if (target) {
        return (
          <a
            key={idx}
            href={target.uri}
            target="_blank"
            rel="noopener noreferrer"
            title={`${target.title}`}
            aria-label={`Source ${citeNum}: ${target.title}`}
            className="inline-flex items-center px-1 mx-0.5 rounded bg-primary-container text-primary-hover font-mono-tabular text-[11px] font-semibold hover:underline"
          >
            [{citeNum}]
          </a>
        );
      }
    }
    return <span key={idx}>{tok}</span>;
  });
}

function renderFormattedText(text: string, groundingLinks?: GroundingLink[]) {
  const blocks = text.split(/(```[\s\S]*?```)/g);
  return blocks.map((block, blockIdx) => {
    if (block.startsWith('```') && block.endsWith('```')) {
      const inner = block.slice(3, -3).replace(/^[a-z0-9_-]+\n/i, '');
      return (
        <pre
          key={`code-${blockIdx}`}
          className="my-2 p-3 rounded-lg bg-bg border border-outline overflow-x-auto font-mono text-xs text-on-surface-secondary leading-relaxed"
        >
          <code>{inner}</code>
        </pre>
      );
    }

    const lines = block.split('\n');
    return lines.map((line, lineIdx) => {
      const trimmed = line.trim();
      if (!trimmed) {
        return <span key={`${blockIdx}-${lineIdx}`} className="block h-1.5" />;
      }
      if (/^-{3,}$/.test(trimmed)) {
        return <hr key={`${blockIdx}-${lineIdx}`} className="my-2 border-outline" />;
      }
      const headingMatch = trimmed.match(/^#{1,4}\s+(.*)$/);
      if (headingMatch) {
        return (
          <span
            key={`${blockIdx}-${lineIdx}`}
            className="block font-semibold text-primary-hover text-[15px] pt-1.5"
          >
            {renderInlineTokens(headingMatch[1], groundingLinks)}
          </span>
        );
      }
      const bulletMatch = trimmed.match(/^(?:\*|-|•)\s+(.*)$/);
      if (bulletMatch) {
        return (
          <span key={`${blockIdx}-${lineIdx}`} className="flex items-start gap-2 pl-1">
            <span className="text-primary select-none shrink-0" aria-hidden="true">
              •
            </span>
            <span className="min-w-0 flex-1">
              {renderInlineTokens(bulletMatch[1], groundingLinks)}
            </span>
          </span>
        );
      }
      const numMatch = trimmed.match(/^(\d+)\.\s+(.*)$/);
      if (numMatch) {
        return (
          <span key={`${blockIdx}-${lineIdx}`} className="flex items-start gap-2 pl-1">
            <span className="text-primary font-mono-tabular text-xs mt-1 shrink-0">
              {numMatch[1]}.
            </span>
            <span className="min-w-0 flex-1">
              {renderInlineTokens(numMatch[2], groundingLinks)}
            </span>
          </span>
        );
      }
      return (
        <span key={`${blockIdx}-${lineIdx}`} className="block">
          {renderInlineTokens(line, groundingLinks)}
        </span>
      );
    });
  });
}

export function HudMessageCard({
  message,
  userLabel,
  onResolveAction,
  onSpeakMessage,
  onRetryPrompt,
}: HudMessageCardProps) {
  const isUser = message.role === 'user';
  const action = message.pendingAction;
  const [traceOpen, setTraceOpen] = useState(false);

  const [phoneInput, setPhoneInput] = useState(
    action?.payload?.phoneNumber ? String(action.payload.phoneNumber) : ''
  );

  const timeFormatted = new Date(message.timestamp).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  const provenanceBadge = message.provenance
    ? message.provenance.blockedByStrictMode
      ? 'Strict Gate Blocked'
      : message.provenance.exactWeightsVerified
        ? 'Verified Weights'
        : 'Fallback Route'
    : null;

  return (
    <article
      className={`flex flex-col gap-2 py-4 border-b border-outline/60 last:border-b-0 ${
        isUser ? 'items-end' : 'items-start'
      }`}
    >
      {/* Message header metadata (monospace for data, >=11px) */}
      <div className="flex flex-wrap items-center gap-2 text-xs text-on-surface-muted">
        <span className={`font-semibold ${isUser ? 'text-on-surface-secondary' : 'text-primary'}`}>
          {isUser ? userLabel : SYSTEM_NAME}
        </span>
        <span aria-hidden="true">·</span>
        <time className="font-mono-tabular">{timeFormatted}</time>
        {!isUser && message.source && (
          <>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">{SOURCE_TEXT[message.source]}</span>
          </>
        )}
        {!isUser && provenanceBadge && (
          <>
            <span aria-hidden="true">·</span>
            <span
              className={`font-mono-tabular ${
                message.provenance?.blockedByStrictMode
                  ? 'text-error'
                  : message.provenance?.exactWeightsVerified
                    ? 'text-success'
                    : 'text-warning'
              }`}
            >
              {provenanceBadge}
            </span>
          </>
        )}
        {!isUser && message.metrics && (
          <>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">
              {message.metrics.elapsedMs}ms
              {message.metrics.tokensPerSec ? ` · ${message.metrics.tokensPerSec} tok/s` : ''}
            </span>
          </>
        )}
        {!isUser && onSpeakMessage && (
          <button
            type="button"
            onClick={() => onSpeakMessage(message.text)}
            aria-label="Speak message aloud"
            title="Speak aloud"
            className="inline-flex items-center justify-center min-h-[32px] min-w-[32px] rounded-lg text-on-surface-muted hover:text-primary hover:bg-surface-variant transition-colors"
          >
            <Volume2 className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Main message surface (16px minimum body, >=1.5 line height) */}
      <div
        className={`max-w-[94%] sm:max-w-[84%] rounded-2xl px-4 py-3 text-base leading-relaxed border ${
          message.isError
            ? 'bg-error-container border-error/40 text-on-surface'
            : isUser
              ? 'bg-surface-elevated border-outline-strong text-on-surface'
              : 'bg-surface border-outline text-on-surface'
        }`}
      >
        {message.isError && (
          <div className="flex items-center gap-2 text-xs font-semibold text-error mb-2">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Action failed</span>
          </div>
        )}

        <div className="space-y-1 break-words">
          {renderFormattedText(message.text, message.groundingLinks)}
        </div>

        {/* Retry affordance on error messages */}
        {message.isError && message.retryPrompt && onRetryPrompt && (
          <button
            type="button"
            onClick={() => onRetryPrompt(message.retryPrompt!)}
            className="mt-3 min-h-[44px] px-4 rounded-lg bg-surface-elevated border border-outline-strong text-xs font-semibold text-on-surface hover:border-primary inline-flex items-center gap-2 transition-colors"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            <span>Retry</span>
          </button>
        )}

        {/* Collapsed Hermes-style Agent Plan & Trace */}
        {message.agentTrace && (
          <div className="mt-3 pt-3 border-t border-outline">
            <button
              type="button"
              aria-expanded={traceOpen}
              onClick={() => setTraceOpen((v) => !v)}
              className="min-h-[36px] w-full flex items-center justify-between gap-2 text-xs font-medium text-on-surface-secondary hover:text-primary transition-colors"
            >
              <span className="inline-flex items-center gap-1.5">
                <ListChecks className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                <span>
                  {traceOpen ? 'Hide plan' : 'Show plan'} ·{' '}
                  <span className="font-mono-tabular">
                    {message.agentTrace.toolCallCount}/{message.agentTrace.maxToolCalls} tool calls
                    {message.agentTrace.retries > 0
                      ? ` · ${message.agentTrace.retries} retry`
                      : ''}
                  </span>
                </span>
              </span>
              {traceOpen ? (
                <ChevronUp className="w-4 h-4 shrink-0" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
            </button>

            {traceOpen && (
              <div className="mt-2 p-3 rounded-lg bg-bg border border-outline flex flex-col gap-2 text-xs">
                <p className="text-on-surface-secondary">
                  <strong className="text-on-surface">Plan:</strong> {message.agentTrace.plan}
                </p>
                <ol className="flex flex-col gap-2 pt-2 border-t border-outline/60">
                  {message.agentTrace.steps.map((s) => (
                    <li key={s.step} className="flex flex-col gap-0.5">
                      <div className="flex flex-wrap items-center gap-2 font-mono-tabular">
                        <span className="text-primary font-semibold">
                          {s.step}. {s.phase}
                        </span>
                        {s.toolName && (
                          <span className="text-secondary">{s.toolName}</span>
                        )}
                        {s.status && (
                          <span
                            className={
                              s.status === 'ok'
                                ? 'text-success'
                                : s.status === 'blocked' || s.status === 'error'
                                  ? 'text-error'
                                  : 'text-warning'
                            }
                          >
                            [{s.status}]
                          </span>
                        )}
                        {typeof s.durationMs === 'number' && (
                          <span className="text-on-surface-muted">{s.durationMs}ms</span>
                        )}
                      </div>
                      <p className="text-on-surface-muted">{s.summary}</p>
                      {s.argsJson && (
                        <code className="text-[11px] font-mono text-on-surface-secondary break-all">
                          args: {s.argsJson}
                        </code>
                      )}
                      {s.observation && (
                        <p className="text-[11px] font-mono text-on-surface-secondary break-words">
                          obs: {s.observation}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        )}

        {/* Inline English Fluency Tip */}
        {message.coachingTip &&
          (message.coachingTip.naturalPhrase || message.coachingTip.tip) && (
            <div className="mt-3 pt-3 border-t border-outline text-xs flex flex-col gap-1.5">
              <div className="flex items-center gap-1.5 text-primary font-semibold">
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                <span>Natural English Tip</span>
              </div>
              {message.coachingTip.naturalPhrase && (
                <p className="text-on-surface-secondary">
                  Smoother phrasing:{' '}
                  <span className="text-primary-hover font-medium">
                    &ldquo;{message.coachingTip.naturalPhrase}&rdquo;
                  </span>
                </p>
              )}
              {message.coachingTip.tip && (
                <p className="text-on-surface-muted">{message.coachingTip.tip}</p>
              )}
            </div>
          )}

        {/* Inline Guided Breathing */}
        {message.showBreathingTool && (
          <div className="mt-3 pt-3 border-t border-outline">
            <BreathingGuide />
          </div>
        )}

        {/* Numbered Web Search Citations List */}
        {message.groundingLinks && message.groundingLinks.length > 0 && (
          <div className="mt-3 pt-3 border-t border-outline flex flex-col gap-1.5">
            <p className="text-xs font-semibold text-on-surface-muted">Sources</p>
            <ol className="flex flex-col gap-1.5 text-xs">
              {message.groundingLinks.map((link, i) => {
                const num = link.index ?? i + 1;
                return (
                  <li key={`${link.uri}-${i}`} className="flex items-start gap-2">
                    <span className="font-mono-tabular text-primary font-semibold shrink-0">
                      [{num}]
                    </span>
                    <a
                      href={link.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-primary-hover hover:underline min-w-0"
                    >
                      <span className="truncate">{link.title}</span>
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    </a>
                  </li>
                );
              })}
            </ol>
          </div>
        )}

        {/* Permission Gate Action Card */}
        {action && (
          <div
            data-testid={`permission-card-${action.id}`}
            className="mt-3 pt-3 border-t border-outline flex flex-col gap-3"
          >
            <div className="flex items-start gap-2.5">
              {action.status === 'pending' && (
                <ShieldAlert className="w-4 h-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
              )}
              {action.status === 'approved' && (
                <ShieldCheck className="w-4 h-4 text-success shrink-0 mt-0.5" aria-hidden="true" />
              )}
              {(action.status === 'denied' || action.status === 'blocked') && (
                <ShieldX className="w-4 h-4 text-error shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-on-surface">{action.title}</p>
                <p className="text-xs text-on-surface-muted mt-0.5">{action.detail}</p>
              </div>
            </div>

            {action.status === 'pending' && (
              <>
                {action.type === 'dial_contact' && (
                  <label className="flex items-center gap-2 text-xs text-on-surface-muted">
                    <Phone className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                    <span className="sr-only">Confirm phone number</span>
                    <input
                      type="tel"
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      placeholder="Confirm phone digits (e.g. +15550199)"
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-bg border border-outline-strong text-sm text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:border-primary"
                    />
                  </label>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onResolveAction(message.id, action, 'authorize-once', phoneInput)
                    }
                    className="min-h-[44px] px-4 py-2 rounded-lg bg-primary text-on-primary text-xs font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap"
                  >
                    Authorize Once
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onResolveAction(message.id, action, 'always-allow', phoneInput)
                    }
                    className="min-h-[44px] px-4 py-2 rounded-lg bg-surface-elevated border border-outline-strong text-on-surface text-xs font-medium hover:border-primary transition-colors whitespace-nowrap"
                  >
                    Always Allow
                  </button>
                  <button
                    type="button"
                    onClick={() => onResolveAction(message.id, action, 'deny')}
                    className="min-h-[44px] px-4 py-2 rounded-lg bg-error-container border border-error/40 text-error text-xs font-semibold hover:opacity-90 transition-opacity whitespace-nowrap"
                  >
                    Deny
                  </button>
                </div>
              </>
            )}

            {action.status === 'approved' && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-success">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  <span>Authorized &amp; executed</span>
                </span>
                {action.type === 'open_app' && action.payload.url && (
                  <a
                    href={String(action.payload.url)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-primary-hover hover:underline min-h-[36px]"
                  >
                    <span>Open {String(action.payload.appName || 'App')}</span>
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                )}
                {action.type === 'dial_contact' && action.payload.phoneNumber && (
                  <a
                    href={`tel:${String(action.payload.phoneNumber)}`}
                    className="inline-flex items-center gap-1 text-primary-hover hover:underline min-h-[36px]"
                  >
                    <span>Dial {String(action.payload.phoneNumber)}</span>
                    <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                )}
              </div>
            )}

            {action.status === 'denied' && (
              <p className="text-xs text-error">Action declined — permission respected.</p>
            )}

            {action.status === 'blocked' && (
              <p className="text-xs text-error">
                Blocked at executor layer by Permission Vault (Denied).
              </p>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
