/** 只清理由安装器写入的完整块；手工禁用和未知格式必须保留。 */
export const PREVIEW_BLOCK = '# Workbench Mac Preview execution boundary\n- id: agent-loop\n  disabled: true\n'
/** @param {string} text */
export function removeOwnedPreviewBlock(text) {
  return text.replace(/^# Workbench Mac Preview execution boundary\r?\n- id: agent-loop\r?\n  disabled: true\r?\n(?=\S|\r?\n|$)/gm, '')
}
