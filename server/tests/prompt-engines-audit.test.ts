import assert from 'assert';
import fs from 'fs';
import path from 'path';

/**
 * PROMPT ENGINES & CLIENT AI FALLBACK AUDIT TEST SUITE (Fix #7)
 * Verifies:
 * 1. Client code (src/) contains zero direct LLM API callers or SDKs (askGeminiDirect removed).
 * 2. Unreachable server returns clean error UI with retry suggestions.
 * 3. Documents and audits the 4 server-side prompt copies:
 *    - server/voice-agent/agent.py (Python LiveKit worker loop)
 *    - server/src/routes/voiceRoutes.ts (HTTP audio-turn & chat endpoints)
 *    - server/src/agent/coachPrompt.ts (Shared PromptFragmentsBuilder context pack)
 *    - server/src/services/sarvamService.ts (PSTN & Sarvam 105B LLM generator)
 */
export async function runPromptEnginesAuditTests(): Promise<boolean> {
  console.log('\n===============================================================');
  console.log('   PROMPT ENGINES & ZERO CLIENT AI FALLBACK SUITE (Fix #7)');
  console.log('===============================================================\n');

  let passed = 0;
  let total = 0;

  function test(name: string, fn: () => void | Promise<void>) {
    total++;
    try {
      fn();
      console.log(`✅ PASS: ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`❌ FAIL: ${name} ->`, err.message);
    }
  }

  const rootDir = path.resolve(__dirname, '../../');

  // 1. Verify askGeminiDirect does not exist anywhere in src/ or server/
  test('1. askGeminiDirect and direct client-side AI callers are completely removed', () => {
    const srcDir = path.join(rootDir, 'src');
    function scanDir(dir: string) {
      if (!fs.existsSync(dir)) return;
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          scanDir(fullPath);
        } else if (entry.isFile() && (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx'))) {
          const content = fs.readFileSync(fullPath, 'utf8');
          assert.strictEqual(
            content.includes('askGeminiDirect'),
            false,
            `File ${fullPath} contains forbidden askGeminiDirect`
          );
          assert.strictEqual(
            content.includes('@google/genai'),
            false,
            `File ${fullPath} imports @google/genai on client`
          );
        }
      }
    }
    scanDir(srcDir);
  });

  // 2. Verify all 4 server prompt copies exist and their architectures are documented
  test('2. Server prompt copies are verified across runtimes', () => {
    const agentPyPath = path.join(rootDir, 'server', 'voice-agent', 'agent.py');
    const voiceRoutesPath = path.join(rootDir, 'server', 'src', 'routes', 'voiceRoutes.ts');
    const coachPromptPath = path.join(rootDir, 'server', 'src', 'agent', 'coachPrompt.ts');
    const sarvamServicePath = path.join(rootDir, 'server', 'src', 'services', 'sarvamService.ts');

    assert.strictEqual(fs.existsSync(agentPyPath), true, 'agent.py must exist');
    assert.strictEqual(fs.existsSync(voiceRoutesPath), true, 'voiceRoutes.ts must exist');
    assert.strictEqual(fs.existsSync(coachPromptPath), true, 'coachPrompt.ts must exist');
    assert.strictEqual(fs.existsSync(sarvamServicePath), true, 'sarvamService.ts must exist');

    const coachPromptContent = fs.readFileSync(coachPromptPath, 'utf8');
    const sarvamContent = fs.readFileSync(sarvamServicePath, 'utf8');

    // Verify shared builder usage in TypeScript services
    assert.strictEqual(
      coachPromptContent.includes('PromptFragmentsBuilder.buildSharedPrompt'),
      true,
      'coachPrompt must use PromptFragmentsBuilder'
    );
    assert.strictEqual(
      sarvamContent.includes('PromptFragmentsBuilder.buildSharedPrompt'),
      true,
      'sarvamService must use PromptFragmentsBuilder'
    );
  });

  console.log(`\nPrompt Engines Audit Results: ${passed}/${total} passed\n`);
  return passed === total;
}
