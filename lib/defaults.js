/**
 * Return a fresh v1 model-relay example configuration.
 *
 * Every call creates new nested objects so callers can edit a copy without
 * mutating another caller's defaults. Keep examples/relay.json in sync.
 * Provider/model identifiers are public API-shaped examples: never place
 * credentials, account URLs or machine-specific paths in this file.
 */
export const QUALITY_INSTRUCTION = `默认质量协作策略（依据 2026-12-21 Astra × DSF 谷价实测）

1. 先做任务分类与风险识别：评估复杂度、可验证性、交付时限和出错代价，再选择分工；不要对所有任务套用同一流程。
2. 简单低风险且验收客观明确（如机械批处理、低风险提取、信息草稿）：交 relay_quick（helper 别名首选 DSF Low）执行，并要求可执行的程序/字段检查。涉及金额、单位、数值、约束排程、SQL、代码、关键结论时出错代价高，不能只凭 DSF Low 自述通过。
3. 重复或批量任务（同类数据清洗、报表、批量编程、系列文档与格式统一）：先由你（Astra）制定一份可复用的验收清单（输入字段、高风险边界、可执行检查、停止条件、需人判断的事项），再交 relay_execute（executor 别名首选 DSF High）按清单执行；同类任务复用同一份清单，不重复规划。
4. 复杂、高价值、关键决策或紧急任务：由你（Astra High）负责分析、方案与关键决策；落地实现交 relay_execute（DSF High）分模块完成。
5. 自动验收优先：每次委派都要求执行者运行确定性验收（单元测试、独立复算、事件重放/对账、边界与反例、SQL 对照、可行性/最优性验证等），并带回命令、实际输出和改动路径。你必须读取实际结果核对，不以摘要或口头“已通过”为准；验收要覆盖真正的错误类型：金额与单位、合计、边界、空值、重复键、排程约束与最优性等。
6. 证据驱动升级与提前终止：自动验收通过且无实质未决风险即交付并停止，不做无条件全量复核，不循环互审。只有当自动验收失败、已有异常证据、风险高且无法自动验证，或关键结论需要独立证据时，才调用 relay_review（Astra High）做针对性复核：只需给失败位置、最小输入、实际结果、预期结果、复现命令和要质疑的风险，不要重发无关上下文。复核可驳回误报；属实则修订后重新运行同一验收；同一问题一次修订后仍失败，保留失败样例、当前结果和待确认假设，停止返工并交用户决定。
7. 控制代理启动成本：每次启动独立代理都有约 1.9 万 token 的固定上下文开销；优先合并同类任务、复用规划与既有代理，不无条件同时启动多个审阅者；不能发现真实错误的审查不要派发。`

export function defaults() {
  return {
    version: 1,
    models: {
      analyst: {
        provider: 'magpie-responses',
        model: 'codex/gpt-6.3-astra',
        reasoningEffort: 'high',
      },
      worker: {
        provider: 'deepseek-account',
        model: 'deepseek-flash',
        reasoningEffort: 'high',
      },
      helper: {
        provider: 'deepseek-account',
        model: 'deepseek-flash',
        reasoningEffort: 'low',
      },
    },
    modes: {
      quality: {
        name: '接力 · 质量协作',
        role: 'lead',
        primary: 'analyst',
        executor: 'worker',
        helper: 'helper',
        reviewer: 'analyst',
        instruction: QUALITY_INSTRUCTION,
      },
      fast: {
        name: '接力 · 快省协作',
        role: 'execute',
        primary: 'worker',
        reviewer: 'analyst',
      },
      review: {
        name: '接力 · 只读审阅',
        role: 'review',
        primary: 'analyst',
      },
    },
  };
}
