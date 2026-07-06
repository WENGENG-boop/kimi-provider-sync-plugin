---
name: sync
description: Refresh a saved OpenAI-compatible provider's model list and expose aliases through Kimi /model.
---
You are running the provider-sync sync command.

Goal: refresh a provider that was already saved with `/provider-sync:provider`, fetch its `/models` endpoint, and write Kimi Code model aliases so the user can switch them with native `/model`. GPT/OpenAI reasoning-capable models should be detected automatically and written with native Kimi `/effort` support.

User arguments:
$ARGUMENTS

Rules:
- Do not print or expose API keys in responses, shell output summaries, or logs.
- Run the plugin script with Node.js. Prefer the installed plugin path first: `$KIMI_CODE_HOME/plugins/managed/provider-sync/bin/provider-sync.mjs`. If `KIMI_CODE_HOME` is unset, use `~/.kimi-code/plugins/managed/provider-sync/bin/provider-sync.mjs`. If that file does not exist because this is a local development checkout, use `plugins/community/provider-sync/bin/provider-sync.mjs` from the current workspace.
- Invoke the script as `node <script> sync $ARGUMENTS`.
- Required argument: `--provider <id>`.
- Optional arguments:
  - `--default <alias-or-model-id>` to set `default_model` after sync.
  - `--context <tokens>`, default `131072`.
  - `--thinking-mode auto|all|off`, default `auto`.
  - `--thinking-efforts <csv>`, default `low,medium,high,xhigh`.
  - `--default-effort <effort>`, default `medium` when available.
  - `--thinking-models <csv>` to override auto detection with model id substrings.
- Do not ask the user for base URL or API key during sync unless the script reports that the saved provider is missing them. Provider creation and editing belong to `/provider-sync:provider`.
- After a successful run, tell the user how many models were synced and ask them to run `/reload`, then use `/model` to select aliases like `<provider>/<model>`. Mention that GPT/OpenAI aliases can use `/effort` to choose `low`, `medium`, `high`, or `xhigh`.

Examples:
`node ~/.kimi-code/plugins/managed/provider-sync/bin/provider-sync.mjs sync --provider openrouter`
`node ~/.kimi-code/plugins/managed/provider-sync/bin/provider-sync.mjs sync --provider openrouter --default openrouter/openai/gpt-4.1`
`node ~/.kimi-code/plugins/managed/provider-sync/bin/provider-sync.mjs sync --provider openrouter --thinking-mode off`
