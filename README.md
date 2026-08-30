# dsh-report-gen

DSH 报告生成器插件 — 从 JSON/CSV/Markdown 数据生成结构化报告。

## 功能

- **report_from_json**: 从 JSON 数据生成 Markdown 报告，自动识别数组和对象格式
- **report_from_csv**: 从 CSV 文件生成 Markdown 表格报告
- **report_from_markdown**: 将生成的 Markdown 报告保存为文件
- **report_template**: 提供周报、月报、项目报告、性能报告模板

## 安装

```bash
npm install dsh-report-gen
```

## 配置

在 DSH 插件配置中添加：

```yaml
plugins:
  dsh-report-gen:
    enabled: true
    outputDir: reports
    template: standard  # standard | minimal | detailed
```

| 字段 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| `enabled` | boolean | `true` | 是否启用插件 |
| `outputDir` | string | `reports` | 报告输出目录 |
| `template` | enum | `standard` | 报告模板风格 |

## 工具

### report_from_json

从 JSON 数据生成报告。

**参数：**
- `data`: 任意 JSON 数据（数组或对象）
- `title`: 报告标题（默认：数据报告）

**示例：**
```json
{
  "data": [
    {"name": "Alice", "score": 95},
    {"name": "Bob", "score": 87}
  ],
  "title": "学生成绩"
}
```

**返回：**
- `markdown`: 生成的 Markdown 内容
- `stats`: 统计摘要（数值列包含 min/max/avg/sum，文本列包含 unique/top）

### report_from_csv

从 CSV 文件生成报告。

**参数：**
- `file`: CSV 文件路径
- `title`: 报告标题（默认：CSV 报告）

### report_from_markdown

将 Markdown 内容保存为文件。

**参数：**
- `content`: Markdown 文本
- `filename`: 文件名（默认：report.md）

### report_template

生成预设报告模板。

**参数：**
- `type`: 模板类型（weekly | monthly | project | performance）

## 命令

```
/report json|csv|save|template
```

## 统计摘要

对于数组类型的 JSON 数据，插件会自动计算统计信息：

- **数值列**: min, max, avg, sum
- **文本列**: unique（唯一值数量）, top（出现频率最高的 5 项）

## 开发

```bash
npm install
npm run build
npm run dev
```

## License

MIT
