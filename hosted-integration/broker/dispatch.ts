import type { Command } from '../protocol/index.js';
import { QueuedSession, SessionError } from '../session.js';
import { requiredCapability } from '../adapter/capabilities.js';

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object';
}

async function finishAction(
  session: QueuedSession,
  command: { screenshotAfter?: boolean; intent?: string },
  result: object,
) {
  return {
    ...result,
    ...(command.intent ? { intent: command.intent } : {}),
    ...(command.screenshotAfter ? { screenshot: await session.adapter.screenshot({}) } : {}),
  };
}

function commandTimeoutMs(c: Command): number {
  if (c.type === 'scrape') return ((c as { maxDuration?: number }).maxDuration ?? 120_000) + 75_000;
  if (c.type === 'scrollgif') return 900_000;
  if (c.type === 'type')
    return Math.min(120_000, (c as { text: string; delay?: number }).text.length * ((c as { delay?: number }).delay ?? 0) + 10_000);
  if (c.type === 'drag') return 30_000;
  if (c.type === 'wait' || c.type === 'navigate')
    return ((c as { timeout?: number }).timeout ?? 10_000) + 1_000;
  if (c.type === 'click') return ((c as { timeout?: number }).timeout ?? 10_000) + 1_000;
  if (c.type === 'screenshot') {
    const s = c as { fullPage?: boolean; selector?: string; waitForActive?: number };
    if (s.fullPage || s.selector) return 120_000 + (s.waitForActive ?? 0);
    if (s.waitForActive) return s.waitForActive + 5_000;
  }
  return 10_000;
}

/** Execute a session-scoped browser command against a running QueuedSession. */
export async function executeSessionCommand(s: QueuedSession, c: Command): Promise<unknown> {
  if (!('session' in c)) throw new SessionError('invalid_command', 'command is not session-scoped');
  const required = requiredCapability(c);
  if (!s.adapter.capabilities().includes(required as never))
    throw new SessionError('capability_unavailable', `capability unavailable: ${required}`);

  return s.execute(async () => {
    switch (c.type) {
      case 'navigate':
        return {
          action: 'navigated',
          requestedUrl: c.url,
          ...((await s.adapter.navigate(c.url, c.timeout)) as object | undefined),
        };
      case 'dom':
        return finishAction(
          s,
          c,
          (await s.adapter.dom({
            locator: c.locator ?? (c.selector ? { by: 'css', value: c.selector } : undefined),
            maxChars: c.maxChars,
            format: c.format,
            textChars: c.textChars,
            depth: c.depth,
            offset: c.offset,
            limit: c.limit,
            within: c.within,
            nth: c.nth,
            itemLimit: c.itemLimit,
            diff: c.diff,
          })) as object,
        );
      case 'screenshot':
        return s.adapter.screenshot({
          fullPage: c.fullPage,
          selector: c.selector,
          waitForActive: c.waitForActive,
        });
      case 'scrape':
        return s.adapter.scrape({
          url: c.url,
          timeout: c.timeout,
          maxBytes: c.maxBytes,
          maxRoutes: c.maxRoutes,
          maxDuration: c.maxDuration,
          dedicatedWindow: c.dedicatedWindow,
        });
      case 'scrollgif':
        return s.adapter.scrollgif({
          selector: c.selector,
          format: c.format,
          fps: c.fps,
          step: c.step,
          duration: c.duration,
          maxWidth: c.maxWidth,
          settleMs: c.settleMs,
          holdMs: c.holdMs,
          loop: c.loop,
          maxFrames: c.maxFrames,
          dither: c.dither,
          dedicatedWindow: c.dedicatedWindow,
          waitForActive: c.waitForActive,
        });
      case 'click': {
        const locator =
          c.locator ?? (c.selector ? { by: 'css' as const, value: c.selector } : undefined);
        const clickResult = await s.adapter.click(locator, c.within, c.nth, {
          waitNavigation: c.waitNavigation,
          timeout: c.timeout,
          button: c.button,
          double: c.double,
          modifiers: c.modifiers,
          offsetX: c.offsetX,
          offsetY: c.offsetY,
          holdMs: c.holdMs,
          x: c.x,
          y: c.y,
        });
        return finishAction(s, c, {
          action: 'clicked',
          ...(locator ? { locator } : { x: c.x, y: c.y }),
          ...(c.within ? { within: c.within } : {}),
          ...(c.nth !== undefined ? { nth: c.nth } : {}),
          ...((clickResult as object) ?? {}),
        });
      }
      case 'press': {
        const locator =
          c.locator ?? (c.selector ? { by: 'css' as const, value: c.selector } : undefined);
        await s.adapter.press(locator, c.key, c.within, c.nth);
        return finishAction(s, c, {
          action: 'pressed',
          ...(locator ? { locator } : {}),
          key: c.key,
          ...(c.within ? { within: c.within } : {}),
        });
      }
      case 'fill': {
        const locator = c.locator ?? { by: 'css' as const, value: c.selector! };
        const fillResult = (await s.adapter.fill(locator, c.text, c.within, c.nth)) as
          | { ok?: boolean; valueLength?: number; verified?: boolean }
          | string
          | undefined;
        return finishAction(s, c, {
          action: 'filled',
          locator,
          ...(c.within ? { within: c.within } : {}),
          valueLength: c.text.length,
          ...(typeof fillResult === 'object' && fillResult?.verified !== undefined
            ? { verified: fillResult.verified }
            : {}),
        });
      }
      case 'type': {
        const locator = c.locator ?? { by: 'css' as const, value: c.selector! };
        const typeResult = await s.adapter.type(locator, c.text, {
          within: c.within,
          nth: c.nth,
          delay: c.delay,
          clear: c.clear,
          submit: c.submit,
        });
        return finishAction(s, c, {
          action: 'typed',
          locator,
          characters: c.text.length,
          ...((typeResult as object) ?? {}),
        });
      }
      case 'select': {
        const locator = c.locator ?? { by: 'css' as const, value: c.selector! };
        const selectResult = await s.adapter.select(locator, {
          value: c.value,
          optionText: c.optionText,
          values: c.values,
          within: c.within,
          nth: c.nth,
        });
        return finishAction(s, c, {
          action: 'selected',
          locator,
          ...(isObj(selectResult) ? selectResult : {}),
        });
      }
      case 'scroll':
        return finishAction(s, c, (await s.adapter.scroll(c)) as object);
      case 'bounds':
        return s.adapter.bounds(c.locator, c.within, c.nth);
      case 'highlight':
        return s.adapter.highlight(c.locator, c.within, c.nth, c.duration);
      case 'drag':
        return finishAction(s, c, {
          action: 'dragged',
          ...((await s.adapter.drag(c.from, {
            to: c.to,
            fromNth: c.fromNth,
            toNth: c.toNth,
            toX: c.toX,
            toY: c.toY,
          })) as object),
        });
      case 'activate':
        return s.adapter.activate();
      case 'device':
        return s.adapter.device({
          width: c.width,
          height: c.height,
          mobile: c.mobile,
          clear: c.clear,
        });
      case 'wait': {
        const waitResult = await s.adapter.wait({
          ...c,
          locator:
            c.locator ??
            (c.selector
              ? { by: 'css', value: c.selector }
              : c.text
                ? { by: 'text', value: c.text }
                : undefined),
        });
        if (
          !waitResult ||
          typeof waitResult !== 'object' ||
          (waitResult as { action?: string }).action !== 'matched'
        )
          throw new SessionError('timeout', 'wait condition was not met', waitResult);
        return waitResult;
      }
      case 'evaluate':
        return s.adapter.evaluate(c.expression);
      default:
        throw new SessionError('invalid_command', `unsupported session command`);
    }
  }, commandTimeoutMs(c));
}
