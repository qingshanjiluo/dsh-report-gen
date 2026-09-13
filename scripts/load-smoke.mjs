/**
 * Loads the built artifact and asserts it exports the Cordis function-plugin
 * face the harness loader requires. Run after `npm run build`.
 * @module
 */
import assert from 'node:assert/strict'

const mod = await import(new URL('../lib/index.js', import.meta.url).href)

assert.equal(mod.name, 'dsh-report-gen', 'plugin name export')
assert.deepEqual(mod.inject, ['tools'], 'inject declares the tools service')
assert.equal(typeof mod.apply, 'function', 'apply is a function')
assert.ok(mod.Config, 'Config schema export present')

const registered = []
mod.apply(
  { tools: { register: def => registered.push(def) } },
  { defaultTitle: '数据报告', maxTableRows: 200, includeStatistics: true },
)
assert.deepEqual(
  registered.map(t => t.name).sort(),
  ['report_from_csv', 'report_from_json', 'report_markdown'],
  'all three tools register',
)

console.log('load-smoke: ok —', registered.length, 'tools registered from built artifact')
