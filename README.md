# provider-sync

`provider-sync` is a Kimi Code plugin prototype for OpenAI-compatible third-party providers.

It saves provider credentials in Kimi Code's `config.toml`, fetches the provider's `/models` endpoint, and creates Kimi model aliases in the form:

```toml
[models."<provider>/<model>"]
```

After running `/reload`, those aliases are available through Kimi Code's native `/model` picker. GPT/OpenAI-looking model ids are detected automatically and written with Kimi Code's native `/effort` support, so users can choose `low`, `medium`, `high`, or `xhigh` without pre-filling thinking settings.

## Install locally

From this repository checkout:

```sh
/plugins install plugins/community/provider-sync
```

Then run `/reload` or start a new session so Kimi refreshes plugin commands.

## Usage

Add or edit a third-party provider. This is where Base URL and API Key are entered:

```sh
/provider-sync:provider add openrouter
```

The command will ask for any missing values, then run the underlying script like:

```sh
node ~/.kimi-code/plugins/managed/provider-sync/bin/provider-sync.mjs provider set --provider openrouter --base-url https://openrouter.ai/api/v1 --api-key YOUR_API_KEY
```

After saving, it immediately fetches `/models` and writes aliases for `/model`.

Refresh a saved provider later without typing the API key again:

```sh
/provider-sync:sync --provider openrouter
/reload
/model
```

Remove a provider and the aliases generated for it:

```sh
/provider-sync:provider remove --provider openrouter
/reload
```

List saved providers without printing API keys:

```sh
/provider-sync:provider list
```

Official OpenAI Responses-style endpoint:

```sh
/provider-sync:provider add openai
```

Use `--type openai_responses` when configuring official OpenAI Responses-style models.

## Thinking Effort

Thinking effort is automatic by default. During sync, model ids that look like OpenAI/GPT reasoning models get:

```toml
capabilities = ["tool_use", "thinking"]
support_efforts = ["low", "medium", "high", "xhigh"]
default_effort = "medium"
```

Then Kimi Code's native command works after `/reload` and selecting the alias with `/model`:

```sh
/effort
/effort low
/effort medium
/effort high
/effort xhigh
```

Auto detection currently covers ids like `openai/gpt-4.1`, `gpt-5`, `chatgpt-*`, and `o1`/`o3`/`o4` families. For unusual provider naming, override detection during add/edit or sync:

```sh
/provider-sync:sync --provider openrouter --thinking-models gpt-,openai/,my-custom-gpt-name
```

Disable automatic effort support for a provider sync:

```sh
/provider-sync:sync --provider openrouter --thinking-mode off
```

Force effort support for every fetched model:

```sh
/provider-sync:sync --provider openrouter --thinking-mode all
```

## What It Writes

For provider `openrouter`, model `openai/gpt-4.1`, and base URL `https://openrouter.ai/api/v1`, the generated config looks like:

```toml
[providers.openrouter]
type = "openai"
base_url = "https://openrouter.ai/api/v1"
api_key = "YOUR_API_KEY"

[models."openrouter/openai/gpt-4.1"]
provider = "openrouter"
model = "openai/gpt-4.1"
display_name = "openai/gpt-4.1"
max_context_size = 131072
capabilities = ["tool_use", "thinking"]
support_efforts = ["low", "medium", "high", "xhigh"]
default_effort = "medium"
```

Every write backs up the previous config to:

```text
~/.kimi-code/config.toml.provider-sync-<timestamp>.bak
```

The script replaces the matching provider block and old model aliases for that provider, so it can be re-run when the provider's model list changes.

## Boundaries

Kimi Code plugins currently contribute commands, skills, hooks, MCP servers, and session start behavior. They do not directly extend the native `/provider` UI. This plugin therefore uses the supported config surface: it writes provider/model entries that Kimi already understands, then `/model` and `/effort` can switch them normally after `/reload`.
