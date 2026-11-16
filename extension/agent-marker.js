// Marks the paired control tab as agent-controlled, outside the page itself:
// a toolbar badge plus a tab group. Everything is best-effort and feature
// detected (chrome.tabGroups is Chromium-only and absent for popup/app
// windows), so a failure here must never affect command handling.

const BADGE_TEXT = 'AI';
const BADGE_COLOR = '#d93025';
const GROUP_TITLE = '🤖 Agent';
const GROUP_COLOR = 'red';
const STORAGE_KEY = 'agentMarker';

async function remembered(api) {
  try {
    return (await api.storage.session.get(STORAGE_KEY))[STORAGE_KEY] ?? null;
  } catch {
    return null;
  }
}

async function remember(api, value) {
  try {
    if (value) await api.storage.session.set({ [STORAGE_KEY]: value });
    else await api.storage.session.remove(STORAGE_KEY);
  } catch {}
}

export async function markControlled(tabId, api = chrome) {
  if (!Number.isInteger(tabId)) return;
  try {
    await api.action.setBadgeText({ tabId, text: BADGE_TEXT });
    await api.action.setBadgeBackgroundColor({ tabId, color: BADGE_COLOR });
  } catch {}

  if (!api.tabGroups || !api.tabs?.group) return;
  try {
    const tab = await api.tabs.get(tabId);
    const none = api.tabGroups.TAB_GROUP_ID_NONE ?? -1;
    // Never pull the tab out of a group the user made.
    if (tab.groupId !== undefined && tab.groupId !== none) return;
    const groupId = await api.tabs.group({ tabIds: [tabId] });
    await api.tabGroups.update(groupId, { title: GROUP_TITLE, color: GROUP_COLOR, collapsed: false });
    await remember(api, { tabId, groupId });
  } catch {}
}

export async function clearControlled(tabId, api = chrome) {
  if (!Number.isInteger(tabId)) return;
  try {
    await api.action.setBadgeText({ tabId, text: '' });
  } catch {}

  const created = await remembered(api);
  if (!created || created.tabId !== tabId) return;
  await remember(api, null);
  try {
    // Only undo a group this module created for this tab.
    const tab = await api.tabs.get(tabId);
    if (tab.groupId === created.groupId) await api.tabs.ungroup([tabId]);
  } catch {}
}
