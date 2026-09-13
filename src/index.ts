/**
 * Deterministic data -> Markdown report tools for DeepSeek Harness.
 *
 * - `report_from_json`: renders JSON text as a Markdown report — tables for
 *   arrays of objects, inline bullet lines for scalars, fenced blocks for
 *   nested objects, plus an optional per-column statistics section.
 * - `report_from_csv`: renders CSV text as a Markdown table with row/column
 *   counts and min/max/avg/sum aggregates for numeric columns.
 * - `report_markdown`: normalizes Markdown whitespace and extracts a heading
 *   outline.
 *
 * All transforms are pure string functions: no template engine, no
 * filesystem, no network, no subprocess — behaviour is deterministic and
 * unit-testable offline.
 * @module @qingshanjiluo/dsh-report-gen
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import z from '@deepseek-ai/schemastery'

export const name = 'dsh-report-gen'
export const inject = ['tools']

/** Deployment configuration. */
export interface Config {
  /** Fallback report title used when the caller passes an empty `title`. */
  defaultTitle: string
  /** Maximum table rows rendered into the Markdown body; extra rows are truncated with a note. */
  maxTableRows: number
  /** Whether `report_from_json` appends the per-column statistics section. */
  includeStatistics: boolean
}

/** Schemastery config schema. */
export const Config: z<Config> = z.object({
  defaultTitle: z.string().default('数据报告'),
  maxTableRows: z.number().default(200),
  includeStatistics: z.boolean().default(true),
})

interface JsonReport {
  ok: boolean
  title: string
  markdown: string
  error: string
}

interface CsvReport {
  ok: boolean
  title: string
  markdown: string
  rowCount: number
  colCount: number
  stats: string[]
  error: string
}

interface OutlineReport {
  ok: boolean
  markdown: string
  outline: string[]
  headings: number
  error: string
}

type JsonObject = Record<string, unknown>

const isPlainObject = (value: unknown): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isScalar = (value: unknown): boolean => value === null || typeof value !== 'object'

/** Round to 6 decimals so aggregate output stays deterministic and readable. */
function round(value: number): number {
  return Math.round(value * 1e6) / 1e6
}

/** Format any cell value for a Markdown table row. */
function formatCell(value: unknown): string {
  if (value === null || value === undefined) return ''
  const raw = typeof value === 'object' ? JSON.stringify(value) : String(value)
  return raw.replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>')
}

/** Union of keys across rows, in first-seen order. */
function collectKeys(rows: readonly JsonObject[]): string[] {
  const keys: string[] = []
  for (const row of rows) {
    for (const key of Object.keys(row)) if (!keys.includes(key)) keys.push(key)
  }
  return keys
}

/** Markdown table lines for an array of plain objects (may be empty). */
function objectTableLines(rows: readonly JsonObject[], maxRows: number): string[] {
  if (rows.length === 0) return ['_(no records)_', '']
  const keys = collectKeys(rows)
  if (keys.length === 0) return ['_(no columns)_', '']
  const shown = rows.slice(0, Math.max(0, maxRows))
  const lines = [
    `| ${keys.map(k => formatCell(k)).join(' | ')} |`,
    `| ${keys.map(() => '---').join(' | ')} |`,
  ]
  for (const row of shown) lines.push(`| ${keys.map(k => formatCell(row[k])).join(' | ')} |`)
  lines.push('')
  if (rows.length > shown.length) {
    lines.push(`_${shown.length} of ${rows.length} rows shown (limit ${maxRows})._`, '')
  }
  return lines
}

/** `count=… min=… max=… avg=… sum=…` for a non-empty numeric array. */
function numericAggregate(values: readonly number[]): string {
  let min = values[0]!
  let max = values[0]!
  let sum = 0
  for (const v of values) {
    if (v < min) min = v
    if (v > max) max = v
    sum += v
  }
  const avg = sum / values.length
  return `count=${values.length} min=${round(min)} max=${round(max)} avg=${round(avg)} sum=${round(sum)}`
}

/** Per-column statistics lines for a non-empty array of objects. */
function statisticsLines(rows: readonly JsonObject[]): string[] {
  const lines: string[] = []
  for (const key of collectKeys(rows)) {
    const present = rows.map(r => r[key]).filter(v => v !== undefined && v !== null)
    if (present.length === 0) continue
    const numbers = present.filter(
      (v): v is number => typeof v === 'number' && Number.isFinite(v),
    )
    if (numbers.length > 0) {
      lines.push(`- \`${key}\` (numeric, n=${numbers.length}): ${numericAggregate(numbers)}`)
    } else {
      const counts = new Map<string, number>()
      for (const v of present) {
        const k = typeof v === 'object' ? JSON.stringify(v) : String(v)
        counts.set(k, (counts.get(k) ?? 0) + 1)
      }
      const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      const top = sorted.slice(0, 3).map(([k, n]) => `${k} (${n})`).join(', ')
      lines.push(`- \`${key}\` (text, n=${present.length}): unique=${counts.size}, top=${top}`)
    }
  }
  if (lines.length === 0) return []
  return ['## Statistics', '', ...lines, '']
}

/** Markdown body (without the `# title` line) for an arbitrary JSON value. */
function jsonReportBody(data: unknown, config: Config): string[] {
  const lines: string[] = []
  if (Array.isArray(data)) {
    const objectRows = data.filter(isPlainObject)
    if (objectRows.length === data.length) {
      lines.push(...objectTableLines(objectRows, config.maxTableRows))
      if (config.includeStatistics) lines.push(...statisticsLines(objectRows))
      return lines
    }
    lines.push(`_${data.length} item(s)._`, '')
    const shown = data.slice(0, Math.max(0, config.maxTableRows))
    for (const item of shown) lines.push(`- ${formatCell(item)}`)
    if (data.length > shown.length) {
      lines.push('', `_${shown.length} of ${data.length} items shown (limit ${config.maxTableRows})._`)
    }
    lines.push('')
    return lines
  }
  if (isPlainObject(data)) {
    const scalars = Object.entries(data).filter(([, v]) => isScalar(v))
    if (scalars.length > 0) {
      for (const [key, value] of scalars) lines.push(`- **${key}**: ${formatCell(value)}`)
      lines.push('')
    }
    for (const [key, value] of Object.entries(data)) {
      if (isScalar(value)) continue
      lines.push(`## ${key}`, '')
      if (Array.isArray(value)) {
        const objectRows = value.filter(isPlainObject)
        if (value.length > 0 && objectRows.length === value.length) {
          lines.push(...objectTableLines(objectRows, config.maxTableRows))
          if (config.includeStatistics) lines.push(...statisticsLines(objectRows))
        } else {
          lines.push('_List of 0 or mixed items — shown as bullet lines._', '')
          for (const item of value.slice(0, Math.max(0, config.maxTableRows))) {
            lines.push(`- ${formatCell(item)}`)
          }
          lines.push('')
        }
      } else {
        lines.push('```json', JSON.stringify(value, null, 2), '```', '')
      }
    }
    return lines
  }
  lines.push(data === null ? '' : String(data), '')
  return lines
}

function runJson(dataText: string, title: string, config: Config): JsonReport {
  const resolvedTitle = title.trim() === '' ? config.defaultTitle : title
  let parsed: unknown
  try {
    parsed = JSON.parse(dataText)
  } catch (err) {
    return {
      ok: false,
      title: resolvedTitle,
      markdown: '',
      error: `invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
    }
  }
  const body = jsonReportBody(parsed, config)
  const markdown = `# ${resolvedTitle}\n\n${body.join('\n')}`.replace(/\n+$/, '') + '\n'
  return { ok: true, title: resolvedTitle, markdown, error: '' }
}

/** RFC-4180-ish CSV parser: quoted fields, doubled quotes, embedded commas/newlines, CRLF. */
function parseCsv(text: string): string[][] {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  let i = 0
  const pushField = () => {
    row.push(field)
    field = ''
  }
  const pushRow = () => {
    pushField()
    rows.push(row)
    row = []
  }
  while (i < text.length) {
    const ch = text[i]!
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i += 2
          continue
        }
        quoted = false
        i += 1
        continue
      }
      field += ch
      i += 1
      continue
    }
    if (ch === '"') {
      quoted = true
      i += 1
      continue
    }
    if (ch === ',') {
      pushField()
      i += 1
      continue
    }
    if (ch === '\r' || ch === '\n') {
      pushRow()
      i += ch === '\r' && text[i + 1] === '\n' ? 2 : 1
      continue
    }
    field += ch
    i += 1
  }
  if (field !== '' || row.length > 0) pushRow()
  return rows.filter(r => !(r.length === 1 && r[0] === ''))
}

function runCsv(csvText: string, title: string, config: Config): CsvReport {
  const resolvedTitle = title.trim() === '' ? config.defaultTitle : title
  if (csvText.trim() === '') {
    return { ok: false, title: resolvedTitle, markdown: '', rowCount: 0, colCount: 0, stats: [], error: 'no CSV rows found' }
  }
  const rows = parseCsv(csvText)
  if (rows.length === 0) {
    return { ok: false, title: resolvedTitle, markdown: '', rowCount: 0, colCount: 0, stats: [], error: 'no CSV rows found' }
  }
  const header = rows[0]!
  const colCount = header.length
  const body = rows.slice(1)
  const rowCount = body.length
  const normalized = body.map(r => {
    const copy = r.slice(0, colCount)
    while (copy.length < colCount) copy.push('')
    return copy
  })
  const lines = [
    `| ${header.map(h => formatCell(h)).join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
  ]
  const shown = normalized.slice(0, Math.max(0, config.maxTableRows))
  for (const r of shown) lines.push(`| ${r.map(c => formatCell(c)).join(' | ')} |`)
  lines.push('')
  if (shown.length < rowCount) {
    lines.push(`_${shown.length} of ${rowCount} rows shown (limit ${config.maxTableRows})._`, '')
  }
  lines.push(`_${rowCount} data row(s), ${colCount} column(s)._`, '')
  const stats: string[] = []
  for (let c = 0; c < colCount; c++) {
    const values: number[] = []
    let numeric = true
    for (const r of normalized) {
      const cell = r[c]!.trim()
      if (cell === '') continue
      const n = Number(cell)
      if (!Number.isFinite(n)) {
        numeric = false
        break
      }
      values.push(n)
    }
    if (numeric && values.length > 0) {
      stats.push(`- \`${header[c] ?? `col${c + 1}`}\` (numeric, n=${values.length}): ${numericAggregate(values)}`)
    }
  }
  if (stats.length > 0) lines.push('## Numeric Summary', '', ...stats, '')
  const markdown = `# ${resolvedTitle}\n\n${lines.join('\n')}`.replace(/\n+$/, '') + '\n'
  return { ok: true, title: resolvedTitle, markdown, rowCount, colCount, stats, error: '' }
}

function runMarkdown(mdText: string): OutlineReport {
  if (mdText.trim() === '') {
    return { ok: false, markdown: '', outline: [], headings: 0, error: 'markdown input is empty' }
  }
  const outline: string[] = []
  const out: string[] = []
  let inFence = false
  for (const raw of mdText.replace(/\r\n?/g, '\n').split('\n')) {
    let line = raw.replace(/[ \t]+$/, '')
    if (/^(```|~~~)/.test(line.trim())) {
      inFence = !inFence
      out.push(line)
      continue
    }
    if (!inFence) {
      const heading = /^(#{1,6})(.*)$/.exec(line)
      if (heading) {
        const level = heading[1]!.length
        const text = heading[2]!.trim()
        line = text === '' ? '#'.repeat(level) : `${'#'.repeat(level)} ${text}`
        if (text !== '') outline.push(`${'  '.repeat(level - 1)}- ${text}`)
      }
    }
    out.push(line)
  }
  const collapsed: string[] = []
  let blanks = 0
  for (const line of out) {
    if (line === '') {
      blanks += 1
      if (blanks > 1) continue
    } else {
      blanks = 0
    }
    collapsed.push(line)
  }
  while (collapsed.length > 0 && collapsed[collapsed.length - 1] === '') collapsed.pop()
  return {
    ok: true,
    markdown: collapsed.join('\n') + '\n',
    outline,
    headings: outline.length,
    error: '',
  }
}

/**
 * Register the report-generation tools on `ctx.tools`.
 * @param ctx - registrant context carrying the tool registry.
 * @param config - deployment's explicit report defaults.
 */
export function apply(ctx: Context, config: Config): void {
  ctx.tools.register(defineTool({
    name: 'report_from_json',
    description:
      'Render a Markdown report from JSON text. Arrays of objects become tables ' +
      'with a per-column statistics section (min/max/avg/sum for numeric columns, ' +
      'unique/top for text columns); objects render scalar fields as inline ' +
      'bullet lines and nested data as subsections. Pass the JSON document as a ' +
      'string in dataText. Pass an empty title to use the configured default.',
    parameters: {
      dataText: { type: 'string', required: true, description: 'The JSON document as text (object, array, or scalar).' },
      title: { type: 'string', required: true, description: 'Report title; empty string falls back to the configured defaultTitle.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true, description: 'Whether the input parsed and the report was generated.' },
          title: { type: 'string', required: true, description: 'The report title actually used (caller title or configured default).' },
          markdown: { type: 'string', required: true, description: 'The generated Markdown report; empty when ok is false.' },
          error: { type: 'string', required: true, description: 'Failure reason; empty when ok is true.' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.ok ? value.markdown : value.error }],
    },
    isConcurrencySafe: () => true,
    execute(args) {
      return Promise.resolve(runJson(args.dataText, args.title, config))
    },
  }))

  ctx.tools.register(defineTool({
    name: 'report_from_csv',
    description:
      'Render a Markdown table from CSV text and report row/column counts. ' +
      'Quoted fields (embedded commas, newlines, doubled quotes) are parsed ' +
      'correctly and ragged rows are padded to the header width; numeric ' +
      'columns get count/min/max/avg/sum aggregates. Pass the CSV text in ' +
      'csvText. Pass an empty title to use the configured default.',
    parameters: {
      csvText: { type: 'string', required: true, description: 'The CSV document as text; the first row is the header.' },
      title: { type: 'string', required: true, description: 'Report title; empty string falls back to the configured defaultTitle.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true, description: 'Whether at least a header row was parsed.' },
          title: { type: 'string', required: true, description: 'The report title actually used.' },
          markdown: { type: 'string', required: true, description: 'Markdown report: table, counts, numeric summary; empty when ok is false.' },
          rowCount: { type: 'integer', required: true, description: 'Number of data rows (excluding the header).' },
          colCount: { type: 'integer', required: true, description: 'Number of columns taken from the header row.' },
          stats: {
            type: 'array',
            required: true,
            description: 'One aggregate line per fully numeric column; empty when none.',
            items: { type: 'string' },
          },
          error: { type: 'string', required: true, description: 'Failure reason; empty when ok is true.' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.ok ? value.markdown : value.error }],
    },
    isConcurrencySafe: () => true,
    execute(args) {
      return Promise.resolve(runCsv(args.csvText, args.title, config))
    },
  }))

  ctx.tools.register(defineTool({
    name: 'report_markdown',
    description:
      'Normalize and outline Markdown text: CRLF becomes LF, trailing space is ' +
      'trimmed, repeated blank lines collapse to one, and ATX headings get ' +
      'canonical spacing. Returns the normalized document plus an indented ' +
      'outline of headings (lines inside fenced code blocks are ignored). Pass ' +
      'the full document in mdText.',
    parameters: {
      mdText: { type: 'string', required: true, description: 'The Markdown document to normalize and outline.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true, description: 'Whether the input contained non-whitespace text.' },
          markdown: { type: 'string', required: true, description: 'The normalized Markdown document.' },
          outline: {
            type: 'array',
            required: true,
            description: 'Heading outline; one line per heading, indented two spaces per level.',
            items: { type: 'string' },
          },
          headings: { type: 'integer', required: true, description: 'Number of headings found.' },
          error: { type: 'string', required: true, description: 'Failure reason; empty when ok is true.' },
        },
      },
      render: (_args, value) => [{
        type: 'text',
        text: value.ok
          ? `${value.markdown}\n## Outline (${value.headings} heading(s))\n${value.outline.length > 0 ? value.outline.join('\n') : '_none_'}`
          : value.error,
      }],
    },
    isConcurrencySafe: () => true,
    execute(args) {
      return Promise.resolve(runMarkdown(args.mdText))
    },
  }))
}
