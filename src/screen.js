// Everything about pictures of the screen: taking one, comparing two, shrinking for the model.

import { BLOCK_SIZE, FRAME_SIZE, JPEG_QUALITY, MAX_SCREENSHOT_WIDTH } from "./config.js";

// A picture (data URL) of the tab the child is looking at: the active tab of the browser
// window they last used. The panel can do this itself; no background script is needed.
export async function captureScreen() {
  const browserWindow = await chrome.windows.getLastFocused({ populate: true, windowTypes: ["normal"] });
  const tab = browserWindow?.tabs?.find((candidate) => candidate.active);
  if (!tab?.id || tab.windowId === undefined) {
    throw new Error("No active tab is available to capture.");
  }
  const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "jpeg", quality: 80 });
  if (!dataUrl) {
    throw new Error("The browser did not return an image.");
  }
  return dataUrl;
}

// A tiny grayscale copy of the screen, used only to tell whether something changed.
export async function toFrame(dataUrl) {
  const image = await loadImage(dataUrl);
  const canvas = document.createElement("canvas");
  canvas.width = FRAME_SIZE;
  canvas.height = FRAME_SIZE;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(image, 0, 0, FRAME_SIZE, FRAME_SIZE);
  const { data } = context.getImageData(0, 0, FRAME_SIZE, FRAME_SIZE);
  const gray = new Uint8Array(FRAME_SIZE * FRAME_SIZE);
  for (let pixel = 0, index = 0; index < data.length; index += 4, pixel += 1) {
    gray[pixel] = Math.round(data[index] * 0.299 + data[index + 1] * 0.587 + data[index + 2] * 0.114);
  }
  return gray;
}

// Compares two frames block by block.
//   meanDiff     average pixel difference over the whole screen (0-255)
//   changedShare share of blocks (0-1) whose own average moved by at least `blockDiff`
// A change in many blocks means a new task or page; a change in a few means a cursor or a blink.
export function compareFrames(previous, next, blockDiff) {
  const blocksPerRow = FRAME_SIZE / BLOCK_SIZE;
  const blockSums = new Array(blocksPerRow * blocksPerRow).fill(0);
  let total = 0;
  for (let y = 0; y < FRAME_SIZE; y += 1) {
    for (let x = 0; x < FRAME_SIZE; x += 1) {
      const difference = Math.abs(previous[y * FRAME_SIZE + x] - next[y * FRAME_SIZE + x]);
      total += difference;
      blockSums[Math.floor(y / BLOCK_SIZE) * blocksPerRow + Math.floor(x / BLOCK_SIZE)] += difference;
    }
  }
  const pixelsPerBlock = BLOCK_SIZE * BLOCK_SIZE;
  const changedBlocks = blockSums.filter((sum) => sum / pixelsPerBlock >= blockDiff).length;
  return { meanDiff: total / next.length, changedShare: changedBlocks / blockSums.length };
}

// A smaller JPEG for the model: faster to upload, cheaper, still readable.
export async function shrinkForModel(dataUrl) {
  const image = await loadImage(dataUrl);
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (!width || !height) {
    throw new Error("The screenshot was not an image.");
  }
  const targetWidth = Math.min(width, MAX_SCREENSHOT_WIDTH);
  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = Math.max(1, Math.round(height * (targetWidth / width)));
  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", JPEG_QUALITY);
}

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not read the screenshot."));
    image.src = dataUrl;
  });
}
