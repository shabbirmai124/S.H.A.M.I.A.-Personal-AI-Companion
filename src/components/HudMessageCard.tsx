import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Cpu,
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
import {
  getMessageRuntimeBadgeLabel,
  getMessageRuntimeMode,
  getRuntimeBadgeMeta,
} from '../lib/runtimeMeta';
import type { GroundingLink, HudMessage, PendingAction } from '../types/shamia';

function getSafeHttpUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function sanitizeTelHref(raw: string): string | null {
  const digits = raw.replace(/[^\d+\-()\s]/g, '').trim();
  return digits.length >= 3 ? `tel:${digits}` : null;
}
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
  onOpenModels?: () => void;
  onSwitchOllama?: () => void;
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(code).then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      });
    }
  };

  return (
    <div className="my-2.5 rounded-xl bg-bg border border-outline overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-outline bg-surface">
        <span className="font-mono text-[11px] text-on-surface-muted uppercase tracking-wide">
          {lang || 'code'}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label="Copy code block"
          className="min-h-[30px] px-2 rounded-lg text-[11px] font-medium text-on-surface-secondary hover:text-primary hover:bg-surface-elevated inline-flex items-center gap-1 transition-colors"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-success" aria-hidden="true" />
              <span className="text-success">Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-3 overflow-x-auto font-mono text-xs text-on-surface-secondary leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
}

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
          className="px-1.5 py-0.5 rounded bg-surface border border-outline text-primary-hover font-mono text-[13px]"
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
        const safeUri = getSafeHttpUrl(target.uri);
        if (safeUri) {
          return (
            <a
              key={idx}
              href={safeUri}
              target="_blank"
              rel="noopener noreferrer"
              title={target.title}
              aria-label={`Source ${citeNum}: ${target.title}`}
              className="inline-flex items-center px-1 mx-0.5 rounded bg-primary-container text-primary-hover font-mono-tabular text-[11px] font-semibold hover:underline"
            >
              [{citeNum}]
            </a>
          );
        }
      }
    }
    return <span key={idx}>{tok}</span>;
  });
}

function renderFormattedText(text: string, groundingLinks?: GroundingLink[]) {
  const blocks = text.split(/(```[\s\S]*?```)/g);
  return blocks.map((block, blockIdx) => {
    if (block.startsWith('```') && block.endsWith('```')) {
      const rawInner = block.slice(3, -3);
      const langMatch = rawInner.match(/^([a-z0-9_+-]+)\n/i);
      const lang = langMatch ? langMatch[1] : '';
      const code = langMatch ? rawInner.slice(langMatch[0].length) : rawInner;
      return <CodeBlock key={`code-${blockIdx}`} lang={lang} code={code} />;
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
            className="block font-semibold text-on-surface text-[15px] pt-1.5"
          >
            {renderInlineTokens(headingMatch[1], groundingLinks)}
          </span>
        );
      }
      const bulletMatch = trimmed.match(/^(?:\*|-|•)\s+(.*)$/);
      if (bulletMatch) {
        return (
          <span key={`${blockIdx}-${lineIdx}`} className="flex items-start gap-2 pl-1">
            <span className="text-on-surface-muted select-none shrink-0" aria-hidden="true">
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
            <span className="text-on-surface-muted font-mono-tabular text-xs mt-1 shrink-0">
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
  onOpenModels,
  onSwitchOllama,
}: HudMessageCardProps) {
  const isUser = message.role === 'user';
  const action = message.pendingAction;
  const [traceOpen, setTraceOpen] = useState(false);
  const [errorExpanded, setErrorExpanded] = useState(false);

  const [phoneInput, setPhoneInput] = useState(
    action?.payload?.phoneNumber ? String(action.payload.phoneNumber) : ''
  );

  const timeFormatted = new Date(message.timestamp).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  const runtimeMode = getMessageRuntimeMode(message);
  const badgeMeta = getRuntimeBadgeMeta(runtimeMode);
  const badgeLabel = getMessageRuntimeBadgeLabel(message);
  const badgeClass = message.isError
    ? 'bg-error-container text-error border-error/40'
    : message.source === 'permission-gate'
      ? 'bg-surface-variant text-on-surface-secondary border-outline-strong'
      : badgeMeta.badgeClass;

  const isFallbackReply =
    !isUser &&
    !message.isError &&
    Boolean(
      message.provenance &&
        !message.provenance.exactWeightsVerified &&
        message.provenance.executedModelId &&
        message.provenance.executedModelId !== 'none'
    );

  // Only show tok/s when realistic live neural timing was measured
  const showRealisticTps =
    Boolean(
      message.metrics?.tokensPerSec &&
        message.metrics.elapsedMs >= 250 &&
        message.metrics.approxTokens >= 8 &&
        message.metrics.tokensPerSec <= 250
    ) && message.source !== 'offline-core';

  return (
    <article
      className={`flex flex-col gap-1.5 py-2 transition-opacity duration-200 ${isUser ? 'items-end' : 'items-start'}`}
    >
      {/* Muted metadata header with single semantic runtime badge */}
      <div
        className={`flex items-center justify-between gap-2 w-full max-w-[92%] sm:max-w-[82%] text-xs text-on-surface-muted ${
          isUser ? 'justify-end' : ''
        }`}
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
          <span className="font-medium text-on-surface-secondary">
            {isUser ? userLabel : SYSTEM_NAME}
          </span>
          <span aria-hidden="true">·</span>
          <time className="font-mono-tabular">{timeFormatted}</time>
          {!isUser && (
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[11px] font-medium leading-none ${badgeClass}`}
            >
              {badgeLabel}
            </span>
          )}
          {isFallbackReply && message.provenance?.executedModelId && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full border border-warning/40 bg-warning-container text-warning text-[11px] font-medium leading-none">
              Fallback:{' '}
              {message.provenance.executedModelId === 'shamia-offline-core'
                ? 'Offline Core'
                : message.provenance.executedModelId}
            </span>
          )}
          {!isUser && message.metrics && message.metrics.elapsedMs > 0 && (
            <span className="font-mono-tabular text-[11px] whitespace-nowrap">
              {message.metrics.elapsedMs}ms
              {showRealisticTps ? ` · ${message.metrics.tokensPerSec} tok/s` : ''}
            </span>
          )}
        </div>

        {!isUser && onSpeakMessage && (
          <button
            type="button"
            onClick={() => onSpeakMessage(message.text)}
            aria-label="Speak message aloud"
            title="Speak aloud"
            className="inline-flex items-center justify-center min-h-[36px] min-w-[36px] rounded-lg text-on-surface-muted hover:text-primary hover:bg-surface-variant transition-colors shrink-0"
          >
            <Volume2 className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Main message bubble */}
      <div
        className={`max-w-[92%] sm:max-w-[82%] rounded-2xl px-4 py-3.5 text-[15px] leading-relaxed border ${
          message.isError
            ? 'bg-error-container border-error/40 text-on-surface'
            : isUser
              ? 'bg-surface-variant border-outline-strong text-on-surface'
              : 'bg-surface-elevated border-outline text-on-surface'
        }`}
      >
        {message.isError ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 text-error shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-on-surface">
                    {message.provenance?.blockedByStrictMode
                      ? 'Exact model weights not connected'
                      : 'Unable to complete response'}
                  </p>
                  <p className="text-xs text-on-surface-secondary mt-0.5 leading-snug">
                    {message.provenance?.blockedByStrictMode
                      ? 'Strict Mode prevented fallback routing. Turn Strict Mode off in Models or connect a provider.'
                      : 'Check your connection or active model configuration below.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-expanded={errorExpanded}
                onClick={() => setErrorExpanded((v) => !v)}
                className="min-h-[34px] px-2.5 rounded-lg bg-surface border border-outline text-[11px] font-medium text-on-surface-secondary hover:text-on-surface inline-flex items-center gap-1 shrink-0"
              >
                <span>{errorExpanded ? 'Hide' : 'Details'}</span>
                {errorExpanded ? (
                  <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
            </div>

            {errorExpanded && (
              <div className="p-3 rounded-xl bg-bg/80 border border-outline text-xs text-on-surface-secondary space-y-1 break-words">
                {renderFormattedText(message.text, message.groundingLinks)}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {message.retryPrompt && onRetryPrompt && (
                <button
                  type="button"
                  onClick={() => onRetryPrompt(message.retryPrompt!)}
                  className="min-h-[40px] px-3.5 rounded-xl bg-primary text-on-primary text-xs font-semibold hover:bg-primary-hover inline-flex items-center gap-1.5 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Retry</span>
                </button>
              )}
              {onOpenModels && (
                <button
                  type="button"
                  onClick={onOpenModels}
                  className="min-h-[40px] px-3.5 rounded-xl bg-surface border border-outline-strong text-xs font-medium text-on-surface hover:border-primary inline-flex items-center gap-1.5 transition-colors"
                >
                  <Cpu className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                  <span>Open Models Tab</span>
                </button>
              )}
              {onSwitchOllama && (
                <button
                  type="button"
                  onClick={onSwitchOllama}
                  className="min-h-[40px] px-3.5 rounded-xl bg-surface border border-outline-strong text-xs font-medium text-on-surface hover:border-primary inline-flex items-center gap-1.5 transition-colors"
                >
                  <span>Switch to Ollama</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-1 break-words">
            {renderFormattedText(message.text, message.groundingLinks)}
          </div>
        )}

        {/* Collapsed Agent Plan & Trace */}
        {message.agentTrace && (
          <div className="mt-3 pt-3 border-t border-outline">
            <button
              type="button"
              aria-expanded={traceOpen}
              onClick={() => setTraceOpen((v) => !v)}
              className="min-h-[40px] w-full flex items-center justify-between gap-2 text-xs font-medium text-on-surface-secondary hover:text-primary transition-colors"
            >
              <span className="inline-flex flex-wrap items-center gap-1.5 min-w-0">
                <ListChecks className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                <span>
                  {traceOpen ? 'Hide plan' : 'Show plan'} ·{' '}
                  <span className="font-mono-tabular">
                    {message.agentTrace.toolCallCount}/{message.agentTrace.maxToolCalls} tool calls
                    {message.agentTrace.parallelBatches && message.agentTrace.parallelBatches > 0
                      ? ` · ${message.agentTrace.parallelBatches} parallel`
                      : ''}
                    {message.agentTrace.retries > 0
                      ? ` · ${message.agentTrace.retries} retry`
                      : ''}
                    {typeof message.agentTrace.totalDurationMs === 'number'
                      ? ` · ${message.agentTrace.totalDurationMs}ms`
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
              <div className="mt-2 p-3 rounded-xl bg-bg border border-outline flex flex-col gap-2 text-xs">
                <p className="text-on-surface-secondary">
                  <strong className="text-on-surface">Plan:</strong> {message.agentTrace.plan}
                </p>
                {(message.agentTrace.matchedSkillName ||
                  message.agentTrace.crystallizedSkillName ||
                  (message.agentTrace.deduplicatedCalls ?? 0) > 0) && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {message.agentTrace.matchedSkillName && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-primary-container border border-primary/40 text-primary text-[11px] font-medium">
                        Skill: {message.agentTrace.matchedSkillName}
                      </span>
                    )}
                    {message.agentTrace.crystallizedSkillName && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-success/10 border border-success/40 text-success text-[11px] font-medium">
                        Learned: {message.agentTrace.crystallizedSkillName}
                      </span>
                    )}
                    {(message.agentTrace.deduplicatedCalls ?? 0) > 0 && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-surface-variant border border-outline text-on-surface-secondary text-[11px]">
                        Deduped: {message.agentTrace.deduplicatedCalls}
                      </span>
                    )}
                  </div>
                )}
                <ol className="flex flex-col gap-2 pt-2 border-t border-outline">
                  {message.agentTrace.steps.map((s) => (
                    <li key={s.step} className="flex flex-col gap-0.5">
                      <div className="flex flex-wrap items-center gap-2 font-mono-tabular">
                        <span
                          className={
                            s.phase === 'skill' || s.phase === 'crystallize'
                              ? 'text-primary font-semibold'
                              : 'text-on-surface font-semibold'
                          }
                        >
                          {s.step}. {s.phase}
                        </span>
                        {s.toolName && (
                          <span className="text-primary">{s.toolName}</span>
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
                const safeUri = getSafeHttpUrl(link.uri);
                return (
                  <li key={`${link.uri}-${i}`} className="flex items-start gap-2">
                    <span className="font-mono-tabular text-on-surface-muted font-semibold shrink-0">
                      [{num}]
                    </span>
                    {safeUri ? (
                      <a
                        href={safeUri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-primary hover:underline min-w-0"
                      >
                        <span className="truncate">{link.title}</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      </a>
                    ) : (
                      <span className="truncate text-on-surface-secondary">{link.title}</span>
                    )}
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
                      className="w-full min-h-[48px] px-3 py-2 rounded-xl bg-bg border border-outline text-sm text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:border-primary"
                    />
                  </label>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onResolveAction(message.id, action, 'authorize-once', phoneInput)
                    }
                    className="min-h-[48px] px-4 py-2 rounded-xl bg-primary text-on-primary text-xs font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap"
                  >
                    Authorize Once
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onResolveAction(message.id, action, 'always-allow', phoneInput)
                    }
                    className="min-h-[48px] px-4 py-2 rounded-xl bg-surface border border-outline text-on-surface text-xs font-medium hover:border-primary transition-colors whitespace-nowrap"
                  >
                    Always Allow
                  </button>
                  <button
                    type="button"
                    onClick={() => onResolveAction(message.id, action, 'deny')}
                    className="min-h-[48px] px-4 py-2 rounded-xl bg-error-container border border-error/40 text-error text-xs font-semibold hover:opacity-90 transition-opacity whitespace-nowrap"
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
                {action.type === 'open_app' &&
                  action.payload.url &&
                  getSafeHttpUrl(String(action.payload.url)) && (
                    <a
                      href={getSafeHttpUrl(String(action.payload.url))!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-primary hover:underline min-h-[40px]"
                    >
                      <span>Open {String(action.payload.appName || 'App')}</span>
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    </a>
                  )}
                {action.type === 'dial_contact' &&
                  action.payload.phoneNumber &&
                  sanitizeTelHref(String(action.payload.phoneNumber)) && (
                    <a
                      href={sanitizeTelHref(String(action.payload.phoneNumber))!}
                      className="inline-flex items-center gap-1 text-primary hover:underline min-h-[40px]"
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
