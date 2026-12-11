const statusEl = document.getElementById("status");

navigator.mediaDevices
  .getUserMedia({ audio: true })
  .then((stream) => {
    stream.getTracks().forEach((track) => track.stop());
    statusEl.textContent = "Microphone allowed, you can close this tab";
  })
  .catch((error) => {
    statusEl.textContent = error instanceof Error ? error.message : "Could not access the microphone.";
  });
