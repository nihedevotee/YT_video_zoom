// YouTube Area Zoom — content script
// States: "idle" -> "selecting" -> "zoomed" -> back to "idle" on reset.
(() => {
  const MIN_SELECTION_PX = 12;
  const MIN_EXTRA_ZOOM = 1;
  const MAX_EXTRA_ZOOM = 3;
  const EXTRA_ZOOM_STEP = 0.1;

  let state = "idle";
  let els = {}; // dom refs created by this extension
  let drag = null; // { startX, startY } in overlay-local coords
  let zoomInfo = null; // { baseScale, originXPct, originYPct, extraZoom }

  function getPlayerAndVideo() {
    const container = document.querySelector(".html5-video-player");
    if (!container) return null;
    const video =
      container.querySelector("video.html5-main-video") ||
      container.querySelector("video");
    if (!video) return null;
    return { container, video };
  }

  function cleanupOverlay() {
    if (els.overlay) els.overlay.remove();
    els.overlay = null;
    els.selectionBox = null;
    els.hint = null;
    drag = null;
  }

  function cleanupControls() {
    if (els.controls) els.controls.remove();
    els.controls = null;
  }

  function enterSelectMode() {
    const found = getPlayerAndVideo();
    if (!found) return;
    const { container, video } = found;

    // Only one mode active at a time.
    cleanupOverlay();
    state = "selecting";

    const containerRect = container.getBoundingClientRect();
    const videoRect = video.getBoundingClientRect();

    const overlay = document.createElement("div");
    overlay.className = "yaz-overlay";
    overlay.style.left = videoRect.left - containerRect.left + "px";
    overlay.style.top = videoRect.top - containerRect.top + "px";
    overlay.style.width = videoRect.width + "px";
    overlay.style.height = videoRect.height + "px";

    const hint = document.createElement("div");
    hint.className = "yaz-hint";
    hint.textContent = "Drag to select an area to zoom \u00b7 Esc to cancel";
    overlay.appendChild(hint);

    const selectionBox = document.createElement("div");
    selectionBox.className = "yaz-selection-box";
    overlay.appendChild(selectionBox);

    container.appendChild(overlay);
    els.overlay = overlay;
    els.selectionBox = selectionBox;
    els.hint = hint;

    overlay.addEventListener("mousedown", onMouseDown);
  }

  function onMouseDown(e) {
    if (state !== "selecting") return;
    e.preventDefault();
    const rect = els.overlay.getBoundingClientRect();
    drag = { startX: e.clientX - rect.left, startY: e.clientY - rect.top };
    els.selectionBox.style.display = "block";
    updateSelectionBox(drag.startX, drag.startY, 0, 0);
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }

  function onMouseMove(e) {
    if (!drag || !els.overlay) return;
    const rect = els.overlay.getBoundingClientRect();
    const curX = clamp(e.clientX - rect.left, 0, rect.width);
    const curY = clamp(e.clientY - rect.top, 0, rect.height);
    const x = Math.min(curX, drag.startX);
    const y = Math.min(curY, drag.startY);
    const w = Math.abs(curX - drag.startX);
    const h = Math.abs(curY - drag.startY);
    updateSelectionBox(x, y, w, h);
  }

  function onMouseUp(e) {
    window.removeEventListener("mousemove", onMouseMove);
    window.removeEventListener("mouseup", onMouseUp);
    if (!drag || !els.overlay) return;

    const box = els.selectionBox.getBoundingClientRect();
    const overlayRect = els.overlay.getBoundingClientRect();
    const sel = {
      x: box.left - overlayRect.left,
      y: box.top - overlayRect.top,
      w: box.width,
      h: box.height,
    };
    drag = null;

    if (sel.w < MIN_SELECTION_PX || sel.h < MIN_SELECTION_PX) {
      // Treat as a click/cancel rather than a real selection.
      cleanupOverlay();
      state = "idle";
      return;
    }

    applyZoom(sel, overlayRect.width, overlayRect.height);
  }

  function updateSelectionBox(x, y, w, h) {
    const box = els.selectionBox;
    box.style.left = x + "px";
    box.style.top = y + "px";
    box.style.width = w + "px";
    box.style.height = h + "px";
  }

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function applyZoom(sel, videoW, videoH) {
    const found = getPlayerAndVideo();
    if (!found) return;
    const { container, video } = found;

    // Uniform scale (no distortion) that enlarges the selection enough to
    // fill the whole player area; the longer dimension of the selection
    // overflows and is clipped by the container's overflow:hidden.
    const baseScale = Math.max(videoW / sel.w, videoH / sel.h);

    const originXPct = ((sel.x + sel.w / 2) / videoW) * 100;
    const originYPct = ((sel.y + sel.h / 2) / videoH) * 100;

    container.classList.add("yaz-clip");
    video.style.transformOrigin = `${originXPct}% ${originYPct}%`;
    video.style.transition = "transform 0.15s ease-out";
    video.style.transform = `scale(${baseScale})`;

    zoomInfo = { baseScale, originXPct, originYPct, extraZoom: 1 };
    state = "zoomed";

    cleanupOverlay();
    showControls(container, video);
  }

  function reapplyTransform(video) {
    if (!zoomInfo) return;
    const total = zoomInfo.baseScale * zoomInfo.extraZoom;
    video.style.transform = `scale(${total})`;
    if (els.controls) {
      const pct = Math.round(zoomInfo.extraZoom * 100);
      els.zoomLevelEl.textContent = pct + "%";
    }
  }

  function showControls(container, video) {
    cleanupControls();
    const controls = document.createElement("div");
    controls.className = "yaz-controls";

    const minusBtn = document.createElement("button");
    minusBtn.textContent = "\u2212";
    minusBtn.title = "Zoom out a bit more";
    minusBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      adjustExtraZoom(-EXTRA_ZOOM_STEP, video);
    });

    const zoomLevel = document.createElement("span");
    zoomLevel.className = "yaz-zoom-level";
    zoomLevel.textContent = "100%";
    els.zoomLevelEl = zoomLevel;

    const plusBtn = document.createElement("button");
    plusBtn.textContent = "+";
    plusBtn.title = "Zoom in further";
    plusBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      adjustExtraZoom(EXTRA_ZOOM_STEP, video);
    });

    const resetBtn = document.createElement("button");
    resetBtn.className = "yaz-reset";
    resetBtn.textContent = "Reset";
    resetBtn.title = "Back to normal view";
    resetBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      resetZoom();
    });

    controls.appendChild(minusBtn);
    controls.appendChild(zoomLevel);
    controls.appendChild(plusBtn);
    controls.appendChild(resetBtn);
    container.appendChild(controls);
    els.controls = controls;

    // Let the user fine-tune zoom with the scroll wheel while hovering the video.
    container.addEventListener("wheel", onWheel, { passive: false });
  }

  function onWheel(e) {
    if (state !== "zoomed") return;
    e.preventDefault();
    const delta = e.deltaY > 0 ? -EXTRA_ZOOM_STEP : EXTRA_ZOOM_STEP;
    const found = getPlayerAndVideo();
    if (!found) return;
    adjustExtraZoom(delta, found.video);
  }

  function adjustExtraZoom(delta, video) {
    if (!zoomInfo) return;
    zoomInfo.extraZoom = clamp(
      +(zoomInfo.extraZoom + delta).toFixed(2),
      MIN_EXTRA_ZOOM,
      MAX_EXTRA_ZOOM
    );
    reapplyTransform(video);
  }

  function resetZoom() {
    const found = getPlayerAndVideo();
    if (found) {
      const { container, video } = found;
      video.style.transform = "";
      video.style.transformOrigin = "";
      video.style.transition = "";
      container.classList.remove("yaz-clip");
      container.removeEventListener("wheel", onWheel);
    }
    cleanupControls();
    cleanupOverlay();
    zoomInfo = null;
    state = "idle";
  }

  function cancelSelecting() {
    cleanupOverlay();
    state = "idle";
  }

  function toggle() {
    if (state === "idle") {
      enterSelectMode();
    } else if (state === "selecting") {
      cancelSelecting();
    } else if (state === "zoomed") {
      resetZoom();
    }
  }

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (state === "selecting") cancelSelecting();
    else if (state === "zoomed") resetZoom();
  });

  // Reposition the selection overlay if the window/player resizes mid-selection
  // (e.g. theater mode or fullscreen toggle while drawing).
  window.addEventListener("resize", () => {
    if (state === "selecting") enterSelectMode();
  });

  // YouTube is a single-page app: new videos load without a full page reload.
  // Drop any zoom/selection state so it doesn't linger on the wrong video.
  document.addEventListener("yt-navigate-finish", () => {
    resetZoom();
  });

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === "YAZ_TOGGLE_SELECT_MODE") toggle();
    else if (message?.type === "YAZ_RESET_ZOOM") resetZoom();
  });
})();
