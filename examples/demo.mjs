import {
  buildCatalog,
  createKeywordSelector,
  createLlmSelector,
  formatTraceSummary,
  runRetrievalPipeline
} from '../src/index.mjs';
import { COFFEE_SHOP_KB } from './coffee-shop-kb.mjs';

function printDivider(title) {
  console.log(`\n${'='.repeat(72)}`);
  console.log(title);
  console.log('='.repeat(72));
}

async function main() {
  const catalog = buildCatalog(COFFEE_SHOP_KB);

  printDivider('0. Knowledge Base vs. Lightweight Pass-1 Catalog');
  console.log(`Total groups: ${catalog.stats.groupCount} (${catalog.stats.residentCount} resident, ${catalog.stats.onDemandCount} on-demand)`);
  console.log(`Full Corpus (Naive Prompt Stuffing): ~${catalog.stats.totalJoinedTokens} tokens`);
  console.log(`Lightweight Catalog (Pass 1 Input):  ~${catalog.stats.catalogTokens} tokens (${((catalog.stats.catalogTokens / catalog.stats.totalJoinedTokens) * 100).toFixed(1)}% of full corpus)\n`);
  console.log(catalog.promptText);

  // Scenario 1: Standard two-pass retrieval with deterministic keyword-rule selector
  printDivider('1. Standard Query — Keyword Rule Selector (70% of 4,096 ctx = 2,867t budget)');
  const result1 = await runRetrievalPipeline({
    query: 'Espresso shot is pulling sour in 19 seconds and the POS card reader disconnected during a refund.',
    catalog,
    selector: createKeywordSelector({ maxGroups: 4 }),
    contextWindowTokens: 4096,
    budgetRatio: 0.7
  });
  console.log(formatTraceSummary(result1));
  console.log('\nInjected Context Preview (first 360 chars):');
  console.log(`${result1.contextText.slice(0, 360)}...\n`);

  // Scenario 2: Tight context budget triggering priority-ordered truncation & drop reporting
  printDivider('2. Tight Budget Demo — Priority Ordering, Resident Pinning & Truncation');
  const result2 = await runRetrievalPipeline({
    query: 'Customer has severe oat and nut allergy for a latte, needs gluten-free pastry, and loyalty QR coupon failed on POS refund.',
    catalog,
    selector: createKeywordSelector({ maxGroups: 5 }),
    contextWindowTokens: 1000,
    budgetRatio: 0.7 // 700 token hard ceiling -> cannot fit resident + all 4-5 selected groups
  });
  console.log(formatTraceSummary(result2));
  console.log('\nDetailed Budget Report:');
  console.log(JSON.stringify(result2.fetch.budget, null, 2));

  // Scenario 3: Pluggable LLM selector adapter (using a deterministic mock completion callback)
  printDivider('3. Pluggable LLM Selector Interface Demo (Simulated Model Router)');
  const mockLlmSelector = createLlmSelector({
    name: 'mock-llm-router',
    async complete({ systemPrompt, userPrompt }) {
      console.log('--- Prompt sent to Pass-1 LLM (only lightweight directory, 0 full text) ---');
      console.log(`System:\n${systemPrompt}\n`);
      console.log(`User (preview): ${userPrompt.slice(0, 240)}...\n`);

      // Simulated JSON response from any chat completions API
      return [
        '```json',
        JSON.stringify({
          selectedIds: ['seasonal-menu-autumn', 'milk-steaming-plant-based'],
          reasoning: 'User asked about autumn maple beverage specs and oat milk steaming temperature.'
        }),
        '```'
      ].join('\n');
    }
  });

  const result3 = await runRetrievalPipeline({
    query: 'How should I steam oat milk for our autumn maple cortado?',
    catalog,
    selector: mockLlmSelector,
    contextWindowTokens: 4096,
    budgetRatio: 0.7
  });
  console.log(formatTraceSummary(result3));

  printDivider('4. Required context does not fit. Stop before generating a reply.');
  const blocked = await runRetrievalPipeline({
    query: 'How should I handle an allergy question?',
    catalog,
    maxBudgetTokens: 25
  });
  console.log(formatTraceSummary(blocked));
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
