import type { Capability } from '../protocol/index.js';

/** Full capability set advertised by the Chromium extension adapter. */
export const EXTENSION_CAPABILITIES = [
  'navigate',
  'dom',
  'click',
  'fill',
  'type',
  'select',
  'scroll',
  'bounds',
  'highlight',
  'drag',
  'activate',
  'wait',
  'evaluate',
  'press',
  'screenshot.viewport',
  'screenshot.fullPage',
  'screenshot.element',
  'scrape.snapshot',
  'device.emulation',
  'scrollgif.record',
] as const satisfies readonly Capability[];

export type ExtensionCapability = (typeof EXTENSION_CAPABILITIES)[number];

export function requiredCapability(command: {
  type: string;
  fullPage?: boolean;
  selector?: string;
}): string {
  if (command.type === 'scrape') return 'scrape.snapshot';
  if (command.type === 'device') return 'device.emulation';
  if (command.type === 'scrollgif') return 'scrollgif.record';
  if (command.type === 'screenshot') {
    if (command.fullPage) return 'screenshot.fullPage';
    if (command.selector) return 'screenshot.element';
    return 'screenshot.viewport';
  }
  return command.type;
}
