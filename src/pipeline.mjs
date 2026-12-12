/**
 * End-to-End Two-Pass Retrieval Pipeline:
 * Pass 1: Present lightweight directory catalog -> Selector picks relevant group IDs
 * Pass 2: Deterministic fetcher injects resident layers + selected groups within hard token budget
 */

import { performance } from 'node:perf_hooks';
import { buildCatalog, estimateTokens } from './catalog.mjs';
import { createKeywordSelector, normalizeSelection } from './select.mjs';
import { fetchBudgetedGroups } from './fetch.mjs';

/**
 * Run Directory-First Two-Pass Retrieval for a query against a knowledge base.
 *
 * @param {{
 *   query: string,
 *   groups?: Array<object>,
 *   catalog?: ReturnType<typeof buildCatalog>,
 *   selector?: (ctx: { query: string, catalog: ReturnType<typeof buildCatalog>, maxGroups: number }) => Promise<object> | object,
 *   contextWindowTokens?: number,
 *   budgetRatio?: number,
 *   maxBudgetTokens?: number,
 *   reservedTokens?: number,
 *   maxSelectedGroups?: number,
 *   allowPartial?: boolean,
 *   minPartialTokens?: number,
 *   tokenEstimator?: (text: string) => number
 * }} options
 */
export async function runRetrievalPipeline(options) {
  if (!options || typeof options.query !== 'string') {
    throw new TypeError('runRetrievalPipeline requires a string "query".');
  }

  const {
    query,
    groups,
    catalog: providedCatalog,
    selector = createKeywordSelector(),
    contextWindowTokens = 8192,
    budgetRatio = 0.7,
    maxBudgetTokens,
    reservedTokens = 0,
    maxSelectedGroups = Infinity,
    allowPartial = true,
    minPartialTokens = 28,
    tokenEstimator = estimateTokens
  } = options;

  if (!providedCatalog && !Array.isArray(groups)) {
    throw new TypeError('runRetrievalPipeline requires either "catalog" or "groups".');
  }
  if (typeof selector !== 'function') {
    throw new TypeError('"selector" must be a function.');
  }

  const catalog = providedCatalog ?? buildCatalog(groups, { tokenEstimator });

  // Pass 1: Route using ONLY the lightweight catalog (zero full-text exposure).
  const pass1Start = performance.now();
  const rawSelection = await selector({
    query,
    catalog,
    maxGroups: maxSelectedGroups
  });
  const selection = normalizeSelection(rawSelection, catalog, { maxGroups: maxSelectedGroups });
  const pass1DurationMs = Number((performance.now() - pass1Start).toFixed(3));

  // Pass 2: Deterministic budget-enforced fetch (resident layers + selected groups).
  const pass2Start = performance.now();
  const fetchResult = fetchBudgetedGroups({
    catalog,
    selectedIds: selection.selectedIds,
    contextWindowTokens,
    budgetRatio,
    maxBudgetTokens,
    reservedTokens,
    allowPartial,
    minPartialTokens,
    tokenEstimator
  });
  const pass2DurationMs = Number((performance.now() - pass2Start).toFixed(3));

  const fullCorpusTokens = catalog.stats.totalJoinedTokens;
  const pass1CatalogTokens = catalog.stats.catalogTokens;
  const pass2ContextTokens = fetchResult.budget.usedTokens;
  const combinedTwoPassTokens = pass1CatalogTokens + pass2ContextTokens;

  const contextTokensSaved = Math.max(0, fullCorpusTokens - pass2ContextTokens);
  const contextSavingsRatio =
    fullCorpusTokens > 0 ? Number((contextTokensSaved / fullCorpusTokens).toFixed(4)) : 0;

  const endToEndTokensSaved = Math.max(0, fullCorpusTokens - combinedTwoPassTokens);
  const endToEndSavingsRatio =
    fullCorpusTokens > 0 ? Number((endToEndTokensSaved / fullCorpusTokens).toFixed(4)) : 0;

  const ready = fetchResult.status === 'ready';
  const metrics = {
    fullCorpusTokens,
    pass1CatalogTokens,
    pass2ContextTokens,
    combinedTwoPassTokens,
    // An empty, blocked context is not a successful token saving.
    contextTokensSaved: ready ? contextTokensSaved : null,
    contextSavingsRatio: ready ? contextSavingsRatio : null,
    endToEndTokensSaved: ready ? endToEndTokensSaved : null,
    endToEndSavingsRatio: ready ? endToEndSavingsRatio : null
  };

  const trace = {
    query,
    timestamp: new Date().toISOString(),
    pass1: {
      selectorName: selector.selectorName || selector.name || 'custom-selector',
      catalogGroupCount: catalog.stats.groupCount,
      residentGroupCount: catalog.stats.residentCount,
      catalogTokens: pass1CatalogTokens,
      selectedIds: selection.selectedIds,
      unknownIds: selection.unknownIds,
      reasoning: selection.reasoning,
      durationMs: pass1DurationMs
    },
    pass2: {
      status: fetchResult.status,
      requiredResidentTokens: fetchResult.budget.requiredResidentTokens,
      residentShortfallTokens: fetchResult.budget.residentShortfallTokens,
      effectiveBudgetTokens: fetchResult.budget.effectiveBudgetTokens,
      usedTokens: fetchResult.budget.usedTokens,
      remainingTokens: fetchResult.budget.remainingTokens,
      overflowed: fetchResult.budget.overflowed,
      loadedGroups: fetchResult.loadedGroups.map((g) => ({
        id: g.id,
        resident: g.resident,
        priority: g.priority,
        status: g.status,
        loadedTokens: g.loadedTokens,
        originalTokens: g.originalTokens
      })),
      droppedGroups: fetchResult.droppedGroups.map((g) => ({
        id: g.id,
        resident: g.resident,
        priority: g.priority,
        reason: g.reason,
        originalTokens: g.originalTokens
      })),
      durationMs: pass2DurationMs
    },
    metrics
  };

  return {
    status: fetchResult.status,
    query,
    contextText: fetchResult.contextText,
    catalog,
    selection,
    fetch: fetchResult,
    metrics,
    trace
  };
}

/**
 * Format a compact human-readable trace summary of a pipeline execution.
 *
 * @param {Awaited<ReturnType<typeof runRetrievalPipeline>>} result
 * @returns {string}
 */
export function formatTraceSummary(result) {
  const { trace, metrics } = result;
  const loadedLabel = trace.pass2.loadedGroups
    .map((g) => `${g.id}[${g.resident ? 'resident,' : ''}${g.status}:${g.loadedTokens}t]`)
    .join(', ');
  const droppedLabel =
    trace.pass2.droppedGroups.length > 0
      ? trace.pass2.droppedGroups.map((g) => `${g.id}(P${g.priority},${g.originalTokens}t)`).join(', ')
      : 'none';

  return [
    `Query: "${trace.query}"`,
    `Pass 1 (${trace.pass1.selectorName}): catalog=${trace.pass1.catalogTokens}t across ${trace.pass1.catalogGroupCount} groups -> selected=[${trace.pass1.selectedIds.join(', ')}]`,
    `Pass 1 Reason: ${trace.pass1.reasoning}`,
    `Pass 2 Budget: ${trace.pass2.usedTokens}/${trace.pass2.effectiveBudgetTokens}t used (${trace.pass2.overflowed ? 'BUDGET CAPPED' : 'within budget'})`,
    `Pass 2 Loaded: ${loadedLabel || 'none'}`,
    `Pass 2 Dropped: ${droppedLabel}`,
    trace.pass2.status !== 'ready'
      ? `Pass 2 blocked: resident groups require ${trace.pass2.requiredResidentTokens}t (short by ${trace.pass2.residentShortfallTokens}t). Do not send this context.`
      : `Token Comparison: Naive Stuffing=${metrics.fullCorpusTokens}t vs Pass2 Context=${metrics.pass2ContextTokens}t (saved ${(metrics.contextSavingsRatio * 100).toFixed(1)}%) | End-to-End w/ Catalog=${metrics.combinedTwoPassTokens}t (net saved ${(metrics.endToEndSavingsRatio * 100).toFixed(1)}%)`
  ].join('\n');
}
