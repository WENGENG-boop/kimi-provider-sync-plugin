#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

const DEFAULT_CONTEXT_TOKENS = 131072;
const DEFAULT_CAPABILITIES = ['tool_use'];
const DEFAULT_THINKING_EFFORTS = ['low', 'medium', 'high', 'xhigh'];
const DEFAULT_THINKING_EFFORT = 'medium';
const DEFAULT_TYPE = 'openai';
const DEFAULT_THINKING_MODE = 'auto';
const VALID_TYPES = new Set(['openai', 'openai_responses']);
const VALID_THINKING_MODES = new Set(['auto', 'all', 'off']);

async function main() {
  const options = parseArgs(process.argv.slice(2));

  if (options.help) {
    printHelp();
    return;
  }

  const home = kimiHomeDir();
  const configPath = path.join(home, 'config.toml');
  await mkdir(home, { recursive: true });

  const existingConfig = await readTextIfExists(configPath);

  switch (options.action) {
    case 'provider:set':
      await setProvider(configPath, existingConfig, options);
      return;
    case 'provider:remove':
      await removeProvider(configPath, existingConfig, options);
      return;
    case 'provider:list':
      listProviders(existingConfig);
      return;
    case 'sync':
      await syncProvider(configPath, existingConfig, options);
      return;
    default:
      throw new UsageError(`Unknown action: ${options.action}`);
  }
}

async function setProvider(configPath, existingConfig, options) {
  const providerId = requiredString(options.provider, '--provider');
  const baseUrlInput = requiredString(options.baseUrl, '--base-url');
  const apiKey = requiredString(options.apiKey, '--api-key');
  const provider = normalizeProviderOptions(providerId, {
    type: options.type ?? DEFAULT_TYPE,
    baseUrl: baseUrlInput,
    apiKey,
  });

  const syncInput = await buildSyncInput(existingConfig, options, provider);
  const backupPath = await backupConfig(configPath, existingConfig);
  const nextConfig = buildConfig(existingConfig, syncInput);
  await writeFile(configPath, nextConfig, 'utf8');

  printSyncResult({
    action: 'Saved and synced',
    providerId,
    modelsUrl: syncInput.modelsUrl,
    modelCount: syncInput.models.length,
    configPath,
    backupPath,
    defaultAlias: resolveDefaultAlias(providerId, syncInput.models, options.defaultModel),
    thinkingCount: countThinkingModels(syncInput),
  });
}

async function syncProvider(configPath, existingConfig, options) {
  const providerId = requiredString(options.provider, '--provider');
  const existingProvider = readProvider(existingConfig, providerId);
  const provider = normalizeProviderOptions(providerId, {
    type: options.type ?? existingProvider?.type ?? DEFAULT_TYPE,
    baseUrl: options.baseUrl ?? existingProvider?.baseUrl,
    apiKey: options.apiKey ?? existingProvider?.apiKey,
  });

  const syncInput = await buildSyncInput(existingConfig, options, provider);
  const backupPath = await backupConfig(configPath, existingConfig);
  const nextConfig = buildConfig(existingConfig, syncInput);
  await writeFile(configPath, nextConfig, 'utf8');

  printSyncResult({
    action: 'Synced',
    providerId,
    modelsUrl: syncInput.modelsUrl,
    modelCount: syncInput.models.length,
    configPath,
    backupPath,
    defaultAlias: resolveDefaultAlias(providerId, syncInput.models, options.defaultModel),
    thinkingCount: countThinkingModels(syncInput),
  });
}

async function removeProvider(configPath, existingConfig, options) {
  const providerId = requiredString(options.provider, '--provider');
  validateProviderId(providerId);

  const modelAliases = findModelAliasesForProvider(existingConfig.replace(/\r\n/g, '\n'), providerId);
  const backupPath = await backupConfig(configPath, existingConfig);
  const nextConfig = buildRemoveConfig(existingConfig, providerId, modelAliases);
  await writeFile(configPath, nextConfig, 'utf8');

  console.log(`Removed provider "${providerId}"`);
  console.log(`Removed model aliases: ${modelAliases.length}`);
  console.log(`Config: ${configPath}`);
  console.log(`Backup: ${backupPath}`);
  console.log('Next: run /reload so Kimi Code forgets the removed aliases.');
}

async function buildSyncInput(existingConfig, options, provider) {
  const contextTokens = options.context ?? DEFAULT_CONTEXT_TOKENS;
  if (!Number.isInteger(contextTokens) || contextTokens <= 0) {
    throw new UsageError('--context must be a positive integer');
  }

  const thinkingMode = options.thinkingMode ?? DEFAULT_THINKING_MODE;
  if (!VALID_THINKING_MODES.has(thinkingMode)) {
    throw new UsageError(`--thinking-mode must be one of: ${Array.from(VALID_THINKING_MODES).join(', ')}`);
  }

  const thinkingEfforts = options.thinkingEfforts ?? DEFAULT_THINKING_EFFORTS;
  const defaultEffort = options.defaultEffort ?? defaultThinkingEffort(thinkingEfforts);
  validateThinkingOptions(thinkingMode, thinkingEfforts, defaultEffort, options.thinkingModelPatterns ?? []);

  const fetched = await fetchModels(provider.baseUrl, provider.apiKey);
  return {
    providerId: provider.providerId,
    type: provider.type,
    baseUrl: fetched.providerBaseUrl,
    apiKey: provider.apiKey,
    modelsUrl: fetched.modelsUrl,
    models: fetched.models,
    contextTokens,
    defaultModel: options.defaultModel,
    thinkingMode,
    thinkingEfforts,
    defaultEffort,
    thinkingModelPatterns: options.thinkingModelPatterns ?? [],
  };
}

function normalizeProviderOptions(providerId, input) {
  validateProviderId(providerId);
  const type = requiredString(input.type, '--type');
  const baseUrl = requiredString(input.baseUrl, '--base-url');
  const apiKey = requiredString(input.apiKey, '--api-key');
  if (!VALID_TYPES.has(type)) {
    throw new UsageError(`--type must be one of: ${Array.from(VALID_TYPES).join(', ')}`);
  }
  return { providerId, type, baseUrl, apiKey };
}

function parseArgs(argv) {
  const out = { action: 'sync' };
  let i = 0;

  if (argv[i] === 'provider') {
    const command = argv[i + 1] ?? 'list';
    i += 2;
    if (command === 'set' || command === 'add' || command === 'edit' || command === 'configure') {
      out.action = 'provider:set';
    } else if (command === 'remove' || command === 'delete' || command === 'rm') {
      out.action = 'provider:remove';
    } else if (command === 'list' || command === 'ls') {
      out.action = 'provider:list';
    } else {
      throw new UsageError(`Unknown provider command: ${command}`);
    }
  } else if (argv[i] === 'sync') {
    out.action = 'sync';
    i += 1;
  } else if (argv[i] === 'remove' || argv[i] === 'delete' || argv[i] === 'rm') {
    out.action = 'provider:remove';
    i += 1;
  } else if (argv[i] === 'list' || argv[i] === 'ls') {
    out.action = 'provider:list';
    i += 1;
  }

  for (; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      out.help = true;
      continue;
    }
    if (arg === '--thinking') {
      out.thinkingMode = 'all';
      continue;
    }
    if (arg === '--no-thinking' || arg === '--no-auto-thinking') {
      out.thinkingMode = 'off';
      continue;
    }
    const key = arg.startsWith('--') ? arg.slice(2) : undefined;
    if (key === undefined || key.length === 0) {
      throw new UsageError(`Unexpected argument: ${arg}`);
    }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) {
      throw new UsageError(`Missing value for ${arg}`);
    }
    i += 1;
    switch (key) {
      case 'provider':
        out.provider = value;
        break;
      case 'base-url':
      case 'basic-url':
        out.baseUrl = value;
        break;
      case 'api-key':
        out.apiKey = value;
        break;
      case 'type':
        out.type = value;
        break;
      case 'default':
        out.defaultModel = value;
        break;
      case 'context':
        out.context = Number.parseInt(value, 10);
        break;
      case 'thinking-mode':
        out.thinkingMode = value.trim().toLowerCase();
        break;
      case 'thinking-efforts':
        out.thinkingEfforts = parseCsv(value, '--thinking-efforts');
        break;
      case 'thinking-models':
        out.thinkingModelPatterns = parseCsv(value, '--thinking-models');
        break;
      case 'default-effort':
        out.defaultEffort = value.trim().toLowerCase();
        break;
      default:
        throw new UsageError(`Unknown option: ${arg}`);
    }
  }
  return out;
}

function requiredString(value, name) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new UsageError(`Missing required ${name}`);
  }
  return value.trim();
}

function parseCsv(value, optionName) {
  const values = value
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);
  if (values.length === 0) {
    throw new UsageError(`${optionName} must contain at least one value`);
  }
  return Array.from(new Set(values));
}

function defaultThinkingEffort(efforts) {
  return efforts.includes(DEFAULT_THINKING_EFFORT)
    ? DEFAULT_THINKING_EFFORT
    : efforts[Math.floor(efforts.length / 2)];
}

function validateThinkingOptions(thinkingMode, efforts, defaultEffort, modelPatterns) {
  if (thinkingMode === 'off') {
    return;
  }
  if (efforts.length === 0) {
    throw new UsageError('--thinking-efforts must contain at least one value');
  }
  if (!efforts.includes(defaultEffort)) {
    throw new UsageError(`--default-effort must be one of: ${efforts.join(', ')}`);
  }
  if (modelPatterns.length > 0 && thinkingMode === 'all') {
    throw new UsageError('--thinking-models cannot be combined with --thinking or --thinking-mode all');
  }
}

function validateProviderId(providerId) {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(providerId)) {
    throw new UsageError('--provider must start with a letter or number and contain only letters, numbers, _ or -');
  }
}

async function fetchModels(baseUrlInput, apiKey) {
  const candidates = modelEndpointCandidates(baseUrlInput);
  const errors = [];
  for (const candidate of candidates) {
    try {
      const response = await fetch(candidate.modelsUrl, {
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
      });
      if (!response.ok) {
        const message = await readErrorMessage(response);
        errors.push(`${candidate.modelsUrl}: HTTP ${response.status}${message === '' ? '' : ` ${message}`}`);
        continue;
      }
      const payload = await response.json();
      const models = parseModelIds(payload);
      if (models.length === 0) {
        errors.push(`${candidate.modelsUrl}: response did not contain data[].id models`);
        continue;
      }
      return { ...candidate, models };
    } catch (error) {
      errors.push(`${candidate.modelsUrl}: ${errorMessage(error)}`);
    }
  }
  throw new Error(`Could not fetch models from ${redactUrl(baseUrlInput)}. Tried:\n${errors.join('\n')}`);
}

function modelEndpointCandidates(input) {
  const url = stripTrailingSlashes(input.trim());
  if (!/^https?:\/\//i.test(url)) {
    throw new UsageError('--base-url must start with http:// or https://');
  }

  if (/\/models$/i.test(url)) {
    return [{ providerBaseUrl: url.replace(/\/models$/i, ''), modelsUrl: url }];
  }

  const candidates = [{ providerBaseUrl: url, modelsUrl: `${url}/models` }];
  if (!/\/v1$/i.test(url)) {
    candidates.push({ providerBaseUrl: `${url}/v1`, modelsUrl: `${url}/v1/models` });
  }
  return candidates;
}

function stripTrailingSlashes(value) {
  return value.replace(/\/+$/g, '');
}

async function readErrorMessage(response) {
  const text = await response.text().catch(() => '');
  if (text.trim().length === 0) return '';
  try {
    const json = JSON.parse(text);
    const message = json?.error?.message ?? json?.message;
    return typeof message === 'string' ? message.slice(0, 240) : text.slice(0, 240);
  } catch {
    return text.slice(0, 240);
  }
}

function parseModelIds(payload) {
  const data = Array.isArray(payload?.data) ? payload.data : [];
  return Array.from(
    new Set(
      data
        .map((entry) => (typeof entry?.id === 'string' ? entry.id.trim() : ''))
        .filter((id) => id.length > 0),
    ),
  ).sort((a, b) => a.localeCompare(b));
}

function kimiHomeDir() {
  return process.env.KIMI_CODE_HOME && process.env.KIMI_CODE_HOME.trim().length > 0
    ? process.env.KIMI_CODE_HOME
    : path.join(homedir(), '.kimi-code');
}

async function readTextIfExists(filePath) {
  try {
    return await readFile(filePath, 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') return '';
    throw error;
  }
}

async function backupConfig(configPath, text) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = `${configPath}.provider-sync-${stamp}.bak`;
  await writeFile(backupPath, text, 'utf8');
  return backupPath;
}

function buildConfig(existing, input) {
  let text = existing.replace(/\r\n/g, '\n');
  const existingDefaultAlias = readScalarString(text, 'default_model');
  const nextProviderAliases = new Set(input.models.map((model) => `${input.providerId}/${model}`));

  text = removeTable(text, 'providers', input.providerId);

  for (const alias of findModelAliasesForProvider(text, input.providerId)) {
    text = removeTable(text, 'models', alias);
  }

  const defaultAlias = resolveDefaultAlias(input.providerId, input.models, input.defaultModel);
  const staleProviderDefault =
    existingDefaultAlias?.startsWith(`${input.providerId}/`) === true &&
    !nextProviderAliases.has(existingDefaultAlias);
  if (defaultAlias !== undefined || staleProviderDefault) {
    text = removeScalarKey(text, 'default_model');
  }

  const chunks = [text.trimEnd()];
  if (defaultAlias !== undefined) {
    chunks.push(`default_model = ${tomlString(defaultAlias)}`);
  }
  chunks.push(renderProvider(input));
  for (const model of input.models) {
    chunks.push(renderModel(input, model));
  }
  return `${chunks.filter((chunk) => chunk.trim().length > 0).join('\n\n')}\n`;
}

function buildRemoveConfig(existing, providerId, modelAliases) {
  let text = existing.replace(/\r\n/g, '\n');
  const existingDefaultAlias = readScalarString(text, 'default_model');

  text = removeTable(text, 'providers', providerId);
  for (const alias of modelAliases) {
    text = removeTable(text, 'models', alias);
  }
  if (existingDefaultAlias?.startsWith(`${providerId}/`) === true) {
    text = removeScalarKey(text, 'default_model');
  }
  return `${text.trimEnd()}\n`;
}

function renderProvider(input) {
  return [
    '# Managed by provider-sync. Use /provider-sync:provider to edit or remove this provider.',
    `[providers.${tomlKey(input.providerId)}]`,
    `type = ${tomlString(input.type)}`,
    `base_url = ${tomlString(input.baseUrl)}`,
    `api_key = ${tomlString(input.apiKey)}`,
  ].join('\n');
}

function renderModel(input, model) {
  const alias = `${input.providerId}/${model}`;
  const thinking = shouldEnableThinking(input, model);
  const capabilities = thinking ? [...DEFAULT_CAPABILITIES, 'thinking'] : DEFAULT_CAPABILITIES;
  const lines = [
    '# Managed by provider-sync. Use /provider-sync:sync to refresh this model alias.',
    `[models.${tomlKey(alias)}]`,
    `provider = ${tomlString(input.providerId)}`,
    `model = ${tomlString(model)}`,
    `display_name = ${tomlString(model)}`,
    `max_context_size = ${input.contextTokens}`,
    `capabilities = ${tomlStringArray(capabilities)}`,
  ];
  if (thinking) {
    lines.push(`support_efforts = ${tomlStringArray(input.thinkingEfforts)}`);
    lines.push(`default_effort = ${tomlString(input.defaultEffort)}`);
  }
  return lines.join('\n');
}

function shouldEnableThinking(input, model) {
  if (input.thinkingMode === 'off') return false;
  if (input.thinkingMode === 'all') return true;
  if (input.thinkingModelPatterns.length > 0) {
    const normalizedModel = model.toLowerCase();
    return input.thinkingModelPatterns.some((pattern) => normalizedModel.includes(pattern));
  }
  return isLikelyOpenAiThinkingModel(model);
}

function isLikelyOpenAiThinkingModel(model) {
  const normalized = model.toLowerCase();
  const finalSegment = normalized.split('/').at(-1) ?? normalized;
  return (
    normalized.includes('openai/') ||
    normalized.includes('/gpt-') ||
    finalSegment.startsWith('gpt-') ||
    finalSegment.startsWith('chatgpt-') ||
    /^o[134](?:-|$)/.test(finalSegment)
  );
}

function countThinkingModels(input) {
  return input.models.filter((model) => shouldEnableThinking(input, model)).length;
}

function findModelAliasesForProvider(text, providerId) {
  const aliases = [];
  const regex = /^\[models\.("(?:[^"\\]|\\.)*"|[A-Za-z0-9_-]+)\]\n([\s\S]*?)(?=^\[[^\n]+\]\n|\s*$)/gm;
  let match;
  while ((match = regex.exec(text)) !== null) {
    const alias = parseTomlKey(match[1]);
    const body = match[2];
    if (alias.startsWith(`${providerId}/`) || tableBodyProvider(body) === providerId) {
      aliases.push(alias);
    }
  }
  return aliases;
}

function readProvider(text, providerId) {
  const normalized = text.replace(/\r\n/g, '\n');
  const header = `[providers.${tomlKey(providerId)}]`;
  const lines = normalized.split('\n');
  const headerIndex = lines.findIndex((line) => line.trim() === header);
  if (headerIndex === -1) return undefined;

  let end = headerIndex + 1;
  while (end < lines.length && !/^\[[^\n]+\]\s*$/.test(lines[end])) {
    end += 1;
  }
  const body = lines.slice(headerIndex + 1, end).join('\n');
  return {
    type: readBodyString(body, 'type'),
    baseUrl: readBodyString(body, 'base_url'),
    apiKey: readBodyString(body, 'api_key'),
  };
}

function listProviders(text) {
  const normalized = text.replace(/\r\n/g, '\n');
  const regex = /^\[providers\.("(?:[^"\\]|\\.)*"|[A-Za-z0-9_-]+)\]\n([\s\S]*?)(?=^\[[^\n]+\]\n|\s*$)/gm;
  const providers = [];
  let match;
  while ((match = regex.exec(normalized)) !== null) {
    providers.push({
      id: parseTomlKey(match[1]),
      type: readBodyString(match[2], 'type') ?? DEFAULT_TYPE,
      baseUrl: readBodyString(match[2], 'base_url') ?? '',
    });
  }

  if (providers.length === 0) {
    console.log('No providers configured.');
    return;
  }
  for (const provider of providers) {
    console.log(`${provider.id}\ttype=${provider.type}\tbase_url=${provider.baseUrl}`);
  }
}

function tableBodyProvider(body) {
  return readBodyString(body, 'provider');
}

function readBodyString(body, key) {
  const pattern = new RegExp(`^${escapeRegExp(key)}\\s*=\\s*"((?:[^"\\\\]|\\\\.)*)"\\s*$`, 'm');
  const match = pattern.exec(body);
  return match === null ? undefined : unescapeTomlString(match[1]);
}

function removeTable(text, table, key) {
  const header = `[${table}.${tomlKey(key)}]`;
  const lines = text.split('\n');
  const headerIndex = lines.findIndex((line) => line.trim() === header);
  if (headerIndex === -1) return text;

  let start = headerIndex;
  if (start > 0 && lines[start - 1].startsWith('# Managed by provider-sync.')) {
    start -= 1;
  }

  let end = headerIndex + 1;
  while (end < lines.length) {
    if (/^\[[^\n]+\]\s*$/.test(lines[end])) break;
    if (
      lines[end].startsWith('# Managed by provider-sync.') &&
      end + 1 < lines.length &&
      /^\[[^\n]+\]\s*$/.test(lines[end + 1])
    ) {
      break;
    }
    end += 1;
  }

  lines.splice(start, end - start);
  return lines.join('\n').replace(/\n{3,}/g, '\n\n');
}

function removeScalarKey(text, key) {
  const pattern = new RegExp(`^${escapeRegExp(key)}\\s*=.*(?:\\n|$)`, 'm');
  return text.replace(pattern, '').replace(/\n{3,}/g, '\n\n');
}

function readScalarString(text, key) {
  const pattern = new RegExp(`^${escapeRegExp(key)}\\s*=\\s*"((?:[^"\\\\]|\\\\.)*)"\\s*$`, 'm');
  const match = pattern.exec(text);
  return match === null ? undefined : unescapeTomlString(match[1]);
}

function resolveDefaultAlias(providerId, models, defaultModel) {
  if (defaultModel === undefined) return undefined;
  const value = defaultModel.trim();
  if (value.length === 0) return undefined;
  if (models.includes(value)) return `${providerId}/${value}`;
  if (value.startsWith(`${providerId}/`)) {
    const modelId = value.slice(providerId.length + 1);
    if (models.includes(modelId)) return value;
  }
  throw new UsageError(`--default must be one of the fetched model ids or ${providerId}/<model>`);
}

function tomlKey(key) {
  return /^[A-Za-z0-9_-]+$/.test(key) ? key : tomlString(key);
}

function parseTomlKey(key) {
  if (!key.startsWith('"')) return key;
  return unescapeTomlString(key.slice(1, -1));
}

function tomlString(value) {
  return `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r')}"`;
}

function unescapeTomlString(value) {
  return value
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\');
}

function tomlStringArray(values) {
  return `[${values.map((value) => tomlString(value)).join(', ')}]`;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function redactUrl(value) {
  return String(value).replace(/([?&](?:api[_-]?key|token|secret)=)[^&]+/gi, '$1[redacted]');
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function printSyncResult(result) {
  console.log(`${result.action} provider "${result.providerId}" from ${result.modelsUrl}`);
  console.log(`Models: ${result.modelCount}`);
  console.log(`Thinking-capable aliases: ${result.thinkingCount}`);
  console.log(`Config: ${result.configPath}`);
  console.log(`Backup: ${result.backupPath}`);
  if (result.defaultAlias !== undefined) {
    console.log(`Default model: ${result.defaultAlias}`);
  }
  console.log('Next: run /reload, then use /model. For thinking-capable aliases, use /effort to choose low, medium, high, or xhigh.');
}

function printHelp() {
  console.log(`Usage:
  node provider-sync.mjs provider set --provider <id> --base-url <url> --api-key <key> [options]
  node provider-sync.mjs sync --provider <id> [options]
  node provider-sync.mjs provider remove --provider <id>
  node provider-sync.mjs provider list

Provider management:
  provider set                 Save or update a provider, then fetch /models and refresh aliases
  provider remove              Delete a provider and all model aliases created for it
  provider list                List configured providers without printing API keys

Sync options:
  sync                         Refresh aliases from a saved provider. No API key argument needed after provider set.
  --type <openai|openai_responses>  Provider type to write to config.toml (default: saved type or openai)
  --context <tokens>                max_context_size for generated aliases (default: ${DEFAULT_CONTEXT_TOKENS})
  --default <alias-or-model-id>      Set default_model after syncing
  --thinking-mode <auto|all|off>     Effort support mode (default: auto)
  --thinking-efforts <csv>           Efforts to expose (default: ${DEFAULT_THINKING_EFFORTS.join(',')})
  --default-effort <effort>          Default effort (default: ${DEFAULT_THINKING_EFFORT})
  --thinking-models <csv>            Override auto detection with model id substrings
  --thinking                        Backward-compatible alias for --thinking-mode all
  --no-auto-thinking                Alias for --thinking-mode off
  -h, --help                        Show this help
`);
}

class UsageError extends Error {}

main().catch((error) => {
  const prefix = error instanceof UsageError ? 'Usage error' : 'Provider sync failed';
  console.error(`${prefix}: ${errorMessage(error)}`);
  process.exitCode = 1;
});
