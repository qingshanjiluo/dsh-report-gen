import { describe, expect, it } from 'vitest'
import { apply, Config, inject, name } from '../src/index.ts'

interface RegisteredTool {
  name: string
  execute(args: never, exec: never): Promise<never>
}

function mountPlugin(config: {
  defaultTitle: string
  maxTableRows: number
  includeStatistics: boolean
}): RegisteredTool[] {
  const registered: RegisteredTool[] = []
  const ctx = { tools: { register: (def: RegisteredTool) => registered.push(def) } }
  // The plugin only reads ctx.tools; a partial stub is the real registrant surface it touches.
  apply(ctx as never, config as never)
  return registered
}

const DEFAULTS = { defaultTitle: '数据报告', maxTableRows: 200, includeStatistics: true }

function tool(nameOfTool: string, config = DEFAULTS): RegisteredTool {
  return mountPlugin(config).find(t => t.name === nameOfTool)!
}

describe('dsh-report-gen plugin contract', () => {
  it('exports the loader plugin face', () => {
    expect(name).toBe('dsh-report-gen')
    expect(inject).toEqual(['tools'])
    expect(typeof apply).toBe('function')
    expect(Config).toBeInstanceOf(Object)
  })

  it('registers exactly the three documented tools', () => {
    const tools = mountPlugin(DEFAULTS)
    expect(tools.map(t => t.name).sort()).toEqual([
      'report_from_csv',
      'report_from_json',
      'report_markdown',
    ])
  })
})

describe('report_from_json', () => {
  it('renders an array of objects as a Markdown table with statistics', async () => {
    const result = await tool('report_from_json').execute({
      dataText: JSON.stringify([
        { name: 'Alice', score: 95 },
        { name: 'Bob', score: 87 },
      ]),
      title: '学生成绩',
    } as never, {} as never) as { ok: boolean; title: string; markdown: string; error: string }
    expect(result.ok).toBe(true)
    expect(result.error).toBe('')
    expect(result.title).toBe('学生成绩')
    expect(result.markdown).toContain('# 学生成绩')
    expect(result.markdown).toContain('| name | score |')
    expect(result.markdown).toContain('| Alice | 95 |')
    expect(result.markdown).toContain('## Statistics')
    expect(result.markdown).toContain('`score` (numeric, n=2): count=2 min=87 max=95 avg=91 sum=182')
    expect(result.markdown).toContain('`name` (text, n=2): unique=2')
  })

  it('renders object scalars inline and escapes pipes', async () => {
    const result = await tool('report_from_json').execute({
      dataText: '{"env": "prod", "replicas": 3, "notes": "a|b"}',
      title: 'Summary',
    } as never, {} as never) as { markdown: string }
    expect(result.markdown).toContain('- **env**: prod')
    expect(result.markdown).toContain('- **replicas**: 3')
    expect(result.markdown).toContain('a\\|b')
    expect(result.markdown).not.toContain('## Statistics')
  })

  it('reports invalid JSON without throwing', async () => {
    const result = await tool('report_from_json').execute({
      dataText: '{not json',
      title: 'X',
    } as never, {} as never) as { ok: boolean; markdown: string; error: string }
    expect(result.ok).toBe(false)
    expect(result.markdown).toBe('')
    expect(result.error).toContain('invalid JSON')
  })

  it('handles the empty array and default-title edge cases', async () => {
    const result = await tool('report_from_json', { ...DEFAULTS, includeStatistics: false }).execute({
      dataText: '[]',
      title: '   ',
    } as never, {} as never) as { ok: boolean; title: string; markdown: string }
    expect(result.ok).toBe(true)
    expect(result.title).toBe('数据报告')
    expect(result.markdown).toContain('_(no records)_')
  })

  it('truncates tables beyond maxTableRows', async () => {
    const rows = Array.from({ length: 5 }, (_, i) => ({ n: i }))
    const result = await tool('report_from_json', { ...DEFAULTS, maxTableRows: 2 }).execute({
      dataText: JSON.stringify(rows),
      title: 'Cap',
    } as never, {} as never) as { markdown: string }
    expect(result.markdown).toContain('_2 of 5 rows shown (limit 2)._')
  })
})

describe('report_from_csv', () => {
  it('parses quoted fields and aggregates numeric columns', async () => {
    const result = await tool('report_from_csv').execute({
      csvText: 'city,rain\r\n"Chicago, IL",10\r\nAustin,"20"\r\n',
      title: 'Rain',
    } as never, {} as never) as {
      ok: boolean
      markdown: string
      rowCount: number
      colCount: number
      stats: string[]
    }
    expect(result.ok).toBe(true)
    expect(result.rowCount).toBe(2)
    expect(result.colCount).toBe(2)
    expect(result.markdown).toContain('| city | rain |')
    expect(result.markdown).toContain('| Chicago, IL | 10 |')
    expect(result.markdown).toContain('_2 data row(s), 2 column(s)._')
    expect(result.stats).toHaveLength(1)
    expect(result.stats[0]).toContain('`rain` (numeric, n=2): count=2 min=10 max=20 avg=15 sum=30')
    expect(result.markdown).toContain('## Numeric Summary')
  })

  it('pads ragged rows and handles header-only input', async () => {
    const result = await tool('report_from_csv').execute({
      csvText: 'a,b,c\n1\n',
      title: '',
    } as never, {} as never) as { ok: boolean; title: string; markdown: string; rowCount: number; stats: string[] }
    expect(result.ok).toBe(true)
    expect(result.title).toBe('数据报告')
    expect(result.rowCount).toBe(1)
    expect(result.markdown).toContain('| 1 |  |  |')
    expect(result.stats).toHaveLength(1)
    expect(result.stats[0]).toContain('`a` (numeric, n=1): count=1 min=1 max=1 avg=1 sum=1')
  })

  it('supports doubled quotes and embedded newlines', async () => {
    const result = await tool('report_from_csv').execute({
      csvText: 'note\n"he said ""hi""\nbye"\n',
      title: 'Quotes',
    } as never, {} as never) as { markdown: string; rowCount: number }
    expect(result.rowCount).toBe(1)
    expect(result.markdown).toContain('he said "hi"<br>bye')
  })

  it('fails cleanly on empty input', async () => {
    const result = await tool('report_from_csv').execute({
      csvText: '   ',
      title: 'T',
    } as never, {} as never) as { ok: boolean; error: string; rowCount: number }
    expect(result.ok).toBe(false)
    expect(result.error).toBe('no CSV rows found')
    expect(result.rowCount).toBe(0)
  })
})

describe('report_markdown', () => {
  it('normalizes whitespace, heading spacing, and extracts the outline', async () => {
    const result = await tool('report_markdown').execute({
      mdText: '#Title   \nbody\n\n\n\n## Sub\t\n',
    } as never, {} as never) as {
      ok: boolean
      markdown: string
      outline: string[]
      headings: number
    }
    expect(result.ok).toBe(true)
    expect(result.markdown.startsWith('# Title\n')).toBe(true)
    expect(result.markdown).not.toContain('#Title')
    expect(result.markdown).toContain('body\n\n## Sub\n')
    expect(result.markdown.endsWith('## Sub\n')).toBe(true)
    expect(result.outline).toEqual(['- Title', '  - Sub'])
    expect(result.headings).toBe(2)
  })

  it('ignores headings inside fenced code blocks', async () => {
    const result = await tool('report_markdown').execute({
      mdText: '# Real\r\n```\r\n# fake\r\n```\r\ntext\r\n## Second\r\n',
    } as never, {} as never) as { markdown: string; outline: string[]; headings: number }
    expect(result.outline).toEqual(['- Real', '  - Second'])
    expect(result.headings).toBe(2)
    expect(result.markdown).toContain('# fake\n')
  })

  it('handles text without headings', async () => {
    const result = await tool('report_markdown').execute({
      mdText: 'plain text only',
    } as never, {} as never) as { ok: boolean; outline: string[]; headings: number }
    expect(result.ok).toBe(true)
    expect(result.outline).toEqual([])
    expect(result.headings).toBe(0)
  })

  it('fails cleanly on blank input', async () => {
    const result = await tool('report_markdown').execute({
      mdText: ' \n\t\n ',
    } as never, {} as never) as { ok: boolean; error: string }
    expect(result.ok).toBe(false)
    expect(result.error).toBe('markdown input is empty')
  })
})

describe('render functions', () => {
  it('every tool renders a non-empty text block from a happy-path result', async () => {
    const defs = mountPlugin(DEFAULTS)
    const inputs: Record<string, unknown> = {
      report_from_json: { dataText: '[{"a":1}]', title: 'T' },
      report_from_csv: { csvText: 'a\n1\n', title: 'T' },
      report_markdown: { mdText: '# T\n' },
    }
    for (const def of defs) {
      const value = await def.execute(inputs[def.name] as never, {} as never) as Record<string, unknown>
      const rendered = (def as unknown as {
        output: { render(args: unknown, value: unknown): Array<{ type: string; text: string }> }
      }).output.render({}, value)
      expect(rendered).toHaveLength(1)
      expect(rendered[0]!.type).toBe('text')
      expect(rendered[0]!.text.length).toBeGreaterThan(0)
    }
  })
})
