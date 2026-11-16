/** Hosted / multi-tenant protocol additions (v1 wire format stays compatible). */

export interface HostedControllerClaims {
  userId: string;
  projectId?: string;
  /** OpenCode / platform session id — one control tab binds to this. */
  sessionId: string;
  exp?: number;
}

export type McpBrowserToolName =
  | 'browser_status'
  | 'browser_pair'
  | 'browser_close'
  | 'browser_navigate'
  | 'browser_dom'
  | 'browser_wait'
  | 'browser_evaluate'
  | 'browser_bounds'
  | 'browser_highlight'
  | 'browser_click'
  | 'browser_fill'
  | 'browser_type'
  | 'browser_press'
  | 'browser_select'
  | 'browser_scroll'
  | 'browser_drag'
  | 'browser_activate'
  | 'browser_screenshot'
  | 'browser_scrollgif'
  | 'browser_scrape'
  | 'browser_device';

/** Maps MCP tool name → protocol command type. */
export const MCP_TOOL_TO_COMMAND: Record<McpBrowserToolName, string> = {
  browser_status: 'status',
  browser_pair: 'extension_pair',
  browser_close: 'close',
  browser_navigate: 'navigate',
  browser_dom: 'dom',
  browser_wait: 'wait',
  browser_evaluate: 'evaluate',
  browser_bounds: 'bounds',
  browser_highlight: 'highlight',
  browser_click: 'click',
  browser_fill: 'fill',
  browser_type: 'type',
  browser_press: 'press',
  browser_select: 'select',
  browser_scroll: 'scroll',
  browser_drag: 'drag',
  browser_activate: 'activate',
  browser_screenshot: 'screenshot',
  browser_scrollgif: 'scrollgif',
  browser_scrape: 'scrape',
  browser_device: 'device',
};

export const MCP_BROWSER_TOOLS = Object.keys(MCP_TOOL_TO_COMMAND) as McpBrowserToolName[];
