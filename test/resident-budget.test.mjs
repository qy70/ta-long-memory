import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCatalog, fetchBudgetedGroups, formatGroupSection, formatTraceSummary, runRetrievalPipeline
} from '../src/index.mjs';

const groups = [
  { id: 'rules', title: 'Rules', summary: 'rules', resident: true, content: 'x'.repeat(240) },
  { id: 'note', title: 'Note', summary: 'note', content: 'hi' }
];
const catalog = buildCatalog(groups);
const selectedIds = ['note'];

describe('resident prefix budget', () => {
  for (const maxBudgetTokens of [0, 25, 30, 67]) {
    it(`blocks the complete result at ${maxBudgetTokens} tokens`, () => {
      const result = fetchBudgetedGroups({ catalog, selectedIds, maxBudgetTokens });
      assert.equal(result.status, 'insufficient_resident_budget');
      assert.equal(result.contextText, '');
      assert.deepEqual(result.loadedGroups, []);
      assert.equal(result.budget.requiredResidentTokens, 68);
      assert.equal(result.budget.residentShortfallTokens, 68 - maxBudgetTokens);
      assert.equal(result.budget.usedTokens, 0);
      assert.equal(result.budget.truncatedCount, 0);
      assert.deepEqual(result.droppedGroups.map(g => g.reason),
        ['insufficient_resident_budget', 'blocked_by_resident_budget']);
    });
  }

  it('allows exactly the resident prefix, then optional context only with sufficient space', () => {
    const exact = fetchBudgetedGroups({ catalog, selectedIds, maxBudgetTokens: 70, reservedTokens: 2 });
    assert.equal(exact.status, 'ready');
    assert.equal(exact.budget.residentShortfallTokens, 0);
    assert.equal(exact.contextText, formatGroupSection(groups[0]));
    assert.deepEqual(exact.loadedGroups.map(g => g.id), ['rules']);
    const plenty = fetchBudgetedGroups({ catalog, selectedIds, maxBudgetTokens: 100 });
    assert.deepEqual(plenty.loadedGroups.map(g => g.id), ['rules', 'note']);
  });

  it('counts separators with a supplied estimator and never returns partial resident sets', () => {
    const tokenEstimator = text => text.length;
    const both = groups.map(g => ({ ...g, resident: true }));
    const required = both.map(formatGroupSection).join('\n\n').length;
    const options = { catalog: buildCatalog(both, { tokenEstimator }), tokenEstimator };
    const blocked = fetchBudgetedGroups({ ...options, maxBudgetTokens: required - 1 });
    assert.equal(blocked.budget.residentShortfallTokens, 1);
    assert.deepEqual(blocked.loadedGroups, []);
    const exact = fetchBudgetedGroups({ ...options, maxBudgetTokens: required });
    assert.equal(exact.budget.usedTokens, required);
    assert.equal(exact.loadedGroups.length, 2);
  });

  it('distinguishes a zero budget with no resident requirement from a blocked request', () => {
    const result = fetchBudgetedGroups({ catalog: buildCatalog([groups[1]]), selectedIds, maxBudgetTokens: 0 });
    assert.equal(result.status, 'ready');
    assert.equal(result.budget.requiredResidentTokens, 0);
    assert.equal(result.droppedGroups[0].reason, 'budget_exceeded');
  });

  it('surfaces blocking at the pipeline boundary without claiming token savings', async () => {
    const result = await runRetrievalPipeline({ query: 'note', catalog, maxBudgetTokens: 25 });
    assert.equal(result.status, 'insufficient_resident_budget');
    assert.equal(result.trace.pass2.status, result.status);
    assert.equal(result.trace.pass2.residentShortfallTokens, 43);
    assert.equal(result.metrics.endToEndSavingsRatio, null);
    assert.match(formatTraceSummary(result), /blocked.*short by 43t/);
    assert.doesNotMatch(formatTraceSummary(result), /saved/);
  });

  it('rejects invalid explicit budgets', () => {
    for (const maxBudgetTokens of [NaN, Infinity, -1]) {
      assert.throws(() => fetchBudgetedGroups({ catalog, maxBudgetTokens }), /maxBudgetTokens/);
    }
  });
});
