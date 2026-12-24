import type { CoachingTip, ConversationalIntent } from '../types/shamia';
import { detectConversationalIntent } from './intentEngine';
import { evaluateSafeArithmetic } from './toolExecutor';
import { decodeAndSanitizeText } from './webSearchUtils';

export interface OfflineCompanionReply {
  text: string;
  intent: ConversationalIntent;
  coachingTip?: CoachingTip;
  showBreathingTool?: boolean;
}

/**
 * Re-exports the Unicode-safe HTML sanitizer so existing callers stay aligned
 * with one single implementation (no duplicate hand-rolled decoders).
 */
export function cleanHtmlArtifacts(raw: string, preserveNewlines = false): string {
  return decodeAndSanitizeText(raw, preserveNewlines);
}

const ENGLISH_CORRECTIONS: Array<{
  pattern: RegExp;
  naturalPhrase: string;
  tip: string;
}> = [
  {
    pattern: /\byesterday\s+i\s+am\s+going\b/i,
    naturalPhrase: 'Yesterday I went to...',
    tip: 'Use simple past ("went") instead of present continuous ("am going") for completed yesterday actions.',
  },
  {
    pattern: /\bi\s+am\s+go(?:ing)?\s+to\s+office\b/i,
    naturalPhrase: 'I went to the office',
    tip: 'Include "the" before "office" and match the past tense if describing earlier today or yesterday.',
  },
  {
    pattern: /\bdiscuss\s+about\b/i,
    naturalPhrase: 'discuss the plan',
    tip: '"Discuss" already means "talk about", so drop "about" right after it.',
  },
  {
    pattern: /\bmore\s+better\b/i,
    naturalPhrase: 'much better',
    tip: '"Better" is already comparative—pair it with "much" or "far" instead of "more".',
  },
  {
    pattern: /\bi\s+didn['’]?t\s+went\b/i,
    naturalPhrase: "I didn't go",
    tip: 'After "didn’t", always use the base verb ("go") rather than the past form ("went").',
  },
  {
    pattern: /\breturn\s+back\b/i,
    naturalPhrase: 'return / come back',
    tip: '"Return" already means "go back", so avoid pairing it with "back".',
  },
  {
    pattern: /\bi\s+am\s+agree\b/i,
    naturalPhrase: 'I agree',
    tip: '"Agree" is an action verb in English—no "am" needed.',
  },
];

const ENGLISH_DRILL_PROMPTS = [
  'Tell me about one goal you are excited to finish this week, and try using at least two descriptive adjectives.',
  'Imagine you are introducing your work to a new colleague—how would you describe what you do in two clear sentences?',
  'What is one decision you made recently that turned out well? Walk me through your reasoning.',
];

let drillCursor = 0;

export function generateOfflineCompanionReply(
  input: string,
  addressAs: string,
  fullName: string,
  activeModelId = 'offline-core',
  activeModelLabel = 'S.H.A.M.I.A. Offline Core',
  webSearchContext = ''
): OfflineCompanionReply {
  const addr = addressAs.trim();
  const addrSuffix = addr ? `, ${addr}` : '';
  const ownerPhrase = fullName.trim() ? ` for ${fullName.trim()}` : '';
  const trimmed = input.trim();
  const lower = trimmed.toLowerCase();
  const intent = detectConversationalIntent(trimmed);

  // 0. Deterministic arithmetic & percentage solver (works 100% offline with zero eval())
  const pctMatch = trimmed.match(
    /^(?:calc(?:ulate)?|compute|eval(?:uate)?|what\s+is|solve)?\s*[:=]?\s*(\d+(?:\.\d+)?\s*%\s+(?:of|off|(?:tip|tax|more|increase)\s+(?:on|of))\s+\d+(?:\.\d+)?)\s*\??$/i
  );
  const calcMatch = !pctMatch
    ? trimmed.match(
        /^(?:calc(?:ulate)?|compute|eval(?:uate)?|what\s+is|solve)?\s*[:=]?\s*([(\d][\d+\-*/%^().\s×÷−]{1,100}[)\d])\s*\??$/i
      )
    : null;
  if (pctMatch || (calcMatch && /[+\-*/%^×÷−]/.test(calcMatch[1]))) {
    const expr = (pctMatch ? pctMatch[1] : calcMatch![1]).trim();
    const evalResult = evaluateSafeArithmetic(expr);
    if (evalResult.ok) {
      return {
        intent: 'general',
        text: `**Result**: \`${expr} = ${evalResult.value}\`\n\nComputed deterministically by Offline Core (exact local arithmetic parser — not a language model).`,
      };
    }
    return {
      intent: 'general',
      text: `Could not evaluate \`${expr}\`: ${evalResult.error}`,
    };
  }

  // 1. Explicit question asking which AI model is currently being used — NEVER impersonate an LLM!
  if (
    /\b(which\s+(?:ai\s+)?model|what\s+(?:ai\s+)?model|model\s+am\s+i\s+using|model\s+are\s+you|active\s+model|current\s+model|which\s+model\s+is\s+this|running\s+on\s+right\s+now)\b/i.test(
      lower
    )
  ) {
    return {
      intent: 'general',
      text: `**Offline Core** — deterministic local rule engine (**not a language model**)${addrSuffix}. Selected profile is **${activeModelLabel}** (\`${activeModelId}\`), which is currently not running live neural weights on this response. For open-ended conversational AI, connect an API key, Local Ollama, or install ONNX weights in the **Models** tab.`,
    };
  }

  // 1B. General S.H.A.M.I.A. Identity / Name question
  if (/\b(your name|who are you|what is shamia|meaning of shamia)\b/i.test(lower)) {
    return {
      intent: 'general',
      text: `I am **S.H.A.M.I.A.**, a local-first personal agent built${ownerPhrase}${addrSuffix}. This response comes from **Offline Core** (deterministic local rules, not a language model), handling device controls, math, tasks, notes, memory, routine planning, and basic English tips locally.`,
    };
  }

  // 2. Processor / 4nm vs 6nm Smartphone Architecture Query
  if (/\b(4\s*nm|6\s*nm|3\s*nm|processor|chipset|snapdragon|dimensity)\b/i.test(lower)) {
    const extraSearch = cleanHtmlArtifacts(webSearchContext);
    const searchBlock = extraSearch ? `\n\n**Web Search Notes:**\n${extraSearch}` : '';
    return {
      intent: 'general',
      text: `Here is a reference comparison of 4nm and 6nm smartphone processors${addrSuffix} (Offline Core summary — not a language model):\n• **4nm Phones** (higher transistor density, stronger efficiency for 4B–8B quantized local models): Samsung Galaxy S24/S23 (Snapdragon 8 Gen 3 / Gen 2), Xiaomi 14, OnePlus 12, Google Pixel 8/9 (Tensor G3/G4), Poco X6 Pro (Dimensity 8300-Ultra).\n• **6nm Phones** (steady thermals for everyday tasks and 0.36B–2B quantized models): Samsung Galaxy A34 / Realme 11 Pro (Dimensity 1080/7050), Moto G84 / Poco X5 5G (Snapdragon 695), Redmi Note 13 5G (Dimensity 6080).${searchBlock}`,
    };
  }

  // 3. Mental Support / Emotional Check-in
  if (intent === 'mental-support') {
    const isPanicOrOverwhelmed =
      /\b(overwhelmed|panic|anxious|anxiety|breathe|stressed|burnt out|burnout)\b/.test(lower);
    if (isPanicOrOverwhelmed) {
      return {
        intent: 'mental-support',
        showBreathingTool: true,
        text: `Take a slow moment with me${addrSuffix}. You do not have to solve everything in the next five minutes — drop your shoulders, try one cycle of the 4-4-6 breathing timer below, and choose just one small next step afterward.`,
      };
    }
    return {
      intent: 'mental-support',
      showBreathingTool: true,
      text: `I hear you${addrSuffix}. If you want to break down what is weighing on you into one manageable list, tell me the top item or use the breathing reset below.`,
    };
  }

  // 4. English Speaking & Grammar Coach
  if (
    intent === 'english-tutor' ||
    /\b(grammar|idiom|interview|english\s+(?:practice|speaking|tutor|coach)|correct\s+my\s+(?:english|sentence|grammar)|fix\s+my\s+(?:english|sentence|grammar))\b/i.test(
      lower
    )
  ) {
    for (const rule of ENGLISH_CORRECTIONS) {
      if (rule.pattern.test(trimmed)) {
        return {
          intent: 'english-tutor',
          coachingTip: {
            naturalPhrase: rule.naturalPhrase,
            tip: rule.tip,
          },
          text: `Good effort${addrSuffix} — your meaning is clear. A smoother way to phrase that is "${rule.naturalPhrase}". (${rule.tip}) How did the rest of your conversation go?`,
        };
      }
    }

    if (/\bidiom\b/i.test(lower)) {
      return {
        intent: 'english-tutor',
        coachingTip: {
          naturalPhrase: 'Hit the ground running',
          tip: 'Means starting a new project or day with immediate energy and readiness.',
        },
        text: `Here is a practical everyday phrase${addrSuffix}: "hit the ground running." Example: "After reviewing our project notes, we hit the ground running this morning." Try using it in a sentence of your own.`,
      };
    }

    if (/\binterview\b/i.test(lower)) {
      return {
        intent: 'english-tutor',
        coachingTip: {
          naturalPhrase: 'Structure answers with Context -> Action -> Result',
          tip: 'Keep sentences under 20 words and pause briefly between ideas for steady pacing.',
        },
        text: `Practice prompt${addrSuffix}: "Tell me about a challenging technical problem you solved recently, and how you approached it." Answer in 3-4 sentences.`,
      };
    }

    const prompt = ENGLISH_DRILL_PROMPTS[drillCursor % ENGLISH_DRILL_PROMPTS.length];
    drillCursor += 1;
    return {
      intent: 'english-tutor',
      coachingTip: {
        tip: 'Tip: Connect ideas with "firstly", "in addition", or "as a result" for clearer flow.',
      },
      text: `Ready to practice spoken English${addrSuffix}. ${prompt}`,
    };
  }

  // 5. Offline Academic & Planning Templates (no raw LaTeX dollar signs!)
  if (/\bbinary\s+search\b/i.test(lower)) {
    return {
      intent: 'general',
      text: `Binary search is a divide-and-conquer algorithm that locates a target in a **sorted array** by comparing with the midpoint and discarding half the remaining range each step.\n• **Time & Space Complexity**: \`O(log n)\` time and \`O(1)\` iterative space (\`O(log n)\` stack space if recursive).\n• **Precondition**: The input must already be sorted so midpoint comparisons reliably eliminate one half.\n\n*(Offline Core reference — not a language model.)*`,
    };
  }

  if (/\b(study\s+plan|study\s+schedule|routine|syllabus)\b/i.test(lower)) {
    return {
      intent: 'general',
      text: `Suggested study block structure${addrSuffix}:\n1. **Deep-Work Sprint (45 mins)**: Work through your highest-priority syllabus topic with Do Not Disturb enabled.\n2. **Active Recall (10 mins)**: Close your notes and list the 3 key definitions or formulas from memory.\n3. **Spoken Review (5 mins)**: Explain the topic aloud to verify understanding and practice fluency.\n\n*(Offline Core planner — not a language model.)*`,
    };
  }

  // 6. Cited Web Search Synthesis (keeps [1], [2] markers intact)
  const cleanedSearch = cleanHtmlArtifacts(webSearchContext, true);
  if (cleanedSearch && cleanedSearch.length > 25) {
    return {
      intent: 'general',
      text: `Here are deduplicated web results for your query${addrSuffix} (Offline Core summary — not a language model):\n\n${cleanedSearch}`,
    };
  }

  // 7. Everyday Greetings & Capabilities
  if (/^(hi|hello|hey|good morning|good afternoon|good evening|how are you|how's it going|what's up)\b/i.test(lower)) {
    return {
      intent: 'general',
      text: /how are you|how's it going|what's up/i.test(lower)
        ? `Offline Core is ready${addrSuffix}. Ask me to calculate math, manage tasks/notes/memory, control device settings, or switch to a live LLM in the Models tab.`
        : `Ready to help${addrSuffix}. What would you like to calculate, schedule, save to memory, or look up today?`,
    };
  }

  if (/\b(thank you|thanks|appreciate it|good job|well done)\b/i.test(lower)) {
    return {
      intent: 'general',
      text: `You are welcome${addrSuffix}. Let me know what you need next.`,
    };
  }

  if (/\b(what can you do|help me|capabilities|features)\b/i.test(lower)) {
    return {
      intent: 'general',
      text: `Here is what **Offline Core** (deterministic local rules, not a language model) can run immediately${addrSuffix}:\n• **Math**: Type any expression like \`calculate (24 * 15) / 3\`\n• **Device Controls**: Wi-Fi, Bluetooth, DND, flashlight, brightness, alarms, dialer, allowlisted apps (enforced by Permission Vault)\n• **Memory**: Save and recall tasks, notes, routine blocks, syllabus items, and long-term facts\n• **Web Search**: Optional cited search when network toggle is ON\n\nFor open-ended conversational AI, connect an API key, Local Ollama, or install ONNX weights in **Models**.`,
    };
  }

  if (/\b(good night|bye|see you|take care|going to sleep)\b/i.test(lower)) {
    return {
      intent: 'general',
      text: `Have a restful evening${addrSuffix}. Local state is saved and ready when you return.`,
    };
  }

  for (const rule of ENGLISH_CORRECTIONS) {
    if (rule.pattern.test(trimmed)) {
      return {
        intent: 'english-tutor',
        coachingTip: {
          naturalPhrase: rule.naturalPhrase,
          tip: rule.tip,
        },
        text: `Got it${addrSuffix}. Quick fluency polish: try saying "${rule.naturalPhrase}" (${rule.tip}).`,
      };
    }
  }

  // 8. Honest unrecognized prompt fallback
  const looksUnclearOrGibberish =
    trimmed.length <= 2 ||
    /(.)\1{2,}/.test(lower) ||
    (!/\s/.test(trimmed) && !/[aeiouy]/i.test(trimmed));

  if (looksUnclearOrGibberish) {
    return {
      intent: 'general',
      text: `I did not understand "${trimmed}"${addrSuffix}. Could you rephrase your request or specify a command (for example: "calculate 12 * 8", "add task ...", or "remember ...")?`,
    };
  }

  return {
    intent: 'general',
    text: `**Offline Core — not a language model.** I do not have a live neural model connected for "${trimmed}"${addrSuffix}. For conversational AI, connect an API key, Local Ollama, or install ONNX weights in the **Models** tab. Deterministic tools (math, tasks, notes, memory, alarms, device controls) work immediately offline.`,
  };
}
