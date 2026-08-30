import { defineComponent, PropType, ref } from 'vue';

export interface ReportGenConfig {
  enabled: boolean;
  outputDir: string;
  template: 'standard' | 'minimal' | 'detailed';
}

export default defineComponent({
  name: 'ReportGenSettings',
  props: {
    config: {
      type: Object as PropType<ReportGenConfig>,
      required: true,
    },
  },
  emits: ['update:config'],
  setup(props, { emit }) {
    const enabled = ref(props.config.enabled);
    const outputDir = ref(props.config.outputDir);
    const template = ref(props.config.template);

    const templates = [
      { value: 'standard', label: '标准' },
      { value: 'minimal', label: '简洁' },
      { value: 'detailed', label: '详细' },
    ];

    function update(key: keyof ReportGenConfig, value: any) {
      emit('update:config', { ...props.config, [key]: value });
    }

    return () => (
      <div class="dsh-report-gen-settings">
        <div class="setting-item">
          <label>启用</label>
          <input
            type="checkbox"
            checked={enabled.value}
            onChange={(e) => {
              enabled.value = (e.target as HTMLInputElement).checked;
              update('enabled', enabled.value);
            }}
          />
        </div>

        <div class="setting-item">
          <label>输出目录</label>
          <input
            type="text"
            value={outputDir.value}
            placeholder="reports"
            onInput={(e) => {
              outputDir.value = (e.target as HTMLInputElement).value;
              update('outputDir', outputDir.value);
            }}
          />
        </div>

        <div class="setting-item">
          <label>报告模板</label>
          <select
            value={template.value}
            onChange={(e) => {
              template.value = (e.target as HTMLSelectElement).value as any;
              update('template', template.value);
            }}
          >
            {templates.map((t) => (
              <option value={t.value}>{t.label}</option>
            ))}
          </select>
        </div>
      </div>
    );
  },
});
