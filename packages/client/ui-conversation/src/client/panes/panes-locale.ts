/** Conversation pane deck copy: the window bar, side-chat actions, and the project graph. */

/** Dictionary namespace owned by the pane deck. */
export const PANES_NS = 'conversation.panes'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Pane deck chrome, side actions, and project graph copy. */
    'conversation.panes': keyof typeof zh
  }
}

/** Simplified Chinese dictionary (the key-set source of truth). */
export const zh = {
  'bar.primary': '主窗格',
  'bar.side': '侧窗格',
  'bar.noSession': '未打开会话',
  'bar.pathUnavailable': '会话路径未知',
  'bar.copyPath': '复制路径',
  'bar.copied': '已复制',
  'bar.newSide': '新建侧边会话',
  'bar.newSideHint': '派生一个继承上下文的侧边会话；从侧窗格发起时它会移到左侧主窗格',
  'bar.graph': '项目图谱',
  'bar.graphHint': '查看本项目会话的正向与反向关联',
  'bar.count': '{count} 个窗格',
  'bar.closeAll': '关闭侧窗',
  'bar.resize': '拖动调整两窗格宽度',
  'bar.preparing': '正在准备侧边会话…',
  'action.side': '侧边会话',
  'action.sideHint': '派生一个继承上下文的侧边会话',
  'action.close': '关闭侧窗格',
  'graph.title': '项目关联',
  'graph.subtitle': '{project} · {count} 个会话',
  'graph.empty': '这个项目还没有可关联的会话',
  'graph.noProject': '当前会话没有工作目录，无法构建项目图谱',
  'graph.legend.forward': '正向 · 派生会话继承当前上下文',
  'graph.legend.backward': '反向 · 当前会话的来源',
  'graph.forward': '正向关联',
  'graph.backward': '反向关联',
  'graph.forwardHint': '从当前会话派生、继承其上下文的会话',
  'graph.backwardHint': '当前会话由这些会话派生而来',
  'graph.none': '暂无',
  'graph.open': '在侧窗格打开',
  'graph.close': '关闭图谱',
  'graph.link': '上下文继承',
  'graph.derived': '派生',
  'graph.depth': '距源头 {depth} 层',
  'bar.retry': '重试',
  'bar.error': '侧边会话创建失败：{message}',
} as const

/** English dictionary. */
export const en = {
  'bar.primary': 'Main pane',
  'bar.side': 'Side pane',
  'bar.noSession': 'No conversation open',
  'bar.pathUnavailable': 'Session path unavailable',
  'bar.copyPath': 'Copy path',
  'bar.copied': 'Copied',
  'bar.newSide': 'New side chat',
  'bar.newSideHint': 'Derive a side chat; starting from a side pane moves it to the left main pane',
  'bar.graph': 'Project graph',
  'bar.graphHint': 'See forward and backward links of this project',
  'bar.count': '{count} panes',
  'bar.closeAll': 'Close side',
  'bar.resize': 'Drag to resize the panes',
  'bar.preparing': 'Preparing side chat…',
  'action.side': 'Side chat',
  'action.sideHint': 'Derive a side chat that inherits this context',
  'action.close': 'Close side pane',
  'graph.title': 'Project links',
  'graph.subtitle': '{project} · {count} conversations',
  'graph.empty': 'This project has no conversations to link yet',
  'graph.noProject': 'This conversation has no working directory, so there is no project graph',
  'graph.legend.forward': 'Forward · derived conversation inherits this context',
  'graph.legend.backward': 'Backward · where this conversation came from',
  'graph.forward': 'Forward links',
  'graph.backward': 'Backward links',
  'graph.forwardHint': 'Conversations derived from this one, inheriting its context',
  'graph.backwardHint': 'Conversations this one was derived from',
  'graph.none': 'None',
  'graph.open': 'Open in side pane',
  'graph.close': 'Close graph',
  'graph.link': 'Context inheritance',
  'graph.derived': 'Derived',
  'graph.depth': '{depth} levels from the origin',
  'bar.retry': 'Retry',
  'bar.error': 'Side chat could not be created: {message}',
} as const satisfies Record<keyof typeof zh, string>
