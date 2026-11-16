import { describe, expect, test } from 'bun:test';
import { clearControlled, markControlled } from '../extension/agent-marker.js';

function fakeChrome(opts: { groups?: boolean; groupId?: number } = {}) {
  const calls: string[] = [];
  const store: Record<string, unknown> = {};
  let groupId = opts.groupId ?? -1;
  const api: any = {
    action: {
      setBadgeText: async ({ text }: any) => void calls.push(`badge:${text}`),
      setBadgeBackgroundColor: async () => {},
    },
    storage: {
      session: {
        get: async (key: string) => ({ [key]: store[key] }),
        set: async (v: any) => void Object.assign(store, v),
        remove: async (key: string) => void delete store[key],
      },
    },
    tabs: {
      get: async () => ({ groupId }),
      group: async () => ((groupId = 77), calls.push('group'), 77),
      ungroup: async () => ((groupId = -1), void calls.push('ungroup')),
    },
  };
  if (opts.groups !== false)
    api.tabGroups = { TAB_GROUP_ID_NONE: -1, update: async () => void calls.push('update') };
  return { api, calls };
}

describe('agent marker', () => {
  test('sets the badge and groups the tab, then undoes both', async () => {
    const { api, calls } = fakeChrome();
    await markControlled(5, api);
    expect(calls).toEqual(['badge:AI', 'group', 'update']);
    await clearControlled(5, api);
    expect(calls.slice(3)).toEqual(['badge:', 'ungroup']);
  });

  test("never moves a tab out of the user's own group, and never ungroups it", async () => {
    const { api, calls } = fakeChrome({ groupId: 12 });
    await markControlled(5, api);
    expect(calls).toEqual(['badge:AI']);
    await clearControlled(5, api);
    expect(calls).toEqual(['badge:AI', 'badge:']);
  });

  test('falls back to the badge when tab groups are unsupported', async () => {
    const { api, calls } = fakeChrome({ groups: false });
    await markControlled(5, api);
    await clearControlled(5, api);
    expect(calls).toEqual(['badge:AI', 'badge:']);
  });

  test('swallows API failures', async () => {
    const api: any = { action: { setBadgeText: async () => { throw new Error('x'); } } };
    await markControlled(5, api);
    await clearControlled(5, api);
  });
});
