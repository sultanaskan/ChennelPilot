const YOUTUBE_HOME = "https://www.youtube.com/";
const YOUTUBE_URL = /^https:\/\/www\.youtube\.com\//i;

async function waitForTab(tabId, timeoutMs = 20_000) {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (tab?.status === "complete") return;

  await new Promise(resolve => {
    let timer;
    const finish = () => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      resolve();
    };
    const onUpdated = (updatedTabId, changeInfo) => {
      if (updatedTabId === tabId && changeInfo.status === "complete") finish();
    };

    timer = setTimeout(finish, timeoutMs);
    chrome.tabs.onUpdated.addListener(onUpdated);
  });
}

async function getOrOpenYouTubeTab() {
  const tabs = await chrome.tabs.query({});
  const youtubeTabs = tabs.filter(tab => YOUTUBE_URL.test(tab.url || ""));
  const tab = youtubeTabs.find(item => item.active) || youtubeTabs[0];

  if (!tab) {
    const created = await chrome.tabs.create({ url: YOUTUBE_HOME, active: true });
    await waitForTab(created.id);
    return created;
  }

  await chrome.tabs.update(tab.id, { active: true });
  return tab;
}

async function startPlayback(message) {
  const tab = await getOrOpenYouTubeTab();
  const settings = {
    channel: message.channel,
    intervalSeconds: message.intervalSeconds,
    volumePercent: message.volumePercent ?? 1,
    engagement: message.engagement || {
      enableLike: true,
      enableSubscribe: true,
      minWatchSeconds: 30,
      maxWatchSeconds: 90,
      confirmationRequired: true,
    },
  };

  // Store settings before navigation so the content script can consume them on load.
  await chrome.storage.local.set({ cpPendingStart: settings });
  await chrome.tabs.update(tab.id, { url: YOUTUBE_HOME, active: true });
  return { ok: true };
}

async function sendControl(message) {
  const tabs = await chrome.tabs.query({ url: "https://www.youtube.com/*" });
  const tab = tabs.find(item => item.active) || tabs[0];
  if (!tab) return { ok: false, error: "No YouTube tab is open." };

  await chrome.tabs.sendMessage(tab.id, {
    type: "CONTROL",
    action: message.action,
    volumePercent: message.volumePercent,
  });
  return { ok: true };
}

chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  if (message?.target !== "background") return false;

  const task = message.type === "START"
    ? startPlayback(message)
    : message.type === "CONTROL"
      ? sendControl(message)
      : Promise.resolve({ ok: false, error: "Unknown command." });

  task.then(reply).catch(error => reply({
    ok: false,
    error: error?.message || "The command could not be completed.",
  }));
  return true;
});
