import type {ComponentChildren} from 'preact';

export function UnifiedLivePanel({collapsed,editing,round,onCollapsed,onContentScroll,children,controls}: {
  collapsed:boolean;editing:boolean;round?:number;onCollapsed:(value:boolean)=>void;
  children:ComponentChildren;controls:ComponentChildren;
  onContentScroll?:()=>void;
}) {
  return <section class={`unified-live-panel${collapsed&&!editing?' is-collapsed':''}`} aria-label="战局助手">
    <header class="unified-live-head">
      <strong>Live · 战局助手{round?` R${round}`:''}</strong>
      <button type="button" class="ov-btn ov-btn-direct" data-direct-click="1"
        aria-expanded={!collapsed||editing} disabled={editing}
        title="展开或收起悬浮窗（F10）" onClick={()=>onCollapsed(!collapsed)}>
        {collapsed&&!editing?'展开 ▾':'收起 ▴'}
      </button>
    </header>
    {/* Keep references mounted while folded, including a pending application. */}
    <div class="unified-live-body" hidden={collapsed&&!editing} data-interactive-surface="1" onScroll={onContentScroll}>
      <div hidden={editing}>{children}</div>
      {controls}
    </div>
  </section>;
}
