// The settings each CLI needs to use the pretend models of models.mjs, written under a throwaway home.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const win = process.platform === 'win32'

/** Points every CLI, and Claude Code, at the pretend models; answers the environment to start them with. */
export function settings(home, base) {
  const put = (file, text) => { const f = path.join(home, file); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text) }
  const v1 = `${base}/v1`
  put('.codex/config.toml', `model = "fake"\nmodel_provider = "fake"\n[model_providers.fake]\nname = "fake"\nbase_url = "${v1}"\nwire_api = "responses"\n`)
  const provider = { fake: { npm: '@ai-sdk/openai-compatible', name: 'fake', options: { baseURL: v1, apiKey: 'x' }, models: { fake: { name: 'fake', tool_call: true, limit: { context: 100000, output: 4000 } } } } }
  put('.config/kilo/kilo.json', JSON.stringify({ model: 'fake/fake', provider }, null, 1))
  put('.config/opencode/opencode.json', JSON.stringify({ model: 'fake/fake', provider }, null, 1))
  put('.qwen/settings.json', JSON.stringify({ security: { auth: { selectedType: 'openai' } }, model: { name: 'fake' } }, null, 1))
  // Only what a program needs to start: a key left in the environment would reach a real account.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(PATH|PATHEXT|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|APPDATA|LOCALAPPDATA|PROGRAMFILES|PROGRAMDATA|TEMP|TMP|TMPDIR|LANG|LC_ALL|TERM|SHELL|USER|USERNAME|LOGNAME|DISPLAY|WAYLAND_DISPLAY|XDG_RUNTIME_DIR)$/i.test(k)))
  return {
    // On Windows, Codex asks the system for the home folder and would find the real one.
    ...env, ...(win ? { CODEX_HOME: path.join(home, '.codex') } : {}), HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: path.join(home, '.claude'), CLAUDE_CODE_PLUGIN_DIRS: repo,
    ANTHROPIC_BASE_URL: base, ANTHROPIC_API_KEY: 'pretend', ENABLE_TOOL_SEARCH: 'false', DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    OPENAI_API_KEY: 'x', OPENAI_BASE_URL: v1,
    COPILOT_PROVIDER_BASE_URL: v1, COPILOT_PROVIDER_API_KEY: 'x', COPILOT_MODEL: 'fake', COPILOT_OFFLINE: 'true',
  }
}
