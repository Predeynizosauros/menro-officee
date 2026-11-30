// core/camera.js - opens the device camera in a full-screen box and returns the picture taken.
// Returns a picture (Blob), or null if the person cancelled. Works on https sites and on localhost.
export async function takePhoto() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia)
    throw new Error("This browser cannot open the camera here. Use the file button instead.");
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
  } catch (e) {
    throw new Error(e.name === "NotAllowedError" ? "The camera is blocked. Allow the camera for this website in the browser, then try again." : "No camera could be opened on this device.");
  }
  return new Promise(resolve => {
    const ov = document.createElement("div");
    ov.className = "cam";
    ov.innerHTML = `<video autoplay playsinline muted></video><canvas hidden></canvas>
      <div class="cam-bar"><button type="button" class="btn alt" data-x="cancel">Cancel</button>
        <button type="button" class="btn" data-x="snap">Take photo</button>
        <button type="button" class="btn alt" data-x="retake" hidden>Retake</button>
        <button type="button" class="btn" data-x="use" hidden>Use this photo</button></div>`;
    document.body.appendChild(ov);
    const v = ov.querySelector("video"), c = ov.querySelector("canvas"), b = x => ov.querySelector('[data-x="' + x + '"]');
    v.srcObject = stream;
    let blob = null;
    const end = result => { document.removeEventListener("keydown", onKey); stream.getTracks().forEach(t => t.stop()); ov.remove(); resolve(result); };
    const onKey = e => { if (e.key === "Escape") end(null); };
    document.addEventListener("keydown", onKey);
    const show = snapped => { v.hidden = snapped; c.hidden = !snapped; b("snap").hidden = snapped; b("retake").hidden = !snapped; b("use").hidden = !snapped; };
    ov.onclick = e => {
      const btn = e.target.closest("[data-x]"); if (!btn) return;
      const x = btn.dataset.x;
      if (x === "cancel") end(null);
      else if (x === "snap") {
        if (!v.videoWidth) return;                                 // the camera is still starting
        c.width = v.videoWidth; c.height = v.videoHeight;
        c.getContext("2d").drawImage(v, 0, 0);
        c.toBlob(bl => { blob = bl; show(true); }, "image/jpeg", 0.9);
      } else if (x === "retake") { blob = null; show(false); }
      else if (x === "use") end(blob);
    };
  });
}