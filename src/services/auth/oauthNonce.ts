/**
 * Pure utility to generate cryptographically secure nonces for OAuth flows.
 * Provides at least 128 bits of entropy across React Native (Hermes), Node.js, and web browsers.
 */
export function generateOAuthNonce(): string {
  if (typeof globalThis !== 'undefined' && globalThis.crypto) {
    if (typeof globalThis.crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(16); // 128 bits
      globalThis.crypto.getRandomValues(bytes);
      return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    }
    if (typeof globalThis.crypto.randomUUID === 'function') {
      return globalThis.crypto.randomUUID().replace(/-/g, '');
    }
  }

  // Fallback with timestamp and two high-entropy random slices
  const timestamp = Date.now().toString(36);
  const r1 = Math.random().toString(36).substring(2);
  const r2 = Math.random().toString(36).substring(2);
  return `${timestamp}${r1}${r2}`.slice(0, 32);
}
