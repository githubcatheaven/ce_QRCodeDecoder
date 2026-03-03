/* ── Guard against double-injection ────────────────────── */
if (window._qrDecoderLoaded) {
  // Already loaded — do nothing (background may re-inject)
} else {
  window._qrDecoderLoaded = true;
  init();
}

function init() {

/* ── Toast ─────────────────────────────────────────────── */

function showToast(message, success = true) {
  const existing = document.querySelector(".qr-decoder-toast");
  if (existing) existing.remove();

  const toast = document.createElement("div");
  toast.className = `qr-decoder-toast ${success ? "qr-toast-success" : "qr-toast-error"}`;
  toast.textContent = message;
  document.body.appendChild(toast);

  requestAnimationFrame(() => toast.classList.add("qr-toast-visible"));

  setTimeout(() => {
    toast.classList.remove("qr-toast-visible");
    toast.addEventListener("transitionend", () => toast.remove());
  }, 3000);
}

/* ── Area Selection Overlay ───────────────────────────── */

function startSelection() {
  if (document.getElementById("qr-select-overlay")) return;

  const overlay = document.createElement("div");
  overlay.id = "qr-select-overlay";
  document.body.appendChild(overlay);

  const hint = document.createElement("div");
  hint.id = "qr-select-hint";
  hint.textContent = "Drag to select the QR code area \u00B7 Press Esc to cancel";
  overlay.appendChild(hint);

  const box = document.createElement("div");
  box.id = "qr-select-box";
  overlay.appendChild(box);

  let startX, startY, dragging = false;

  function cleanup() {
    overlay.remove();
  }

  overlay.addEventListener("mousedown", (e) => {
    e.preventDefault();
    startX = e.clientX;
    startY = e.clientY;
    dragging = true;
    box.style.left = startX + "px";
    box.style.top = startY + "px";
    box.style.width = "0";
    box.style.height = "0";
    box.style.display = "block";
  });

  overlay.addEventListener("mousemove", (e) => {
    if (!dragging) return;
    const x = Math.min(e.clientX, startX);
    const y = Math.min(e.clientY, startY);
    const w = Math.abs(e.clientX - startX);
    const h = Math.abs(e.clientY - startY);
    box.style.left = x + "px";
    box.style.top = y + "px";
    box.style.width = w + "px";
    box.style.height = h + "px";
  });

  overlay.addEventListener("mouseup", (e) => {
    if (!dragging) return;
    dragging = false;

    const rect = {
      x: Math.min(e.clientX, startX),
      y: Math.min(e.clientY, startY),
      w: Math.abs(e.clientX - startX),
      h: Math.abs(e.clientY - startY),
    };

    cleanup();

    if (rect.w < 10 || rect.h < 10) {
      showToast("Selection too small. Please drag a larger area.", false);
      return;
    }

    // Wait two animation frames for the overlay to fully repaint away
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        decodeSelectedArea(rect);
      });
    });
  });

  document.addEventListener("keydown", function onEsc(e) {
    if (e.key === "Escape") {
      cleanup();
      document.removeEventListener("keydown", onEsc);
    }
  });
}

/* ── Robust QR Decoding Pipeline ──────────────────────── */

async function decodeSelectedArea(rect) {
  try {
    showToast("Decoding...", true);

    const resp = await chrome.runtime.sendMessage({ action: "capture-tab" });

    if (resp.error) {
      showToast("Capture failed: " + resp.error, false);
      return;
    }
    if (!resp.dataUrl) {
      showToast("Failed to capture screen.", false);
      return;
    }

    const img = await loadImage(resp.dataUrl);
    const dpr = window.devicePixelRatio || 1;

    const cropCanvas = document.createElement("canvas");
    cropCanvas.width = Math.round(rect.w * dpr);
    cropCanvas.height = Math.round(rect.h * dpr);
    const cropCtx = cropCanvas.getContext("2d");
    cropCtx.drawImage(
      img,
      Math.round(rect.x * dpr), Math.round(rect.y * dpr),
      cropCanvas.width, cropCanvas.height,
      0, 0, cropCanvas.width, cropCanvas.height,
    );

    const imageData = cropCtx.getImageData(0, 0, cropCanvas.width, cropCanvas.height);
    const result = robustDecode(imageData);

    if (!result) {
      showToast("No QR code found in the selected area.", false);
      return;
    }

    await navigator.clipboard.writeText(result);
    showToast("Copied: " + result);
  } catch (err) {
    console.error("QR Decode error:", err);
    showToast("Decode failed: " + err.message, false);
  }
}

/**
 * Try multiple decoding strategies to handle colored / low-contrast QR codes.
 */
function robustDecode(imageData) {
  const { data, width, height } = imageData;

  // Strategy 1: direct decode on raw pixels
  const raw = jsQR(data, width, height, { inversionAttempts: "attemptBoth" });
  if (raw) return raw.data;

  // Strategy 2: per-channel preprocessing
  // For colored QR codes (e.g. orange on white), one RGB channel will have
  // maximum contrast between the QR modules and the background.
  const channels = [2, 1, 0]; // B, G, R — blue first (best for warm-colored QR codes)
  const binThresholds = [50, 80, 110, 140, 170];

  for (const chIdx of channels) {
    for (const binT of binThresholds) {
      const processed = preprocessForDecode(data, width, height, chIdx, binT);
      if (!processed) continue;
      const code = jsQR(processed.data, processed.width, processed.height, {
        inversionAttempts: "attemptBoth",
      });
      if (code) return code.data;
    }
  }

  // Strategy 3: luminance-based
  for (const binT of binThresholds) {
    const processed = preprocessForDecode(data, width, height, -1, binT);
    if (!processed) continue;
    const code = jsQR(processed.data, processed.width, processed.height, {
      inversionAttempts: "attemptBoth",
    });
    if (code) return code.data;
  }

  return null;
}

/**
 * Preprocess image for QR decoding:
 *   1. Binarize using a single color channel or luminance
 *   2. Auto-crop to QR data bounds (using a HIGH threshold to find white modules)
 *   3. Upscale small images
 *   4. Add white quiet zone padding
 *
 * channelIdx: 0=R, 1=G, 2=B, -1=luminance
 */
function preprocessForDecode(srcData, srcW, srcH, channelIdx, binThreshold) {
  // Extract channel values
  const vals = new Float32Array(srcW * srcH);
  for (let i = 0; i < srcData.length; i += 4) {
    const p = i / 4;
    if (channelIdx >= 0) {
      vals[p] = srcData[i + channelIdx];
    } else {
      vals[p] = srcData[i] * 0.299 + srcData[i + 1] * 0.587 + srcData[i + 2] * 0.114;
    }
  }

  // Find min/max to compute a high threshold for boundary detection
  let minV = 255, maxV = 0;
  for (let i = 0; i < vals.length; i++) {
    if (vals[i] < minV) minV = vals[i];
    if (vals[i] > maxV) maxV = vals[i];
  }
  const range = maxV - minV;
  if (range < 30) return null; // not enough contrast

  // Boundary detection: use top 25% of value range to find "white" modules
  const boundThreshold = minV + range * 0.75;

  let top = srcH, bottom = 0, left = srcW, right = 0;
  for (let y = 0; y < srcH; y++) {
    for (let x = 0; x < srcW; x++) {
      if (vals[y * srcW + x] > boundThreshold) {
        if (y < top) top = y;
        if (y > bottom) bottom = y;
        if (x < left) left = x;
        if (x > right) right = x;
      }
    }
  }

  if (top >= bottom || left >= right) return null;

  // Crop with small margin
  const m = 2;
  const cx = Math.max(0, left - m);
  const cy = Math.max(0, top - m);
  const cw = Math.min(srcW, right + m + 1) - cx;
  const ch = Math.min(srcH, bottom + m + 1) - cy;
  if (cw < 10 || ch < 10) return null;

  // Upscale so the smaller dimension is at least 200px
  const scale = Math.max(1, Math.ceil(200 / Math.min(cw, ch)));
  const pad = Math.max(10, scale * 4);
  const outW = cw * scale + pad * 2;
  const outH = ch * scale + pad * 2;
  const outData = new Uint8ClampedArray(outW * outH * 4);

  // Fill white
  for (let i = 0; i < outData.length; i += 4) {
    outData[i] = outData[i + 1] = outData[i + 2] = 255;
    outData[i + 3] = 255;
  }

  // Binarize using binThreshold, crop, scale into the padded output
  for (let y = 0; y < ch * scale; y++) {
    for (let x = 0; x < cw * scale; x++) {
      const sx = cx + Math.floor(x / scale);
      const sy = cy + Math.floor(y / scale);
      const bw = vals[sy * srcW + sx] > binThreshold ? 255 : 0;
      const di = ((y + pad) * outW + (x + pad)) * 4;
      outData[di] = outData[di + 1] = outData[di + 2] = bw;
      outData[di + 3] = 255;
    }
  }

  return { data: outData, width: outW, height: outH };
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to load captured image"));
    img.src = src;
  });
}

/* ── Message Listener ─────────────────────────────────── */

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.action === "start-selection") {
    startSelection();
  }
});

} // end init()
