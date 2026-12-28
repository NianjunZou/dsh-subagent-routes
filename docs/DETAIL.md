# Subagent Model Routes

Resolve human-friendly model names against DeepSeek Harness's native subagent allowlist and live provider catalog, through a single `delegate_with_choice` tool.

## Key capabilities

- **Live allowlist ∩ live catalog**: Samples `subagentModelSelection.allowedRoutes()` and intersects it with currently advertised models from `llm.listProviders()` / `llm.listModels()`. Native setting updates apply immediately on the next call in existing sessions.
- **Deterministic fuzzy matching**: Normalizes separators, expands word-bounded aliases (`dsf`/`dpsk`/`ds` → `deepseek`, `gem` → `gemini`), matches family/version atoms, and supports ACP agent discovery by provider ID or display name. Ambiguous matches list candidates instead of guessing.
- **Zero-config parent inheritance**: Omitting model arguments delegates directly through the parent's route without requiring `llm` or an allowlist.
- **Effort validation & TOCTOU guard**: Validates explicit `reasoning_effort` against live model metadata and re-verifies the native allowlist immediately before `subagents.startActivation()`.
- **Graceful native fallback**: Falls back to the built-in `subagent` tool when managed `subagents.startActivation` is unavailable.

## Limitations

- Requires DeepSeek Harness `^0.4.0-rc.1` and Node.js `>=22.19`.
- Explicit model routing requires enabling and saving allowed models in DSH's native **Plugins → Subagent** settings.
- Does not change the model of already-running subagents and does not persist any custom allowlist.
