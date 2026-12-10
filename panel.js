const captureButton = document.getElementById("capture");
const errorEl = document.getElementById("error");
const screenshot = document.getElementById("screenshot");

captureButton.addEventListener("click", async () => {
  errorEl.hidden = true;
  errorEl.textContent = "";
  captureButton.disabled = true;

  try {
    const response = await chrome.runtime.sendMessage({ type: "capture-screen" });
    if (!response?.ok || typeof response.dataUrl !== "string") {
      throw new Error(response?.error || "Could not capture the screen.");
    }

    screenshot.src = response.dataUrl;
    screenshot.hidden = false;
  } catch (error) {
    screenshot.hidden = true;
    screenshot.removeAttribute("src");
    errorEl.textContent = error instanceof Error ? error.message : "Could not capture the screen.";
    errorEl.hidden = false;
  } finally {
    captureButton.disabled = false;
  }
});
