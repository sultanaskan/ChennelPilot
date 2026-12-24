const byId = id => document.getElementById(id);
const STORAGE_KEYS = [
  "cpStatus", "cpMessage", "cpScanPasses", "cpPlayed", "cpRemaining",
  "cpIntervalSeconds", "cpTarget", "cpVolumePercent",
];

function showMessage(message) {
  byId("message").textContent = message;
}

function render(state = {}) {
  const status = state.cpStatus || "Idle";
  const statusElement = byId("status");
  statusElement.className = status.toLowerCase().includes("run")
    ? "running"
    : status.toLowerCase().includes("paus") ? "paused" : "";
  statusElement.replaceChildren(document.createElement("i"), document.createTextNode(status));

  showMessage(state.cpMessage || "Enter a channel to begin.");
  byId("scans").textContent = state.cpScanPasses || 0;
  byId("plays").textContent = state.cpPlayed || 0;
  byId("remaining").textContent = state.cpRemaining || "—";

  if (state.cpIntervalSeconds) byId("interval").value = state.cpIntervalSeconds;
  if (state.cpVolumePercent !== undefined) {
    byId("volume").value = state.cpVolumePercent;
  }
  if (state.cpTarget && !byId("channel").value) byId("channel").value = state.cpTarget;

}

async function refresh() {
  render(await chrome.storage.local.get(STORAGE_KEYS));
}

async function sendControl(action, volumePercent) {
  try {
    const response = await chrome.runtime.sendMessage({
      target: "background",
      type: "CONTROL",
      action,
      volumePercent,
    });
    if (response?.ok === false) showMessage(response.error);
  } catch (error) {
    showMessage(error.message);
  }
}

function numberInRange(element, min, max, fallback) {
  const value = Number(element.value);
  return Math.max(min, Math.min(max, value || fallback));
}

async function start() {
  const channel = byId("channel").value.trim();
  if (!channel) {
    showMessage("Please enter at least one channel handle or URL.");
    return;
  }
  const targets = channel.split(/[\n,;]+/).map(value => value.trim()).filter(Boolean);
  if (targets.length > 10) {
    showMessage("Please enter no more than 10 channels.");
    return;
  }

  const button = byId("start");
  const intervalSeconds = numberInRange(byId("interval"), 5, 300, 15);
  const volumePercent = numberInRange(byId("volume"), 0.1, 100, 1);
  byId("interval").value = intervalSeconds;
  byId("volume").value = volumePercent;

  button.disabled = true;
  showMessage("Preparing YouTube…");
  try {
    const response = await chrome.runtime.sendMessage({
      target: "background",
      type: "START",
      channel,
      intervalSeconds,
      volumePercent,
      engagement: {
        enableLike: false,
        enableSubscribe: false,
        confirmationRequired: true,
      },
    });
    if (response?.ok === false) showMessage(response.error);
  } catch (error) {
    showMessage(error.message);
  } finally {
    button.disabled = false;
  }
}

byId("start").addEventListener("click", start);
byId("pause").addEventListener("click", () => sendControl("PAUSE"));
byId("resume").addEventListener("click", () => sendControl("RESUME"));
byId("stop").addEventListener("click", () => sendControl("STOP"));
byId("volume").addEventListener("change", () => {
  const volumePercent = numberInRange(byId("volume"), 0.1, 100, 1);
  byId("volume").value = volumePercent;
  sendControl("SET_VOLUME", volumePercent);
});

chrome.storage.onChanged.addListener(refresh);
refresh();
