/**
 * Return a fresh v1 model-relay example configuration.
 *
 * Every call creates new nested objects so callers can edit a copy without
 * mutating another caller's defaults. Keep examples/relay.json in sync.
 * Provider/model identifiers are public API-shaped examples: never place
 * credentials, account URLs or machine-specific paths in this file.
 */
export function defaults() {
  return {
    version: 1,
    models: {
      analyst: {
        provider: 'magpie-responses',
        model: 'codex/gpt-6.3-astra',
        reasoningEffort: 'high',
      },
      worker: {
        provider: 'deepseek-account',
        model: 'deepseek-flash',
        reasoningEffort: 'high',
      },
      helper: {
        provider: 'deepseek-account',
        model: 'deepseek-flash',
        reasoningEffort: 'low',
      },
    },
    modes: {
      quality: {
        name: '接力 · 质量协作',
        role: 'lead',
        primary: 'analyst',
        executor: 'worker',
        helper: 'helper',
        reviewer: 'analyst',
      },
      fast: {
        name: '接力 · 快省协作',
        role: 'execute',
        primary: 'worker',
        reviewer: 'analyst',
      },
      review: {
        name: '接力 · 只读审阅',
        role: 'review',
        primary: 'analyst',
      },
    },
  };
}
