import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultWorldviewFor,
  buildTimeContext,
  buildWorldviewRules,
  normalizeDocKind,
  allowedToolsFor,
} from '../src/worldview-guard.mjs';

describe('worldview-guard.mjs', () => {
  it('prunes web_search for historical and fantasy eras while preserving write_document', () => {
    const historical = defaultWorldviewFor('historical');
    const histTools = allowedToolsFor(historical, true).map((t) => t.function.name);
    assert.deepEqual(histTools, ['write_document']);

    const fantasy = defaultWorldviewFor('fantasy');
    const fanTools = allowedToolsFor(fantasy, true).map((t) => t.function.name);
    assert.deepEqual(fanTools, ['write_document']);

    const modern = defaultWorldviewFor('modern');
    const modEnabled = allowedToolsFor(modern, true).map((t) => t.function.name);
    assert.deepEqual(modEnabled, ['web_search', 'write_document']);

    const modDisabled = allowedToolsFor(modern, false).map((t) => t.function.name);
    assert.deepEqual(modDisabled, ['write_document']);
  });

  it('emits 8-phase sky time instead of Gregorian clocks when allowRealWorldTime is false', () => {
    const historical = defaultWorldviewFor('historical');
    const dusk = new Date(2026, 11, 7, 18, 15, 0);
    const timeCue = buildTimeContext(historical, dusk);
    assert.ok(timeCue.includes('[Sky Phase]'));
    assert.ok(timeCue.includes('Dusk / Sunset'));
    assert.equal(timeCue.includes('2026-12-07'), false);

    const modernCue = buildTimeContext(defaultWorldviewFor('modern'), dusk);
    assert.equal(modernCue, '[Current Time] 2026-12-07 18:15');
  });

  it('includes anachronism concepts and keeps rules deterministic for static system prefixes', () => {
    const rules = buildWorldviewRules(defaultWorldviewFor('historical'), true);
    assert.ok(rules.includes('Anachronism Guard:'));
    assert.ok(rules.includes('smartphone'));
    assert.ok(rules.includes('No internet search exists'));
  });

  it('normalizes doc kinds safely back to note for unknown inputs', () => {
    assert.equal(normalizeDocKind('letter'), 'letter');
    assert.equal(normalizeDocKind('invalid-kind'), 'note');
    assert.equal(normalizeDocKind(42), 'note');
  });
});
