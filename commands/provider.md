---
name: provider
description: Add, edit, list, or remove saved third-party model providers.
---
You are running the provider-sync provider management command.

Goal: manage third-party OpenAI-compatible providers in Kimi Code config. This command is where users add or edit Base URL and API Key. After a provider is saved, the script fetches `/models`, writes aliases for native `/model`, and automatically enables native `/effort` choices for detected GPT/OpenAI models.

User arguments:
$ARGUMENTS

Rules:
- Do not print or expose API keys in responses, shell output summaries, or logs.
- Run the plugin script with Node.js. Prefer the installed plugin path first: `$KIMI_CODE_HOME/plugins/managed/provider-sync/bin/provider-sync.mjs`. If `KIMI_CODE_HOME` is unset, use `~/.kimi-code/plugins/managed/provider-sync/bin/provider-sync.mjs`. If that file does not exist because this is a local development checkout, use `plugins/community/provider-sync/bin/provider-sync.mjs` from the current workspace.
- Supported user intents and script invocations:
  - Add or edit provider: `node <script> provider set --provider <id> --base-url <url> --api-key <key> [options]`
  - List providers: `node <script> provider list`
  - Remove provider: `node <script> provider remove --provider <id>`
- If the user says they want to add, configure, edit, update, or change a provider but omitted provider id, base URL, or API key, ask only for the missing values. Do not ask them to manually compose a long command.
- If the user says they want to delete/remove a provider, require only the provider id.
- If the user asks what providers exist, list providers. Never print API keys.
- Optional arguments for add/edit:
  - `--type openai|openai_responses`, default `openai`. Prefer `openai_responses` only for official OpenAI Responses-style endpoints.
  - `--default <alias-or-model-id>` to set `default_model` after sync.
  - `--context <tokens>`, default `131072`.
  - `--thinking-mode auto|all|off`, default `auto`.
  - `--thinking-efforts <csv>`, default `low,medium,high,xhigh`.
  - `--default-effort <effort>`, default `medium` when available.
  - `--thinking-models <csv>` to override auto detection with model id substrings.
- Do not ask the user to pre-fill thinking effort options. The default behavior is automatic: GPT/OpenAI-looking model ids get `low`, `medium`, `high`, and `xhigh`; other families do not.
- After a successful add/edit/remove, tell the user to run `/reload`. After add/edit, tell them to use `/model`; for GPT/OpenAI aliases, tell them to use `/effort` to choose `low`, `medium`, `high`, or `xhigh`.

Examples:
`node ~/.kimi-code/plugins/managed/provider-sync/bin/provider-sync.mjs provider set --provider openrouter --base-url https://openrouter.ai/api/v1 --api-key <redacted>`
`node ~/.kimi-code/plugins/managed/provider-sync/bin/provider-sync.mjs provider set --provider myapi --base-url https://api.example.com/v1 --api-key <redacted> --type openai`
`node ~/.kimi-code/plugins/managed/provider-sync/bin/provider-sync.mjs provider list`
`node ~/.kimi-code/plugins/managed/provider-sync/bin/provider-sync.mjs provider remove --provider openrouter`
