/**
 * Worldview Era Guard — Zero-Dependency Reference Module
 *
 * Enforces temporal consistency and tool permissions per character worldview:
 * 1. Prunes `web_search` from exposed OpenAI function-calling tools in historical/fantasy eras.
 * 2. Generates 8-phase sky time cues (instead of modern calendar/clock strings) for non-modern worlds.
 * 3. Appends dynamic time cues strictly to the per-turn user message, keeping system prompt prefixes static.
 */

const MODERN_CONCEPTS = Object.freeze([
  'smartphone',
  'laptop',
  'internet',
  'Wi-Fi',
  'AI',
  'QR code',
  '手机',
  '电脑',
  '互联网',
  '人工智能',
]);

const VALID_DOC_KINDS = Object.freeze(['note', 'article', 'plan', 'story', 'letter', 'outline']);

export function defaultWorldviewFor(era = 'modern', overrides = {}) {
  const presets = {
    modern: {
      era: 'modern',
      label: 'Modern Urban',
      worldName: 'Contemporary Reality',
      rules: 'You live in a modern city and understand contemporary devices, news, and workflows.',
      allowRealWorldTime: true,
      allowWebSearch: true,
      unknownModernConcepts: [],
    },
    fantasy: {
      era: 'fantasy',
      label: 'Fantasy Realm',
      worldName: 'Mythic Continent',
      rules: 'You inhabit a realm of magic and ancient pacts with no electronics or modern internet.',
      allowRealWorldTime: false,
      allowWebSearch: false,
      unknownModernConcepts: [...MODERN_CONCEPTS],
    },
    historical: {
      era: 'historical',
      label: 'Historical Era',
      worldName: 'Pre-Industrial Town',
      rules: 'You live before electricity and digital networks; time is marked by sun, bells, and seasons.',
      allowRealWorldTime: false,
      allowWebSearch: false,
      unknownModernConcepts: [...MODERN_CONCEPTS],
    },
    scifi: {
      era: 'scifi',
      label: 'Near-Future Sci-Fi',
      worldName: 'Orbital & Cyber Frontier',
      rules: 'You inhabit an orbital/cyber era; respect local comms rules and stay strictly in character.',
      allowRealWorldTime: true,
      allowWebSearch: true,
      unknownModernConcepts: [],
    },
  };
  const base = presets[era] ?? presets.modern;
  return {
    ...base,
    ...overrides,
    unknownModernConcepts: Array.isArray(overrides.unknownModernConcepts)
      ? [...overrides.unknownModernConcepts]
      : [...base.unknownModernConcepts],
  };
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function skyPhaseForHour(hour) {
  if (hour < 5) return 'Before Dawn (深夜未明)';
  if (hour < 8) return 'Early Dawn (清晨初晓)';
  if (hour < 12) return 'Morning Sun (上午日高)';
  if (hour < 14) return 'Noon (午间)';
  if (hour < 17) return 'Afternoon (午后)';
  if (hour < 19) return 'Dusk / Sunset (黄昏日暮)';
  if (hour < 22) return 'Lantern Night (入夜掌灯)';
  return 'Late Night (夜深)';
}

/**
 * Builds the turn-local time context string.
 * Designed to be appended ONLY to the user turn suffix so static system prompt prefixes remain cacheable.
 */
export function buildTimeContext(worldview, nowDate = new Date()) {
  const safe = worldview ?? defaultWorldviewFor('modern');
  if (!safe.allowRealWorldTime) {
    const phase = skyPhaseForHour(nowDate.getHours());
    return `[Sky Phase] ${phase} — Do not reference modern Gregorian dates or digital clocks.`;
  }
  const y = nowDate.getFullYear();
  const m = pad2(nowDate.getMonth() + 1);
  const d = pad2(nowDate.getDate());
  const hh = pad2(nowDate.getHours());
  const mm = pad2(nowDate.getMinutes());
  return `[Current Time] ${y}-${m}-${d} ${hh}:${mm}`;
}

/**
 * Renders deterministic worldview rules suitable for the static system prompt prefix.
 */
export function buildWorldviewRules(worldview, searchEnabled = true) {
  const safe = worldview ?? defaultWorldviewFor('modern');
  const lines = [
    `[World] ${safe.label} | ${safe.worldName}`,
    `World Rules: ${safe.rules}`,
  ];
  if (Array.isArray(safe.unknownModernConcepts) && safe.unknownModernConcepts.length > 0) {
    lines.push(
      `Anachronism Guard: These concepts do not exist in your world: ${safe.unknownModernConcepts.join(', ')}. Respond with genuine confusion in-era without breaking character.`
    );
  }
  if (safe.allowWebSearch && searchEnabled) {
    lines.push(
      'Tool Scope: web_search (only for objective real-world facts when asked) and write_document (for long-form artifacts).'
    );
  } else {
    lines.push(
      'Tool Scope: No internet search exists in this worldview; write_document is available for long-form letters, scrolls, or notes.'
    );
  }
  return lines.join('\n');
}

export function normalizeDocKind(raw) {
  if (typeof raw === 'string' && VALID_DOC_KINDS.includes(raw)) {
    return raw;
  }
  return 'note';
}

/**
 * Prunes the exposed function-calling tool schemas according to worldview & toggle state.
 */
export function allowedToolsFor(worldview, searchEnabled = true) {
  const safe = worldview ?? defaultWorldviewFor('modern');
  const tools = [];
  if (safe.allowWebSearch && searchEnabled) {
    tools.push({
      type: 'function',
      function: {
        name: 'web_search',
        description: 'Search real-world objective facts when explicitly requested; never invoke for casual chat.',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Concise factual search query.' },
          },
          required: ['query'],
        },
      },
    });
  }
  tools.push({
    type: 'function',
    function: {
      name: 'write_document',
      description: 'Persist a standalone long-form document requested by the user.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Document title.' },
          kind: { type: 'string', enum: [...VALID_DOC_KINDS], description: 'Document category.' },
          content: { type: 'string', description: 'Complete standalone text.' },
        },
        required: ['title', 'kind', 'content'],
      },
    },
  });
  return tools;
}
