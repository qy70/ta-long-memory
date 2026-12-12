/**
 * Pass 2 Deterministic Budgeted Fetcher:
 * - Requires all resident groups to fit before including optional context
 * - Loads selected groups strictly in descending priority order
 * - Enforces hard token budget (default: 70% of context window)
 * - Truncates or drops overflowing groups with transparent reporting
 */

import { estimateTokens, formatGroupSection } from './catalog.mjs';

const TRUNCATION_NOTICE = '\n[...truncated due to context budget]';

/**
 * Binary-search the longest clean prefix of `content` whose formatted section
 * (with truncation notice) fits inside `maxBudgetTokens`.
 *
 * @param {object} group
 * @param {string} currentContext
 * @param {number} effectiveBudgetTokens
 * @param {(text: string) => number} tokenEstimator
 * @returns {{ candidateText: string, truncatedContent: string, totalTokens: number } | null}
 */
function buildTruncatedSection(group, currentContext, effectiveBudgetTokens, tokenEstimator) {
  const rawContent = group.content.trim();
  if (!rawContent) return null;

  const separator = currentContext.length > 0 ? '\n\n' : '';
  const makeJoined = (contentSlice) => {
    const section = formatGroupSection({
      id: group.id,
      title: group.title,
      resident: group.resident,
      content: `${contentSlice}${TRUNCATION_NOTICE}`
    });
    return {
      candidateText: `${currentContext}${separator}${section}`,
      truncatedContent: `${contentSlice}${TRUNCATION_NOTICE}`
    };
  };

  // Verify at least 1 character + truncation banner fits inside remaining budget.
  const minProbe = makeJoined(rawContent.slice(0, 1));
  if (tokenEstimator(minProbe.candidateText) > effectiveBudgetTokens) {
    return null;
  }

  let lo = 1;
  let hi = rawContent.length;
  let bestLen = 1;

  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const probe = makeJoined(rawContent.slice(0, mid));
    if (tokenEstimator(probe.candidateText) <= effectiveBudgetTokens) {
      bestLen = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  // Snap back to a newline or space boundary if doing so loses <= 25% of kept text.
  let snappedLen = bestLen;
  if (bestLen < rawContent.length) {
    const slice = rawContent.slice(0, bestLen);
    const minAcceptable = Math.floor(bestLen * 0.75);
    const lastNewline = slice.lastIndexOf('\n');
    const lastSpace = slice.lastIndexOf(' ');
    const boundary = Math.max(lastNewline, lastSpace);
    if (boundary >= minAcceptable) {
      snappedLen = boundary;
    }
  }

  const finalSlice = rawContent.slice(0, snappedLen).trimEnd();
  if (!finalSlice) return null;

  const finalJoined = makeJoined(finalSlice);
  const totalTokens = tokenEstimator(finalJoined.candidateText);
  if (totalTokens > effectiveBudgetTokens) {
    return null;
  }

  return {
    candidateText: finalJoined.candidateText,
    truncatedContent: finalJoined.truncatedContent,
    totalTokens
  };
}

/**
 * Deterministically assemble Pass 2 context within strict token limits.
 *
 * @param {{
 *   catalog: ReturnType<import('./catalog.mjs').buildCatalog>,
 *   selectedIds?: string[],
 *   contextWindowTokens?: number,
 *   budgetRatio?: number,
 *   maxBudgetTokens?: number,
 *   reservedTokens?: number,
 *   allowPartial?: boolean,
 *   minPartialTokens?: number,
 *   tokenEstimator?: (text: string) => number
 * }} options
 */
export function fetchBudgetedGroups(options) {
  if (!options || !options.catalog) {
    throw new TypeError('fetchBudgetedGroups requires a "catalog" instance.');
  }

  const {
    catalog,
    selectedIds = [],
    contextWindowTokens = 8192,
    budgetRatio = 0.7,
    maxBudgetTokens,
    reservedTokens = 0,
    allowPartial = true,
    minPartialTokens = 28,
    tokenEstimator = estimateTokens
  } = options;

  if (typeof budgetRatio !== 'number' || !Number.isFinite(budgetRatio) || budgetRatio <= 0 || budgetRatio > 1) {
    throw new RangeError('budgetRatio must be a finite number in (0, 1].');
  }
  if (typeof contextWindowTokens !== 'number' || !Number.isFinite(contextWindowTokens) || contextWindowTokens < 0) {
    throw new RangeError('contextWindowTokens must be a non-negative finite number.');
  }
  if (typeof reservedTokens !== 'number' || !Number.isFinite(reservedTokens) || reservedTokens < 0) {
    throw new RangeError('reservedTokens must be a non-negative finite number.');
  }

  if (maxBudgetTokens !== undefined && (!Number.isFinite(maxBudgetTokens) || maxBudgetTokens < 0)) {
    throw new RangeError('maxBudgetTokens must be a non-negative finite number.');
  }
  if (typeof tokenEstimator !== 'function') throw new TypeError('tokenEstimator must be a function.');

  const grossBudgetTokens =
    maxBudgetTokens !== undefined
      ? Math.max(0, Math.floor(maxBudgetTokens))
      : Math.floor(Number((contextWindowTokens * budgetRatio).toFixed(6)));
  const effectiveBudgetTokens = Math.max(0, grossBudgetTokens - Math.floor(reservedTokens));

  // 1. Resident layer always enters the queue first, sorted by priority descending.
  const residentQueue = catalog.entries
    .map((entry, idx) => ({ entry, idx }))
    .filter(({ entry }) => entry.resident)
    .sort((a, b) => {
      if (b.entry.priority !== a.entry.priority) return b.entry.priority - a.entry.priority;
      return a.idx - b.idx;
    })
    .map(({ entry }) => entry.id);

  // 2. Selected on-demand groups follow, ordered by priority descending (preserving selector order on ties).
  const seenOnDemand = new Set();
  const unknownIds = [];
  const onDemandCandidates = [];

  selectedIds.forEach((rawId, orderIndex) => {
    if (typeof rawId !== 'string') return;
    const id = rawId.trim();
    if (!id) return;

    const group = catalog.getGroup(id);
    if (!group) {
      if (!unknownIds.includes(id)) unknownIds.push(id);
      return;
    }
    if (group.resident || seenOnDemand.has(id)) return;
    seenOnDemand.add(id);
    onDemandCandidates.push({ group, orderIndex });
  });

  onDemandCandidates.sort((a, b) => {
    if (b.group.priority !== a.group.priority) return b.group.priority - a.group.priority;
    return a.orderIndex - b.orderIndex;
  });

  const orderedQueue = [...residentQueue, ...onDemandCandidates.map((c) => c.group.id)];

  // Preflight the complete resident prefix, including separators. A short
  // optional note must never replace a required rule that failed to fit.
  const residentText = residentQueue.map((id) => formatGroupSection(catalog.getGroup(id))).join('\n\n');
  const requiredResidentTokens = residentText ? tokenEstimator(residentText) : 0;
  if (!Number.isFinite(requiredResidentTokens) || requiredResidentTokens < 0) {
    throw new RangeError('Invalid resident token estimate.');
  }
  const residentShortfallTokens = Math.max(0, requiredResidentTokens - effectiveBudgetTokens);
  const blocked = residentShortfallTokens > 0;
  const status = blocked ? 'insufficient_resident_budget' : 'ready';
  let contextText = '';
  let usedTokens = 0;
  let truncatedCount = 0;
  let overflowed = blocked;

  const loadedGroups = [];
  const droppedGroups = [];

  for (const id of orderedQueue) {
    const group = catalog.getGroup(id);
    if (blocked) {
      droppedGroups.push({
        id, title: group.title, resident: group.resident, priority: group.priority,
        reason: group.resident ? status : 'blocked_by_resident_budget',
        originalTokens: group.sectionTokens
      });
      continue;
    }
    const section = formatGroupSection(group);
    const separator = contextText.length > 0 ? '\n\n' : '';
    const candidateText = `${contextText}${separator}${section}`;
    const candidateTotalTokens = tokenEstimator(candidateText);

    // A tokenizer can assign more tokens to a prefix than to the full text.
    // The combined resident cost was checked above, so never trim its members.
    if (group.resident || candidateTotalTokens <= effectiveBudgetTokens) {
      const deltaTokens = candidateTotalTokens - usedTokens;
      contextText = candidateText;
      usedTokens = candidateTotalTokens;
      loadedGroups.push({
        id: group.id,
        title: group.title,
        resident: group.resident,
        priority: group.priority,
        status: 'loaded',
        originalTokens: group.sectionTokens,
        loadedTokens: deltaTokens,
        content: group.content
      });
      continue;
    }

    overflowed = true;
    const remaining = effectiveBudgetTokens - usedTokens;

    if (allowPartial && remaining >= minPartialTokens) {
      const partial = buildTruncatedSection(group, contextText, effectiveBudgetTokens, tokenEstimator);
      if (partial) {
        const deltaTokens = partial.totalTokens - usedTokens;
        contextText = partial.candidateText;
        usedTokens = partial.totalTokens;
        truncatedCount += 1;
        loadedGroups.push({
          id: group.id,
          title: group.title,
          resident: group.resident,
          priority: group.priority,
          status: 'truncated',
          originalTokens: group.sectionTokens,
          loadedTokens: deltaTokens,
          content: partial.truncatedContent
        });
        continue;
      }
    }

    droppedGroups.push({
      id: group.id,
      title: group.title,
      resident: group.resident,
      priority: group.priority,
      reason: 'budget_exceeded',
      originalTokens: group.sectionTokens
    });
  }

  const remainingTokens = Math.max(0, effectiveBudgetTokens - usedTokens);
  const utilizationRatio =
    effectiveBudgetTokens > 0 ? Number((usedTokens / effectiveBudgetTokens).toFixed(4)) : 0;

  return {
    status,
    contextText,
    loadedGroups,
    droppedGroups,
    unknownIds,
    budget: {
      contextWindowTokens,
      budgetRatio,
      grossBudgetTokens,
      reservedTokens: Math.floor(reservedTokens),
      effectiveBudgetTokens,
      requiredResidentTokens,
      residentShortfallTokens,
      usedTokens,
      remainingTokens,
      utilizationRatio,
      overflowed,
      truncatedCount,
      droppedCount: droppedGroups.length
    }
  };
}
