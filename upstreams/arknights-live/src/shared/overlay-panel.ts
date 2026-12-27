export const PANEL_SECTIONS = [
  { key: 'tactics', title: '战术摆位', hint: '保血、叠层、平衡推荐及应用参考方案' },
  { key: 'enemy', title: '敌情与出怪', hint: '当前敌人、后续波次、属性与机制' },
  { key: 'equipment', title: '装备追踪', hint: '追踪列表及商店命中提醒' },
  { key: 'shop', title: '本轮商店', hint: '当前商店的干员与装备' },
  { key: 'stacks', title: '本回合叠层', hint: '实战叠层统计' },
  { key: 'assistance', title: '协防与血量', hint: '协防结算和队伍血量' },
  { key: 'tools', title: '布局工具', hint: '布局编辑、棋盘校准和底色调整' },
] as const;
export type PanelSection = typeof PANEL_SECTIONS[number]['key'];
export type PanelSections = Partial<Record<PanelSection, boolean>>;
export const DEFAULT_PANEL_SECTIONS: PanelSections = Object.fromEntries(PANEL_SECTIONS.map(s=>[s.key,true]));
export function normalizePanelSections(raw: unknown, base: PanelSections = DEFAULT_PANEL_SECTIONS): PanelSections {
  const out={...DEFAULT_PANEL_SECTIONS,...base};
  if(raw&&typeof raw==='object'&&!Array.isArray(raw))for(const {key}of PANEL_SECTIONS) {
    const value=(raw as Record<string,unknown>)[key];
    if(typeof value==='boolean')out[key]=value;
  }
  return out;
}
