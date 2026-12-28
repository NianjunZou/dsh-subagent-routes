import assert from 'node:assert/strict'
import test from 'node:test'

import { atoms, expand, keysOf, normalize, resolve } from '../src/host/resolve.js'

const CANDIDATES = [
  { provider: 'openai-compat', model: 'DeepSeek-V3.2-Chat', name: 'DeepSeek-V3.2' },
  { provider: 'openai-compat', model: 'GLM-4.5', name: 'GLM-4.5' },
  { provider: 'openai-compat', model: 'GLM-4.5-Flash', name: 'GLM-4.5-Flash' },
  { provider: 'anthropic', model: 'claude-opus-4-5', name: 'Opus 4.5' },
  { provider: 'anthropic', model: 'claude-opus-4-1', name: 'Opus 4.1' },
]

test('normalize drops separators and case', () => {
  assert.equal(normalize('Opus 4.5'), 'opus45')
})

test('aliases expand as whole words and never rewrite a longer model name', () => {
  assert.equal(normalize(expand('dsf 3.2')), 'deepseek32')
  assert.equal(normalize(expand('DS 3.2')), 'deepseek32')
  assert.equal(normalize(expand('claude opus 4.5')), 'opus45')
  assert.equal(normalize(expand('gemini 3')), 'gemini3')
})

test('a bare version does not silently become a family sibling', () => {
  const ranked = resolve(CANDIDATES, '1')
  assert.ok(ranked.length > 0)
  assert.equal(ranked[0].candidate.model, 'claude-opus-4-1')
})

test('atoms keep letters and digits apart', () => {
  assert.deepEqual(atoms('deepseek32'), ['deepseek', '32'])
})

test('keys cover display name and normalized model id', () => {
  const keys = keysOf(CANDIDATES[3])
  assert.ok(keys.includes('opus45'))
  assert.ok(keys.includes('claudeopus45'))
})

test('keys include provider id and display name so ACP agents are discoverable', () => {
  const candidate = {
    provider: 'acp-antigravity-acp', providerName: 'Google Antigravity',
    model: 'dsh-acp:current-config', name: 'Agent 当前配置',
  }
  const keys = keysOf(candidate)
  assert.ok(keys.includes('acpantigravityacp'))
  assert.ok(keys.includes('googleantigravity'))
  const ranked = resolve([...CANDIDATES, candidate], 'antigravity')
  assert.deepEqual(ranked.map((entry) => entry.candidate.provider), ['acp-antigravity-acp'])
  const [byName] = resolve([candidate], 'google antigravity')
  assert.equal(byName.candidate.model, 'dsh-acp:current-config')
})

test('an ACP declared model still matches its own name and id', () => {
  const candidate = {
    provider: 'acp-custom-agent', providerName: 'Custom Agent',
    model: 'dsh-acp:model:gpt-5-mini', name: 'GPT 5 Mini',
  }
  assert.equal(resolve([candidate], 'gpt 5 mini')[0].candidate.provider, 'acp-custom-agent')
})

test('exact family plus version wins over a sibling model', () => {
  const [first] = resolve(CANDIDATES, 'Opus 4.5')
  assert.equal(first.candidate.model, 'claude-opus-4-5')
  assert.equal(first.score, 1)
})

test('a version-less name returns every model of that family', () => {
  const ranked = resolve(CANDIDATES, 'opus')
  assert.deepEqual(ranked.map((entry) => entry.candidate.model), ['claude-opus-4-5', 'claude-opus-4-1'])
})

test('a modifier narrows the family to the matching variant', () => {
  const [first] = resolve(CANDIDATES, 'glm flash')
  assert.equal(first.candidate.model, 'GLM-4.5-Flash')
})

test('an unrelated name yields no match', () => {
  assert.deepEqual(resolve(CANDIDATES, 'gpt 6 astra'), [])
  assert.deepEqual(resolve(CANDIDATES, '   '), [])
})
