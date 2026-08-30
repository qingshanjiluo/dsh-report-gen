/**
 * dsh-report-gen — 报告生成器
 *
 * 功能：
 * 1. 从 JSON 数据生成报告
 * 2. 从 CSV 数据生成报告
 * 3. Markdown 报告模板
 * 4. 统计摘要
 *
 * 工具：report_from_json, report_from_csv, report_from_markdown, report_template
 * 命令：/report
 * 配置：enabled, outputDir, template
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

export const name = 'dsh-report-gen';
export const inject = ['settings', 'tools', 'commands'];

const configSchema = z.object({
  enabled: z.boolean().default(true),
  outputDir: z.string().default('reports'),
  template: z.enum(['standard', 'minimal', 'detailed']).default('standard'),
});

type Config = z.infer<typeof configSchema>;

function jsonToMarkdown(data: any, title: string): string {
  const lines = [`# ${title}\n`, `*生成时间: ${new Date().toLocaleString()}*\n`];

  if (Array.isArray(data)) {
    if (data.length === 0) return `${lines.join('\n')}\n\n无数据`;
    const keys = Object.keys(data[0]);
    lines.push(`| ${keys.join(' | ')} |`);
    lines.push(`| ${keys.map(() => '---').join(' | ')} |`);
    for (const row of data.slice(0, 100)) {
      lines.push(`| ${keys.map(k => String(row[k] ?? '')).join(' | ')} |`);
    }
    lines.push(`\n共 ${data.length} 条记录`);
  } else if (typeof data === 'object') {
    for (const [key, value] of Object.entries(data)) {
      lines.push(`## ${key}\n`);
      if (typeof value === 'object' && value !== null) {
        lines.push('```json');
        lines.push(JSON.stringify(value, null, 2));
        lines.push('```\n');
      } else {
        lines.push(`${value}\n`);
      }
    }
  }

  return lines.join('\n');
}

function csvToMarkdown(csv: string, title: string): string {
  const lines = csv.trim().split('\n');
  const headers = lines[0].split(',').map(h => h.trim());
  const rows = lines.slice(1).map(l => l.split(',').map(c => c.trim()));

  const md = [`# ${title}\n`, `| ${headers.join(' | ')} |`, `| ${headers.map(() => '---').join(' | ')} |`];
  for (const row of rows) {
    md.push(`| ${row.join(' | ')} |`);
  }
  md.push(`\n共 ${rows.length} 条记录`);
  return md.join('\n');
}

function generateStats(data: any[]): Record<string, any> {
  if (!Array.isArray(data) || data.length === 0) return {};
  const stats: Record<string, any> = { total: data.length };
  const keys = Object.keys(data[0]);

  for (const key of keys) {
    const values = data.map(r => r[key]).filter(v => v !== null && v !== undefined);
    if (values.every(v => typeof v === 'number')) {
      const nums = values as number[];
      stats[key] = {
        min: Math.min(...nums),
        max: Math.max(...nums),
        avg: Math.round(nums.reduce((a, b) => a + b, 0) / nums.length * 100) / 100,
        sum: nums.reduce((a, b) => a + b, 0),
      };
    } else {
      const freq: Record<string, number> = {};
      for (const v of values) {
        freq[String(v)] = (freq[String(v)] || 0) + 1;
      }
      stats[key] = { unique: Object.keys(freq).length, top: Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 5) };
    }
  }
  return stats;
}

export function apply(ctx: any, config: Config) {
  if (!config.enabled) return;

  ctx.tools.register({
    name: 'report_from_json',
    description: '从 JSON 数据生成报告',
    parameters: z.object({
      data: z.any().describe('JSON 数据'),
      title: z.string().default('数据报告'),
    }),
    async execute({ data, title }: any) {
      const markdown = jsonToMarkdown(data, title);
      const stats = generateStats(data);
      return { markdown, stats };
    },
  });

  ctx.tools.register({
    name: 'report_from_csv',
    description: '从 CSV 生成报告',
    parameters: z.object({
      file: z.string().describe('CSV 文件路径'),
      title: z.string().default('CSV 报告'),
    }),
    async execute({ file, title }: any) {
      const filePath = resolve(file);
      if (!existsSync(filePath)) return { error: `文件不存在: ${file}` };
      const csv = readFileSync(filePath, 'utf-8');
      const markdown = csvToMarkdown(csv, title);
      return { markdown };
    },
  });

  ctx.tools.register({
    name: 'report_from_markdown',
    description: '将 Markdown 报告保存为文件',
    parameters: z.object({
      content: z.string(),
      filename: z.string().default('report.md'),
    }),
    async execute({ content, filename }: any) {
      const outDir = resolve(config.outputDir);
      const filePath = resolve(outDir, filename);
      writeFileSync(filePath, content);
      return { success: true, file: filePath };
    },
  });

  ctx.tools.register({
    name: 'report_template',
    description: '生成报告模板',
    parameters: z.object({
      type: z.enum(['weekly', 'monthly', 'project', 'performance']).default('weekly'),
    }),
    async execute({ type }: any) {
      const templates: Record<string, string> = {
        weekly: `# 周报\n\n## 本周完成\n- \n\n## 下周计划\n- \n\n## 问题与风险\n- `,
        monthly: `# 月报\n\n## KPI 达成\n- \n\n## 项目进展\n- \n\n## 资源使用\n- `,
        project: `# 项目报告\n\n## 项目概览\n- \n\n## 里程碑\n- \n\n## 风险评估\n- `,
        performance: `# 性能报告\n\n## 基准测试\n- \n\n## 瓶颈分析\n- \n\n## 优化建议\n- `,
      };
      return { template: templates[type], type };
    },
  });

  ctx.commands.register({
    name: 'report',
    description: '报告生成',
    async execute(args: string) {
      return { content: '用法: /report json|csv|save|template' };
    },
  });

  ctx.settings.register({ title: 'report-gen', description: '报告生成器', config: configSchema });
}
