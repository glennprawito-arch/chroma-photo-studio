    (() => {
      // ===== Centralized App Version & Build (bump together with sw.js & VERSION.json) =====
      const APP_VERSION = "1.17.0";
      const APP_BUILD = 22;
      const APP_BUILD_DATE = "2027-01-02";
      const VERSION_LABEL = `v${APP_VERSION} · b${APP_BUILD}`;
      window.CHROMA_APP_INFO = { version: APP_VERSION, build: APP_BUILD, buildDate: APP_BUILD_DATE };

      const STORAGE_KEY = "chroma_local_custom_presets_v1";
      const IS_IOS = /iP(hone|ad|od)/.test(navigator.userAgent || "") || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      const IS_MOBILE = IS_IOS || /Android/i.test(navigator.userAgent || "");
      const MAX_PREVIEW_DIM = IS_MOBILE ? 1024 : 1360;
      const THUMB_WIDTH = 150;
      const MAX_HISTORY = 30;
      const MAX_FILE_BYTES = 100 * 1024 * 1024; // 100MB decode-bomb guard
      const MAX_EXPORT_PIXELS = IS_IOS ? 12200000 : 50000000; // 12.2MP exact iPhone 4032x3024 (safe headroom on iOS Safari); Desktop/Android up to 50MP
      const MAX_EXPORT_DIM = IS_IOS ? 8192 : 10000;
      const MAX_CUSTOM_PRESETS = 100;
      const MAX_BATCH_ITEMS = IS_MOBILE ? 15 : 30;

      // Scale (w,h) down so the framed export canvas stays within canvas limits.
      function cappedExportSize(w, h, frame) {
        const padRatio = frame && frame !== "none" ? 0.045 : 0;
        const bottomRatio = frame === "polaroid" ? padRatio * 2.8 : padRatio;
        let scale = Math.min(1, MAX_EXPORT_DIM / Math.max(w, h));
        const framedW = () => Math.round(w * scale) + Math.round(Math.min(w, h) * scale * padRatio) * 2;
        const framedH = () => Math.round(h * scale) + Math.round(Math.min(w, h) * scale * (padRatio + bottomRatio));
        while (framedW() * framedH() > MAX_EXPORT_PIXELS && scale > 0.01) scale *= 0.98;
        return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)), scaled: scale < 1 };
      }
      function releaseCanvas(c) { if (c) { c.width = 0; c.height = 0; } }

      const DEFAULT_PARAMS = {
        exposure: 0,
        contrast: 0,
        highlights: 0,
        shadows: 0,
        fade: 0,
        temp: 0,
        tint: 0,
        vibrance: 0,
        saturation: 0,
        shadowHue: 188,
        shadowAmt: 0,
        highlightHue: 34,
        highlightAmt: 0,
        vignette: 0,
        grain: 0,
        chromaShift: 0,
        sharpen: 0
      };

      const CATEGORIES = [
        { id: "all", label: "All" },
        { id: "camera", label: "Camera" },
        { id: "film", label: "Film" },
        { id: "editorial", label: "Editorial" },
        { id: "bw", label: "B&W" },
        { id: "mine", label: "Mine" }
      ];

      const FRAME_OPTIONS = [
        { id: "none", label: "None" },
        { id: "white", label: "White" },
        { id: "polaroid", label: "Polaroid" },
        { id: "black", label: "Black" }
      ];

      const CONTROL_GROUPS = [
        {
          id: "light",
          title: "Light & Tone",
          controls: [
            { key: "exposure", label: "Exposure", min: -100, max: 100, step: 1 },
            { key: "contrast", label: "Contrast", min: -100, max: 100, step: 1 },
            { key: "highlights", label: "Highlights", min: -100, max: 100, step: 1 },
            { key: "shadows", label: "Shadows", min: -100, max: 100, step: 1 },
            { key: "fade", label: "Fade", min: 0, max: 100, step: 1 }
          ]
        },
        {
          id: "color",
          title: "Color",
          controls: [
            { key: "temp", label: "Temp", min: -100, max: 100, step: 1, cls: "temp-track" },
            { key: "tint", label: "Tint", min: -100, max: 100, step: 1, cls: "tint-track" },
            { key: "vibrance", label: "Vibrance", min: -100, max: 100, step: 1 },
            { key: "saturation", label: "Saturation", min: -100, max: 100, step: 1 }
          ]
        },
        {
          id: "split",
          title: "Split Toning",
          controls: [
            { key: "shadowHue", label: "Shadow Hue", min: 0, max: 360, step: 1, cls: "hue-track", unit: "°" },
            { key: "shadowAmt", label: "Shadow Amt", min: 0, max: 100, step: 1 },
            { key: "highlightHue", label: "High Hue", min: 0, max: 360, step: 1, cls: "hue-track", unit: "°" },
            { key: "highlightAmt", label: "High Amt", min: 0, max: 100, step: 1 }
          ]
        },
        {
          id: "effects",
          title: "Finishing & Film",
          controls: [
            { key: "vignette", label: "Vignette", min: 0, max: 100, step: 1 },
            { key: "grain", label: "Grain", min: 0, max: 100, step: 1 },
            { key: "chromaShift", label: "Halation", min: 0, max: 100, step: 1 },
            { key: "sharpen", label: "Sharpen", min: 0, max: 100, step: 1 }
          ]
        }
      ];

      const PARAM_RANGES = {};
      for (const g of CONTROL_GROUPS) for (const c of g.controls) PARAM_RANGES[c.key] = [c.min, c.max];
      function sanitizeParams(raw) {
        const out = { ...DEFAULT_PARAMS };
        if (!raw || typeof raw !== "object") return out;
        for (const key of Object.keys(DEFAULT_PARAMS)) {
          const v = raw[key];
          if (typeof v !== "number" || !Number.isFinite(v)) continue;
          const [lo, hi] = PARAM_RANGES[key] || [-100, 100];
          out[key] = Math.max(lo, Math.min(hi, v));
        }
        return out;
      }
      function sanitizePreset(p) {
        if (!p || typeof p.name !== "string" || !p.name.trim() || !p.params || typeof p.params !== "object") return null;
        return { id: typeof p.id === "string" && p.id ? p.id : `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                 name: p.name.trim().slice(0, 32), params: sanitizeParams(p.params),
                 leak: typeof p.leak === "number" && Number.isFinite(p.leak) ? Math.max(0, Math.min(1, p.leak)) : 0,
                 dateStamp: Boolean(p.dateStamp) };
      }

      const BUILTIN_PRESETS = [
        { id: "original", name: "Original", cat: "all", params: { ...DEFAULT_PARAMS } },
        // Camera Looks
        { id: "true-color-natural", name: "True Color Natural", cat: "camera", params: { ...DEFAULT_PARAMS, exposure: 6, contrast: 12, highlights: -16, shadows: 18, fade: 2, temp: 3, tint: 1, vibrance: 10, saturation: 2, shadowHue: 205, shadowAmt: 6, highlightHue: 40, highlightAmt: 8, sharpen: 22 } },
        { id: "panorama-film", name: "Panorama Film", cat: "camera", params: { ...DEFAULT_PARAMS, exposure: 2, contrast: 22, highlights: -18, shadows: 10, fade: 6, temp: -4, tint: 2, vibrance: 8, saturation: -8, shadowHue: 204, shadowAmt: 18, highlightHue: 42, highlightAmt: 14, vignette: 22, grain: 14, sharpen: 20 } },
        { id: "classic-reportage", name: "Classic Reportage", cat: "camera", params: { ...DEFAULT_PARAMS, exposure: -2, contrast: 28, highlights: -14, shadows: -10, fade: 4, temp: 6, tint: 4, vibrance: 14, saturation: 4, shadowHue: 210, shadowAmt: 14, highlightHue: 26, highlightAmt: 18, vignette: 28, grain: 10, sharpen: 24 } },
        { id: "eternal-soft", name: "Eternal Soft", cat: "camera", params: { ...DEFAULT_PARAMS, exposure: 4, contrast: 6, highlights: -22, shadows: 22, fade: 16, temp: 6, tint: -2, vibrance: -2, saturation: -16, shadowHue: 196, shadowAmt: 16, highlightHue: 38, highlightAmt: 20, vignette: 14, grain: 12 } },
        { id: "street-positive", name: "Street Positive", cat: "camera", params: { ...DEFAULT_PARAMS, exposure: -4, contrast: 34, highlights: -10, shadows: -14, fade: 6, temp: -8, tint: -4, vibrance: 18, saturation: 4, shadowHue: 194, shadowAmt: 24, highlightHue: 44, highlightAmt: 14, vignette: 24, grain: 18, sharpen: 28 } },
        { id: "micro-contrast-3d", name: "Micro Contrast 3D", cat: "camera", params: { ...DEFAULT_PARAMS, exposure: 2, contrast: 26, highlights: -10, shadows: -6, fade: 0, temp: -3, tint: 2, vibrance: 18, saturation: 6, shadowHue: 214, shadowAmt: 12, highlightHue: 42, highlightAmt: 8, vignette: 18, sharpen: 32 } },
        // Film Looks
        { id: "soft-portrait-400", name: "Soft Portrait 400", cat: "film", params: { ...DEFAULT_PARAMS, exposure: 10, contrast: 6, highlights: -18, shadows: 22, fade: 12, temp: 12, tint: 5, vibrance: 10, saturation: -6, shadowHue: 180, shadowAmt: 10, highlightHue: 38, highlightAmt: 24, grain: 16, sharpen: 10 } },
        { id: "warm-gold-200", name: "Warm Gold 200", cat: "film", params: { ...DEFAULT_PARAMS, exposure: 6, contrast: 12, highlights: -14, shadows: 14, fade: 10, temp: 22, tint: 4, vibrance: 18, saturation: 4, shadowHue: 42, shadowAmt: 12, highlightHue: 44, highlightAmt: 34, vignette: 14, grain: 22 } },
        { id: "tungsten-night-800", name: "Tungsten Night 800", cat: "film", params: { ...DEFAULT_PARAMS, exposure: -2, contrast: 22, highlights: 6, shadows: 8, fade: 6, temp: -22, tint: 8, vibrance: 20, saturation: 4, shadowHue: 196, shadowAmt: 42, highlightHue: 24, highlightAmt: 28, vignette: 26, grain: 26, chromaShift: 18 } },
        { id: "vivid-slide-50", name: "Vivid Slide 50", cat: "film", params: { ...DEFAULT_PARAMS, exposure: 0, contrast: 28, highlights: -8, shadows: -8, fade: 0, temp: -2, tint: 6, vibrance: 32, saturation: 22, shadowHue: 215, shadowAmt: 14, highlightHue: 36, highlightAmt: 14, vignette: 18, sharpen: 24 } },
        { id: "classic-matte", name: "Classic Matte", cat: "film", params: { ...DEFAULT_PARAMS, exposure: 6, contrast: 14, highlights: -10, shadows: 10, fade: 8, temp: -10, tint: -8, vibrance: 16, saturation: -6, shadowHue: 178, shadowAmt: 26, highlightHue: 52, highlightAmt: 12, grain: 12, sharpen: 14 } },
        { id: "vintage-warm-film", name: "Vintage Warm Film", cat: "film", params: { ...DEFAULT_PARAMS, exposure: 4, contrast: 10, highlights: -18, shadows: 18, fade: 20, temp: 18, tint: 6, vibrance: 12, saturation: -10, shadowHue: 175, shadowAmt: 14, highlightHue: 44, highlightAmt: 34, vignette: 20, grain: 34 } },
        // Editorial & Cinema
        { id: "teal-orange", name: "Teal & Orange", cat: "editorial", params: { ...DEFAULT_PARAMS, exposure: 6, contrast: 22, highlights: -14, shadows: 14, fade: 4, temp: 10, tint: 3, vibrance: 24, saturation: 4, shadowHue: 188, shadowAmt: 38, highlightHue: 32, highlightAmt: 34, vignette: 16, sharpen: 16 } },
        { id: "faded-soft-editorial", name: "Faded Soft Editorial", cat: "editorial", params: { ...DEFAULT_PARAMS, exposure: 12, contrast: 4, highlights: -16, shadows: 24, fade: 22, temp: 8, tint: 4, vibrance: 8, saturation: -14, shadowHue: 192, shadowAmt: 12, highlightHue: 40, highlightAmt: 22, grain: 14 } },
        { id: "clean-cream", name: "Clean Cream", cat: "editorial", params: { ...DEFAULT_PARAMS, exposure: 14, contrast: -4, highlights: -12, shadows: 24, fade: 8, temp: 8, tint: 4, vibrance: 14, saturation: -4, shadowHue: 40, shadowAmt: 8, highlightHue: 38, highlightAmt: 14, sharpen: 18 } },
        { id: "cinema-amber", name: "Cinema Amber", cat: "editorial", params: { ...DEFAULT_PARAMS, exposure: 2, contrast: 18, highlights: -22, shadows: 16, fade: 12, temp: 24, tint: -2, vibrance: 14, saturation: -6, shadowHue: 198, shadowAmt: 22, highlightHue: 38, highlightAmt: 40, vignette: 26, grain: 18 } },
        { id: "moody-editorial", name: "Moody Edit", cat: "editorial", params: { ...DEFAULT_PARAMS, exposure: -8, contrast: 26, highlights: -26, shadows: -10, fade: 16, temp: -6, tint: 2, vibrance: -6, saturation: -24, shadowHue: 206, shadowAmt: 28, highlightHue: 36, highlightAmt: 18, vignette: 32, grain: 20, sharpen: 12 } },
        { id: "golden-hour", name: "Golden Hour", cat: "editorial", mood: ["warm","soft"], leak: 0.35, params: { ...DEFAULT_PARAMS, exposure: 10, contrast: 12, highlights: -14, shadows: 20, fade: 6, temp: 34, tint: 8, vibrance: 22, saturation: 4, shadowHue: 28, shadowAmt: 14, highlightHue: 40, highlightAmt: 42, vignette: 14 } },
        { id: "pastel-dream", name: "Pastel Dream", cat: "editorial", params: { ...DEFAULT_PARAMS, exposure: 12, contrast: -16, highlights: -10, shadows: 28, fade: 22, temp: -4, tint: 14, vibrance: 12, saturation: -14, shadowHue: 215, shadowAmt: 18, highlightHue: 332, highlightAmt: 22 } },
        { id: "cyber-neon", name: "Cyber Neon", cat: "editorial", params: { ...DEFAULT_PARAMS, exposure: -4, contrast: 30, highlights: 6, shadows: -12, fade: 4, temp: -22, tint: 26, vibrance: 32, saturation: 10, shadowHue: 190, shadowAmt: 55, highlightHue: 315, highlightAmt: 48, vignette: 34, chromaShift: 28 } },
        // Black & White
        { id: "reportage-mono", name: "Reportage Mono", cat: "bw", params: { ...DEFAULT_PARAMS, exposure: 2, contrast: 46, highlights: 8, shadows: -16, fade: 0, saturation: -100, vignette: 26, grain: 12, sharpen: 30 } },
        { id: "grainy-mono-400", name: "Grainy Mono 400", cat: "bw", params: { ...DEFAULT_PARAMS, exposure: 4, contrast: 24, highlights: -14, shadows: 12, fade: 14, saturation: -100, vignette: 18, grain: 38, sharpen: 16 } },
        { id: "noir-400", name: "Noir 400", cat: "bw", params: { ...DEFAULT_PARAMS, exposure: 0, contrast: 42, highlights: 10, shadows: -18, fade: 8, saturation: -100, vignette: 34, grain: 38, sharpen: 24 } },
        { id: "silver-matte", name: "Silver Matte", cat: "bw", params: { ...DEFAULT_PARAMS, exposure: 6, contrast: -4, highlights: -16, shadows: 20, fade: 28, saturation: -100, shadowHue: 210, shadowAmt: 10, grain: 22, vignette: 12 } },
        // Generic look pack (Fase 1, parameter sendiri, efek prosedural)
        { id: "disposable-98", name: "Disposable 98", cat: "film", mood: ["film","night"], leak: 0.55, dateStamp: true, params: { ...DEFAULT_PARAMS, exposure: 4, contrast: 22, highlights: -8, shadows: 8, fade: 6, temp: 18, tint: 4, vibrance: 14, saturation: 14, vignette: 42, grain: 38, chromaShift: 10 } },
        { id: "ccd-night", name: "CCD Night", cat: "editorial", mood: ["night"], params: { ...DEFAULT_PARAMS, exposure: 2, contrast: 28, highlights: 4, shadows: 6, temp: -8, tint: 10, vibrance: 20, saturation: 26, shadowHue: 210, shadowAmt: 20, vignette: 30, grain: 24, sharpen: 18 } },
        { id: "soft-fade", name: "Soft Fade", cat: "editorial", mood: ["soft","film"], params: { ...DEFAULT_PARAMS, exposure: 8, contrast: -14, highlights: -16, shadows: 20, fade: 34, temp: 6, tint: 2, saturation: -12, vignette: 10, grain: 20 } },
        { id: "warm-portrait", name: "Warm Portrait", cat: "editorial", mood: ["warm","soft"], params: { ...DEFAULT_PARAMS, exposure: 6, contrast: 4, highlights: -18, shadows: 18, fade: 8, temp: 16, tint: 8, vibrance: 8, saturation: 8, vignette: 14, grain: 10, sharpen: 12 } },
        { id: "mono-grain", name: "Mono Grain", cat: "bw", mood: ["mono","film"], params: { ...DEFAULT_PARAMS, exposure: 2, contrast: 24, highlights: 6, shadows: -8, fade: 6, saturation: -100, vignette: 36, grain: 46, sharpen: 16 } }
      ];

      const PRESET_MOODS = {
        "true-color-natural": ["soft"], "panorama-film": ["film","soft"],
        "classic-reportage": ["film"], "eternal-soft": ["soft","film"],
        "street-positive": ["film","night"], "micro-contrast-3d": ["film"], "soft-portrait-400": ["warm","soft","film"],
        "warm-gold-200": ["warm","film"], "tungsten-night-800": ["night","film"],
        "vivid-slide-50": ["film"], "classic-matte": ["soft","film"],
        "vintage-warm-film": ["warm","film"], "teal-orange": ["warm","night"],
        "faded-soft-editorial": ["soft","film"], "clean-cream": ["warm","soft"],
        "cinema-amber": ["warm","film"], "moody-editorial": ["night","soft"],
        "pastel-dream": ["soft"], "cyber-neon": ["night"],
        "leica-monochrom": ["mono"], "ilford-hp5": ["mono","film"],
        "noir-400": ["mono","night"], "silver-matte": ["mono","soft"]
      };
      for (const p of BUILTIN_PRESETS) if (!p.mood) p.mood = PRESET_MOODS[p.id] || [];

      // State
      let originalImage = null;
      let originalFileName = "Sample_Scene";
      let originalWidth = 0;
      let originalHeight = 0;
      let previewSourceImageData = null;
      let thumbSourceImageData = null;

      let currentPresetId = "teal-orange";
      let currentCategory = "all";
      let currentFrame = "none";
      const defaultTealOrange = BUILTIN_PRESETS.find((p) => p.id === "teal-orange") || BUILTIN_PRESETS[0];
      let basePresetParams = { ...defaultTealOrange.params };
      let currentParams = { ...defaultTealOrange.params };
      let presetStrength = 100;
      let customPresets = loadCustomPresets();
      let currentMoodFilter = "";
      let batchView = "list";
      let exportSizePresetId = "full";
      let baseLeak = 0;
      let baseDateStamp = false;
      const CP = (typeof ChromaPlus !== "undefined") ? ChromaPlus : null;
      const library = CP ? CP.createLibrary() : {
        toggleFavorite: () => [], favorites: () => [], pushRecent: () => [], recent: () => [], byMood: () => []
      };

      // Mobile Dock State
      let mobileTab = "presets";
      let mobileActiveTool = { light: "exposure", color: "temp", split: "shadowAmt", effects: "vignette" };

      // UI Flags
      let splitMode = false;
      let splitPosition = 0.5;
      let holdingBefore = false;
      let showHistogram = false;
      let rafId = null;

      // Undo/Redo History
      let history = [];
      let historyIndex = -1;

      // Batch Queue State
      let batchItems = [];
      let activeBatchIndex = -1;
      let batchRunning = false;
      let batchCancelRequested = false;

      // DOM
      const appEl = document.getElementById("app");
      const previewCanvas = document.getElementById("previewCanvas");
      const previewCtx = previewCanvas.getContext("2d", { willReadFrequently: true });
      const originalCanvas = document.getElementById("originalCanvas");
      const originalCtx = originalCanvas.getContext("2d");
      const viewport = document.getElementById("viewport");
      const canvasWrap = document.getElementById("canvasWrap");
      const canvasInner = document.getElementById("canvasInner");
      const compareDivider = document.getElementById("compareDivider");
      const stage = document.getElementById("stage");
      const dropOverlay = document.getElementById("dropOverlay");
      const emptyState = document.getElementById("emptyState");
      const emptyOpenBtn = document.getElementById("emptyOpenBtn");
      const histogramBox = document.getElementById("histogramBox");
      const histogramCanvas = document.getElementById("histogramCanvas");
      const histogramCtx = histogramCanvas.getContext("2d");

      const fileInput = document.getElementById("fileInput");
      const openBtn = document.getElementById("openBtn");
      const batchBtn = document.getElementById("batchBtn");
      const batchCountBadge = document.getElementById("batchCountBadge");
      const batchStrip = document.getElementById("batchStrip");
      const batchModal = document.getElementById("batchModal");
      const batchSubtitle = document.getElementById("batchSubtitle");
      const closeBatchBtn = document.getElementById("closeBatchBtn");
      const batchAddBtn = document.getElementById("batchAddBtn");
      const batchApplyAllBtn = document.getElementById("batchApplyAllBtn");
      const batchList = document.getElementById("batchList");
      const batchProgressTrack = document.getElementById("batchProgressTrack");
      const batchProgressFill = document.getElementById("batchProgressFill");
      const batchClearBtn = document.getElementById("batchClearBtn");
      const batchCancelExportBtn = document.getElementById("batchCancelExportBtn");
      const batchExportAllBtn = document.getElementById("batchExportAllBtn");
      const autoBtn = document.getElementById("autoBtn");
      const undoBtn = document.getElementById("undoBtn");
      const redoBtn = document.getElementById("redoBtn");
      const splitBtn = document.getElementById("splitBtn");
      const histBtn = document.getElementById("histBtn");
      const resetBtn = document.getElementById("resetBtn");
      const downloadBtn = document.getElementById("downloadBtn");

      const strengthSlider = document.getElementById("strengthSlider");
      const valStrength = document.getElementById("val-strength");
      const categoryPillsDesktop = document.getElementById("categoryPillsDesktop");
      const moodPillsDesktop = document.getElementById("moodPillsDesktop");
      const forThisPhotoBtn = document.getElementById("forThisPhotoBtn");
      const suggestRowDesktop = document.getElementById("suggestRowDesktop");
      const copyRecipeBtn = document.getElementById("copyRecipeBtn");
      const importRecipeBtn = document.getElementById("importRecipeBtn");
      const exportSizePreset = document.getElementById("exportSizePreset");
      const batchGridBtn = document.getElementById("batchGridBtn");
      const batchExportSize = document.getElementById("batchExportSize");
      const builtinPresetsGrid = document.getElementById("builtinPresetsGrid");
      const customPresetsGrid = document.getElementById("customPresetsGrid");
      const customEmptyHint = document.getElementById("customEmptyHint");
      const controlsContainer = document.getElementById("controlsContainer");
      const frameRowDesktop = document.getElementById("frameRowDesktop");
      const exportFormat = document.getElementById("exportFormat");
      const exportQuality = document.getElementById("exportQuality");
      const valQuality = document.getElementById("val-quality");
      const exportPreviewName = document.getElementById("exportPreviewName");
      const exportBtnDesktop = document.getElementById("exportBtnDesktop");
      const shareBtnDesktop = document.getElementById("shareBtnDesktop");

      const mobileTray = document.getElementById("mobileTray");
      const mobileNav = document.getElementById("mobileNav");

      const fileNameLabel = document.getElementById("fileNameLabel");
      const dimsLabel = document.getElementById("dimsLabel");
      const presetStatusLabel = document.getElementById("presetStatusLabel");

      const savePresetBtn = document.getElementById("savePresetBtn");
      const saveModal = document.getElementById("saveModal");
      const presetNameInput = document.getElementById("presetNameInput");
      const cancelSaveBtn = document.getElementById("cancelSaveBtn");
      const confirmSaveBtn = document.getElementById("confirmSaveBtn");
      const exportPresetsBtn = document.getElementById("exportPresetsBtn");
      const importPresetsBtn = document.getElementById("importPresetsBtn");
      const importPresetsInput = document.getElementById("importPresetsInput");
      const toastEl = document.getElementById("toast");

      let toastTimer = null;
      function escapeHtml(str) {
        return String(str).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
      }

      function showToast(msg) {
        toastEl.textContent = msg;
        toastEl.classList.add("show");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toastEl.classList.remove("show"), 1900);
      }

      function haptic() {
        if (navigator.vibrate) try { navigator.vibrate(4); } catch {}
      }

      function loadCustomPresets() {
        try {
          const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
          return Array.isArray(parsed) ? parsed.map(sanitizePreset).filter(Boolean).slice(0, MAX_CUSTOM_PRESETS) : [];
        } catch { return []; }
      }
      const MAX_STORAGE_BYTES = 256 * 1024;
      function saveCustomPresets() {
        try {
          const json = JSON.stringify(customPresets);
          if (json.length > MAX_STORAGE_BYTES) {
            showToast("Custom presets limit reached (256 KB). Export backup JSON.");
            return;
          }
          localStorage.setItem(STORAGE_KEY, json);
        }
        catch { showToast("Storage full — backup JSON."); }
      }

      // ===== Undo / Redo Stack =====
      function pushHistory() {
        const snap = JSON.stringify({
          params: currentParams,
          base: basePresetParams,
          presetId: currentPresetId,
          strength: presetStrength,
          frame: currentFrame,
          leak: baseLeak,
          dateStamp: baseDateStamp
        });
        if (history[historyIndex] === snap) return;
        history = history.slice(0, historyIndex + 1);
        history.push(snap);
        if (history.length > MAX_HISTORY) history.shift();
        historyIndex = history.length - 1;
        updateHistoryButtons();
      }

      function applyHistory(idx) {
        if (idx < 0 || idx >= history.length) return;
        historyIndex = idx;
        const s = JSON.parse(history[idx]);
        currentParams = { ...s.params };
        basePresetParams = { ...s.base };
        currentPresetId = s.presetId;
        presetStrength = s.strength;
        currentFrame = s.frame || "none";
        baseLeak = s.leak || 0;
        baseDateStamp = Boolean(s.dateStamp);
        updateFrameUI();
        syncAllUI();
        scheduleRender();
        updateHistoryButtons();
      }

      function updateHistoryButtons() {
        undoBtn.disabled = historyIndex <= 0;
        redoBtn.disabled = historyIndex >= history.length - 1;
      }

      // ===== Color Grading Math =====
      const clampByte = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

      function hslToRgb(hDeg, s, l) {
        const h = ((hDeg % 360) + 360) % 360 / 360;
        if (s === 0) return [l, l, l];
        const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
        const p = 2 * l - q;
        const hue = (t) => {
          if (t < 0) t += 1;
          if (t > 1) t -= 1;
          if (t < 1 / 6) return p + (q - p) * 6 * t;
          if (t < 1 / 2) return q;
          if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
          return p;
        };
        return [hue(h + 1 / 3), hue(h), hue(h - 1 / 3)];
      }

      function hashNoise(idx) {
        let x = Math.imul(idx ^ 0x9e3779b9, 0x85ebca6b);
        x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
        return ((x ^ (x >>> 16)) >>> 0) / 4294967295 - 0.5;
      }

      function applyChromaGrade(srcImageData, dstImageData, params, options = {}) {
        const src = srcImageData.data;
        const dst = dstImageData.data;
        const w = srcImageData.width;
        const h = srcImageData.height;
        const fastThumb = Boolean(options.fastThumb);

        const expMult = Math.pow(2, (params.exposure / 100) * 1.15);
        const contrastAmt = params.contrast / 100;
        const contrastFactor = contrastAmt >= 0 ? 1 + contrastAmt * 0.95 : 1 + contrastAmt * 0.65;
        const hlAmt = params.highlights / 100;
        const shAmt = params.shadows / 100;
        const fadeAmt = (params.fade / 100) * 42;
        const tempAmt = (params.temp / 100) * 32;
        const tintAmt = (params.tint / 100) * 26;
        const vibAmt = params.vibrance / 100;
        const satAmt = 1 + params.saturation / 100;

        const shStrength = (params.shadowAmt / 100) * 0.34;
        const hlStrength = (params.highlightAmt / 100) * 0.34;
        const [shR, shG, shB] = hslToRgb(params.shadowHue, 0.85, 0.5);
        const [hlR, hlG, hlB] = hslToRgb(params.highlightHue, 0.85, 0.5);
        const shOffR = (shR - 0.5) * 255 * shStrength;
        const shOffG = (shG - 0.5) * 255 * shStrength;
        const shOffB = (shB - 0.5) * 255 * shStrength;
        const hlOffR = (hlR - 0.5) * 255 * hlStrength;
        const hlOffG = (hlG - 0.5) * 255 * hlStrength;
        const hlOffB = (hlB - 0.5) * 255 * hlStrength;

        const vigStrength = params.vignette / 100;
        const grainStrength = fastThumb ? 0 : (params.grain / 100) * 34;
        const shiftPx = fastThumb ? 0 : Math.round((params.chromaShift / 100) * Math.max(1, Math.round(w / 260)));

        const cx = w * 0.5;
        const cy = h * 0.5;
        const invMaxDistSq = 1 / (cx * cx + cy * cy + 1e-6);

        for (let y = 0; y < h; y++) {
          const dy = y - cy;
          const dySq = dy * dy;
          const rowOff = y * w;

          for (let x = 0; x < w; x++) {
            const p = rowOff + x;
            const i = p * 4;
            let r, g, b;
            if (shiftPx > 0) {
              const xr = x - shiftPx;
              const xb = x + shiftPx;
              r = src[(rowOff + (xr < 0 ? 0 : xr)) * 4];
              g = src[i + 1];
              b = src[(rowOff + (xb >= w ? w - 1 : xb)) * 4 + 2];
            } else {
              r = src[i]; g = src[i + 1]; b = src[i + 2];
            }

            r *= expMult; g *= expMult; b *= expMult;
            r += tempAmt + tintAmt * 0.45;
            g -= tintAmt * 0.55;
            b -= tempAmt - tintAmt * 0.35;

            let luma = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
            if (luma < 0) luma = 0; else if (luma > 1) luma = 1;

            if (shAmt !== 0) {
              const d = shAmt * 72 * (1 - luma) * (1 - luma);
              r += d; g += d; b += d;
            }
            if (hlAmt !== 0) {
              const d = hlAmt * 72 * luma * luma;
              r += d; g += d; b += d;
            }
            if (contrastAmt !== 0) {
              r = (r - 128) * contrastFactor + 128;
              g = (g - 128) * contrastFactor + 128;
              b = (b - 128) * contrastFactor + 128;
            }
            if (shStrength > 0) {
              const ws = (1 - luma) * (1 - luma);
              r += shOffR * ws; g += shOffG * ws; b += shOffB * ws;
            }
            if (hlStrength > 0) {
              const wh = luma * luma;
              r += hlOffR * wh; g += hlOffG * wh; b += hlOffB * wh;
            }
            if (vibAmt !== 0) {
              const mx = Math.max(r, g, b);
              const mn = Math.min(r, g, b);
              const sat = (mx - mn) / 255;
              const avg = (r + g + b) / 3;
              const isSkin = r > g && g > b && (r - b) > 18;
              const m = vibAmt * (1 - sat) * 0.9 * (isSkin ? 0.45 : 1.0);
              r += (r - avg) * m; g += (g - avg) * m; b += (b - avg) * m;
            }
            if (satAmt !== 1) {
              const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
              r = lum + (r - lum) * satAmt;
              g = lum + (g - lum) * satAmt;
              b = lum + (b - lum) * satAmt;
            }
            if (fadeAmt > 0) {
              const t = fadeAmt / 255;
              r = r * (1 - t * 0.65) + fadeAmt;
              g = g * (1 - t * 0.65) + fadeAmt;
              b = b * (1 - t * 0.65) + fadeAmt;
            }
            if (vigStrength > 0) {
              const dx = x - cx;
              const dNorm = (dx * dx + dySq) * invMaxDistSq;
              if (dNorm > 0.22) {
                const v = (dNorm - 0.22) / 0.78;
                const dark = 1 - Math.min(1, v * v * vigStrength * 0.85);
                r *= dark; g *= dark; b *= dark;
              }
            }
            if (grainStrength > 0) {
              const n = hashNoise(p) * grainStrength;
              r += n; g += n; b += n;
            }
            dst[i] = clampByte(r);
            dst[i + 1] = clampByte(g);
            dst[i + 2] = clampByte(b);
            dst[i + 3] = src[i + 3];
          }
        }

        if (!fastThumb && params.sharpen > 0) {
          const amount = (params.sharpen / 100) * 0.55;
          const copy = new Uint8ClampedArray(dst);
          for (let y = 1; y < h - 1; y++) {
            const row = y * w;
            for (let x = 1; x < w - 1; x++) {
              const idx = (row + x) * 4;
              const up = idx - w * 4, dn = idx + w * 4, lt = idx - 4, rt = idx + 4;
              for (let c = 0; c < 3; c++) {
                const center = copy[idx + c];
                const avg = (copy[up + c] + copy[dn + c] + copy[lt + c] + copy[rt + c]) * 0.25;
                dst[idx + c] = clampByte(center + (center - avg) * amount);
              }
            }
          }
        }
      }

      // Live Histogram Renderer
      function renderHistogram(imgData) {
        if (!showHistogram || !imgData) return;
        const binsR = new Uint32Array(64);
        const binsG = new Uint32Array(64);
        const binsB = new Uint32Array(64);
        const d = imgData.data;
        const step = 16; // sample every 4th pixel
        let maxV = 1;
        for (let i = 0; i < d.length; i += step) {
          const r = d[i] >> 2;
          const g = d[i + 1] >> 2;
          const b = d[i + 2] >> 2;
          binsR[r]++; binsG[g]++; binsB[b]++;
        }
        for (let k = 0; k < 64; k++) {
          if (binsR[k] > maxV) maxV = binsR[k];
          if (binsG[k] > maxV) maxV = binsG[k];
          if (binsB[k] > maxV) maxV = binsB[k];
        }
        const W = histogramCanvas.width, H = histogramCanvas.height;
        histogramCtx.clearRect(0, 0, W, H);
        histogramCtx.globalCompositeOperation = "screen";
        const drawChannel = (bins, color) => {
          histogramCtx.fillStyle = color;
          histogramCtx.beginPath();
          histogramCtx.moveTo(0, H);
          for (let k = 0; k < 64; k++) {
            const x = (k / 63) * W;
            const y = H - (bins[k] / maxV) * (H - 4);
            histogramCtx.lineTo(x, y);
          }
          histogramCtx.lineTo(W, H);
          histogramCtx.closePath();
          histogramCtx.fill();
        };
        drawChannel(binsR, "rgba(239,68,68,0.6)");
        drawChannel(binsG, "rgba(34,197,94,0.6)");
        drawChannel(binsB, "rgba(59,130,246,0.6)");
        histogramCtx.globalCompositeOperation = "source-over";
      }

      // Smart Auto Enhance (3 choices: natural | vibrant | bright)
      const autoModal = document.getElementById("autoModal");
      const closeAutoBtn = document.getElementById("closeAutoBtn");
      function openAutoModal() {
        if (!previewSourceImageData) { showToast("Open a photo first."); return; }
        autoModal.classList.add("show");
      }
      function runAutoEnhance(mode = "natural") {
        if (!previewSourceImageData) return;
        const d = previewSourceImageData.data;
        let sum = 0, count = 0;
        for (let i = 0; i < d.length; i += 24) {
          sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
          count++;
        }
        const avgLuma = sum / Math.max(1, count);
        const baseExp = Math.max(-24, Math.min(28, Math.round((128 - avgLuma) * 0.45)));

        if (mode === "vibrant") {
          currentParams = {
            ...currentParams,
            exposure: Math.max(-24, Math.min(30, baseExp + 2)),
            contrast: Math.max(18, Math.min(36, currentParams.contrast + 18)),
            highlights: -16,
            shadows: 14,
            vibrance: Math.max(20, Math.min(38, currentParams.vibrance + 22)),
            saturation: Math.max(4, Math.min(18, currentParams.saturation + 6)),
            sharpen: Math.max(20, currentParams.sharpen)
          };
          showToast("Auto: Vibrant ✨");
        } else if (mode === "bright") {
          currentParams = {
            ...currentParams,
            exposure: Math.max(-12, Math.min(36, Math.round((152 - avgLuma) * 0.48))),
            contrast: Math.max(-6, Math.min(16, currentParams.contrast + 4)),
            highlights: -18,
            shadows: 24,
            fade: Math.max(6, Math.min(14, currentParams.fade)),
            temp: Math.max(4, Math.min(14, currentParams.temp + 6)),
            vibrance: Math.max(10, Math.min(24, currentParams.vibrance + 10)),
            sharpen: Math.max(14, currentParams.sharpen)
          };
          showToast("Auto: Bright & Airy ✨");
        } else {
          currentParams = {
            ...currentParams,
            exposure: Math.round(baseExp * 0.85),
            contrast: Math.max(8, Math.min(22, currentParams.contrast + 10)),
            highlights: -12,
            shadows: 12,
            vibrance: Math.max(8, Math.min(20, currentParams.vibrance + 10)),
            sharpen: Math.max(12, currentParams.sharpen)
          };
          showToast("Auto: Natural ✨");
        }
        autoModal.classList.remove("show");
        syncAllUI();
        scheduleRender();
        pushHistory();
        haptic();
      }
      if (closeAutoBtn) closeAutoBtn.addEventListener("click", () => autoModal.classList.remove("show"));
      if (autoModal) {
        autoModal.addEventListener("click", (e) => { if (e.target === autoModal) autoModal.classList.remove("show"); });
        autoModal.querySelectorAll("[data-auto-mode]").forEach((btn) => {
          btn.addEventListener("click", () => runAutoEnhance(btn.dataset.autoMode));
        });
      }

      // ===== Presets Helpers =====
      const getAllPresets = () => [...BUILTIN_PRESETS, ...customPresets];
      function getFilteredPresets() {
        if (currentMoodFilter === "favorites") {
          const favs = library.favorites();
          return getAllPresets().filter((p) => favs.includes(p.id));
        }
        if (currentMoodFilter === "recent") {
          const map = new Map(getAllPresets().map((p) => [p.id, p]));
          return library.recent().map((id) => map.get(id)).filter(Boolean);
        }
        if (currentMoodFilter) {
          return BUILTIN_PRESETS.filter((p) => (p.mood || []).includes(currentMoodFilter));
        }
        if (currentCategory === "mine") return customPresets;
        if (currentCategory === "all") return BUILTIN_PRESETS;
        return BUILTIN_PRESETS.filter((p) => p.id === "original" || p.cat === currentCategory);
      }

      const MOOD_FILTERS = [
        { id: "", label: "All moods" }, { id: "warm", label: "Warm" },
        { id: "soft", label: "Soft" }, { id: "film", label: "Film" },
        { id: "night", label: "Night" }, { id: "mono", label: "Mono" },
        { id: "favorites", label: "★ Fav" }, { id: "recent", label: "Recent" }
      ];
      function renderMoodPills(container, onSelect) {
        if (!container) return;
        container.innerHTML = "";
        for (const m of MOOD_FILTERS) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "cat-pill" + (m.id === currentMoodFilter ? " active" : "");
          btn.textContent = m.label;
          btn.addEventListener("click", () => { currentMoodFilter = m.id; onSelect(); });
          container.appendChild(btn);
        }
      }

      function applyPreset(preset, keepStrength = false) {
        currentPresetId = preset.id;
        basePresetParams = { ...DEFAULT_PARAMS, ...preset.params };
        baseLeak = preset.leak || 0;
        baseDateStamp = Boolean(preset.dateStamp);
        library.pushRecent(preset.id);
        if (!keepStrength) presetStrength = 100;
        blendWithStrength();
        presetStatusLabel.textContent = preset.name;
        syncAllUI({ skipMobileTray: mobileTab === "presets" });
        const ms = document.getElementById("mobileStrengthSlider");
        const mv = document.getElementById("mobileStrengthVal");
        if (ms) ms.value = presetStrength;
        if (mv) mv.textContent = `${presetStrength}%`;
        updateExportFilename();
        scheduleRender();
        pushHistory();
        haptic();
      }

      function blendWithStrength() {
        const t = presetStrength / 100;
        for (const k of Object.keys(DEFAULT_PARAMS)) {
          if (k === "shadowHue" || k === "highlightHue") {
            currentParams[k] = basePresetParams[k];
          } else {
            currentParams[k] = DEFAULT_PARAMS[k] + (basePresetParams[k] - DEFAULT_PARAMS[k]) * t;
          }
        }
      }

      function formatValue(v, unit = "") {
        if (unit === "°") return `${Math.round(v)}°`;
        return v > 0 ? `+${Math.round(v)}` : `${Math.round(v)}`;
      }

      // ===== Render Desktop UI =====
      function renderCategoryPills(container, onSelect) {
        container.innerHTML = "";
        for (const cat of CATEGORIES) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "cat-pill" + (cat.id === currentCategory ? " active" : "");
          btn.textContent = cat.id === "mine" && customPresets.length ? `Mine (${customPresets.length})` : cat.label;
          btn.addEventListener("click", () => {
            currentCategory = cat.id;
            onSelect();
          });
          container.appendChild(btn);
        }
      }

      function createPresetCard(preset, isCustom) {
        const card = document.createElement("div");
        card.className = "preset-card" + (preset.id === currentPresetId ? " active" : "");
        card.dataset.id = preset.id;

        const thumb = document.createElement("canvas");
        thumb.className = "preset-thumb";
        thumb.width = thumbSourceImageData ? thumbSourceImageData.width : THUMB_WIDTH;
        thumb.height = thumbSourceImageData ? thumbSourceImageData.height : 112;
        thumb.dataset.presetThumb = preset.id;

        const labelRow = document.createElement("div");
        labelRow.className = "preset-label";
        const title = document.createElement("span");
        title.textContent = preset.name;
        title.style.overflow = "hidden";
        title.style.textOverflow = "ellipsis";
        labelRow.appendChild(title);

        const fav = document.createElement("button");
        fav.type = "button";
        const isFav = library.favorites().includes(preset.id);
        fav.className = "preset-fav" + (isFav ? " on" : "");
        fav.textContent = isFav ? "★" : "☆";
        fav.title = "Favorite";
        fav.addEventListener("click", (e) => {
          e.stopPropagation();
          library.toggleFavorite(preset.id);
          renderPresetGrids();
          if (mobileTab === "presets") renderMobileTray();
        });
        labelRow.appendChild(fav);

        if (isCustom) {
          const del = document.createElement("button");
          del.type = "button";
          del.className = "preset-del";
          del.textContent = "×";
          del.addEventListener("click", (e) => {
            e.stopPropagation();
            customPresets = customPresets.filter((p) => p.id !== preset.id);
            saveCustomPresets();
            if (currentPresetId === preset.id) applyPreset(BUILTIN_PRESETS[0]);
            renderPresetGrids();
            if (mobileTab === "presets") renderMobileTray();
            showToast(`Deleted "${preset.name}"`);
          });
          labelRow.appendChild(del);
        }

        card.append(thumb, labelRow);
        card.addEventListener("click", () => applyPreset(preset, false));
        return card;
      }

      function renderPresetGrids() {
        renderCategoryPills(categoryPillsDesktop, () => {
          renderPresetGrids();
          if (mobileTab === "presets") renderMobileTray();
        });
        renderMoodPills(moodPillsDesktop, () => {
          renderPresetGrids();
          if (mobileTab === "presets") renderMobileTray();
        });

        builtinPresetsGrid.innerHTML = "";
        const special = Boolean(currentMoodFilter);
        const list = (!special && currentCategory === "mine") ? [] : getFilteredPresets();
        for (const p of list) builtinPresetsGrid.appendChild(createPresetCard(p, p.id.startsWith("custom-")));
        if (special && !list.length) {
          builtinPresetsGrid.innerHTML = `<div style="grid-column:1/-1; font-size:11px; color:var(--text-dim); padding:6px 2px;">${currentMoodFilter === "favorites" ? "Tap ☆ on a look to favorite it." : "Nothing here yet."}</div>`;
        }

        customPresetsGrid.innerHTML = "";
        customEmptyHint.style.display = (special || customPresets.length) ? "none" : "block";
        if (!special) for (const p of customPresets) customPresetsGrid.appendChild(createPresetCard(p, true));

        renderAllThumbnails();
      }

      function renderAllThumbnails() {
        if (!thumbSourceImageData) return;
        const tw = thumbSourceImageData.width, th = thumbSourceImageData.height;
        const map = new Map(getAllPresets().map((p) => [p.id, p]));
        document.querySelectorAll("canvas[data-preset-thumb]").forEach((c) => {
          const preset = map.get(c.dataset.presetThumb);
          if (!preset) return;
          c.width = tw; c.height = th;
          const ctx = c.getContext("2d");
          const out = ctx.createImageData(tw, th);
          applyChromaGrade(thumbSourceImageData, out, { ...DEFAULT_PARAMS, ...preset.params }, { fastThumb: true });
          ctx.putImageData(out, 0, 0);
          if (CP && preset.leak) CP.drawLightLeak(ctx, tw, th, preset.leak, 98);
        });
      }

      function buildDesktopControls() {
        controlsContainer.innerHTML = "";
        for (const group of CONTROL_GROUPS) {
          const box = document.createElement("div");
          box.className = "control-group";

          const header = document.createElement("button");
          header.type = "button";
          header.className = "group-toggle";
          header.innerHTML = `<span>${group.title}</span><span class="group-chevron">▼</span>`;
          header.addEventListener("click", () => box.classList.toggle("collapsed"));

          const body = document.createElement("div");
          body.className = "group-body";

          for (const ctrl of group.controls) {
            const row = document.createElement("div");
            row.className = "slider-row";

            const top = document.createElement("div");
            top.className = "slider-top";
            const label = document.createElement("span");
            label.className = "slider-label";
            label.textContent = ctrl.label;
            label.addEventListener("dblclick", () => {
              currentParams[ctrl.key] = DEFAULT_PARAMS[ctrl.key];
              syncAllUI();
              scheduleRender();
              pushHistory();
            });
            const val = document.createElement("span");
            val.className = "slider-val";
            val.id = `val-${ctrl.key}`;
            top.append(label, val);

            const slider = document.createElement("input");
            slider.type = "range";
            slider.min = ctrl.min; slider.max = ctrl.max; slider.step = ctrl.step;
            slider.id = `slider-${ctrl.key}`;
            if (ctrl.cls) slider.classList.add(ctrl.cls);
            slider.addEventListener("input", () => {
              const prev = currentParams[ctrl.key];
              const next = Number(slider.value);
              if (prev !== 0 && next === 0) haptic();
              currentParams[ctrl.key] = next;
              val.textContent = formatValue(next, ctrl.unit);
              markEdited();
              scheduleRender();
            });
            slider.addEventListener("change", pushHistory);

            row.append(top, slider);
            body.append(row);
          }
          box.append(header, body);
          controlsContainer.append(box);
        }
      }

      function renderFrameButtons(container) {
        container.innerHTML = "";
        for (const f of FRAME_OPTIONS) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "frame-chip" + (f.id === currentFrame ? " active" : "");
          btn.textContent = f.label;
          btn.addEventListener("click", () => {
            currentFrame = f.id;
            updateFrameUI();
            pushHistory();
            haptic();
          });
          container.appendChild(btn);
        }
      }

      function updateFrameUI() {
        viewport.classList.remove("frame-white", "frame-polaroid", "frame-black");
        if (currentFrame !== "none") viewport.classList.add(`frame-${currentFrame}`);
        renderFrameButtons(frameRowDesktop);
        if (mobileTab === "export") renderMobileTray();
        fitCanvasDisplay();
      }

      // Guarantee exact pixel-fit for both vertical & landscape photos in ANY orientation
      function fitCanvasDisplay() {
        if (!previewCanvas.width || !previewCanvas.height || !canvasWrap) return;
        const wrapStyle = getComputedStyle(canvasWrap);
        const padX = (parseFloat(wrapStyle.paddingLeft) || 0) + (parseFloat(wrapStyle.paddingRight) || 0);
        const padY = (parseFloat(wrapStyle.paddingTop) || 0) + (parseFloat(wrapStyle.paddingBottom) || 0);

        const vpStyle = getComputedStyle(viewport);
        const frameX = (parseFloat(vpStyle.paddingLeft) || 0) + (parseFloat(vpStyle.paddingRight) || 0);
        const frameY = (parseFloat(vpStyle.paddingTop) || 0) + (parseFloat(vpStyle.paddingBottom) || 0);

        const rect = canvasWrap.getBoundingClientRect();
        const availW = Math.max(40, Math.floor(rect.width - padX - frameX));
        const availH = Math.max(40, Math.floor(rect.height - padY - frameY));

        const ratio = previewCanvas.width / previewCanvas.height;
        let w = availW;
        let h = w / ratio;
        if (h > availH) {
          h = availH;
          w = h * ratio;
        }
        if (w > availW) {
          w = availW;
          h = w / ratio;
        }
        const fw = Math.max(1, Math.floor(w));
        const fh = Math.max(1, Math.floor(h));
        canvasInner.style.width = `${fw}px`;
        canvasInner.style.height = `${fh}px`;
        previewCanvas.style.width = `${fw}px`;
        previewCanvas.style.height = `${fh}px`;
      }

      // ===== Render Mobile Bottom Dock Tray =====
      function renderMobileTray() {
        mobileTray.innerHTML = "";

        if (mobileTab === "presets") {
          const pills = document.createElement("div");
          pills.className = "cat-pills";
          renderCategoryPills(pills, renderMobileTray);
          const moodPills = document.createElement("div");
          moodPills.className = "cat-pills";
          renderMoodPills(moodPills, renderMobileTray);
          const suggestBtn = document.createElement("button");
          suggestBtn.type = "button";
          suggestBtn.className = "suggest-chip";
          suggestBtn.style.margin = "0 12px";
          suggestBtn.textContent = "✨ For This Photo";
          const suggestRow = document.createElement("div");
          suggestRow.className = "suggest-row";
          suggestRow.style.padding = "0 12px";
          suggestBtn.addEventListener("click", () => renderSuggestions(suggestRow));

          const strengthBar = document.createElement("div");
          strengthBar.className = "mobile-strength-bar";
          strengthBar.innerHTML = `<span>Strength</span>`;
          const sInput = document.createElement("input");
          sInput.id = "mobileStrengthSlider";
          sInput.type = "range"; sInput.min = 0; sInput.max = 100; sInput.value = presetStrength;
          const sVal = document.createElement("span");
          sVal.id = "mobileStrengthVal";
          sVal.className = "slider-val";
          sVal.textContent = `${presetStrength}%`;
          sInput.addEventListener("input", () => {
            presetStrength = Number(sInput.value);
            sVal.textContent = `${presetStrength}%`;
            strengthSlider.value = presetStrength;
            valStrength.textContent = `${presetStrength}%`;
            blendWithStrength();
            scheduleRender();
          });
          sInput.addEventListener("change", pushHistory);
          strengthBar.append(sInput, sVal);

          const strip = document.createElement("div");
          strip.className = "filmstrip";
          const list = getFilteredPresets();
          if (list.length === 0) {
            strip.innerHTML = `<div style="font-size:11.5px; color:var(--text-dim); padding:18px 8px;">No custom presets yet. Save one from the <b>Frame</b> tab.</div>`;
          } else {
            for (const p of list) {
              strip.appendChild(createPresetCard(p, p.id.startsWith("custom-")));
            }
          }

          mobileTray.append(pills, moodPills, suggestBtn, suggestRow, strengthBar, strip);
          setTimeout(renderAllThumbnails, 0);
          return;
        }

        if (mobileTab === "pro") {
          const wrap = document.createElement("div");
          wrap.style.cssText = "overflow-y:auto;max-height:46vh;padding:4px 2px;";
          buildFase2Panel(wrap);
          mobileTray.appendChild(wrap);
          return;
        }

        if (mobileTab === "export") {
          const wrap = document.createElement("div");
          wrap.className = "mobile-export-tray";

          const fLabel = document.createElement("div");
          fLabel.style.cssText = "font-size:10.5px; color:var(--text-muted); font-weight:650; text-transform:uppercase; letter-spacing:0.06em;";
          fLabel.textContent = "Film Frame Border";
          const fRow = document.createElement("div");
          fRow.className = "frame-row";
          renderFrameButtons(fRow);

          const actRow = document.createElement("div");
          actRow.className = "export-actions-row";
          const saveBtn = document.createElement("button");
          saveBtn.className = "btn";
          saveBtn.textContent = "+ Save Look";
          saveBtn.addEventListener("click", openSaveModal);
          const shareBtn = document.createElement("button");
          shareBtn.className = "btn";
          shareBtn.textContent = "Share";
          shareBtn.addEventListener("click", shareFullResolution);
          const dlBtn = document.createElement("button");
          dlBtn.className = "btn btn-primary";
          dlBtn.textContent = "Download";
          dlBtn.addEventListener("click", exportFullResolution);
          actRow.append(saveBtn, shareBtn, dlBtn);

          const sizeSel = document.createElement("select");
          sizeSel.className = "select";
          sizeSel.setAttribute("aria-label", "Export size");
          sizeSel.innerHTML = `<option value="full">Full Size</option><option value="ig-45">Instagram 4:5 · 1080×1350</option><option value="square">Square 1:1 · 1080×1080</option><option value="story">Story 9:16 · 1080×1920</option>`;
          sizeSel.value = exportSizePresetId;
          sizeSel.addEventListener("change", () => setExportSizePreset(sizeSel.value));

          const recipeRow = document.createElement("div");
          recipeRow.className = "export-actions-row";
          const copyR = document.createElement("button");
          copyR.className = "btn"; copyR.textContent = "Copy Recipe";
          copyR.addEventListener("click", copyRecipeCode);
          const importR = document.createElement("button");
          importR.className = "btn"; importR.textContent = "Import Recipe";
          importR.addEventListener("click", importRecipeCode);
          recipeRow.append(copyR, importR);

          wrap.append(fLabel, fRow, sizeSel, actRow, recipeRow);
          mobileTray.appendChild(wrap);
          return;
        }

        // Parameter Adjustment Tab (Light / Color / Split Tone / FX)
        const group = CONTROL_GROUPS.find((g) => g.id === mobileTab);
        if (!group) return;
        const activeKey = mobileActiveTool[mobileTab] || group.controls[0].key;
        const activeCtrl = group.controls.find((c) => c.key === activeKey) || group.controls[0];

        const sliderWrap = document.createElement("div");
        sliderWrap.className = "mobile-active-slider";
        const top = document.createElement("div");
        top.className = "slider-top";
        const lbl = document.createElement("span");
        lbl.className = "slider-label";
        lbl.style.color = "var(--text)";
        lbl.style.fontWeight = "650";
        lbl.textContent = activeCtrl.label;
        const valEl = document.createElement("span");
        valEl.className = "slider-val";
        valEl.style.color = "var(--accent)";
        valEl.textContent = formatValue(currentParams[activeCtrl.key], activeCtrl.unit);
        valEl.title = "Tap to reset";
        valEl.addEventListener("click", () => {
          currentParams[activeCtrl.key] = DEFAULT_PARAMS[activeCtrl.key];
          syncAllUI();
          scheduleRender();
          pushHistory();
          haptic();
        });
        top.append(lbl, valEl);

        const sInput = document.createElement("input");
        sInput.type = "range";
        sInput.min = activeCtrl.min; sInput.max = activeCtrl.max; sInput.step = activeCtrl.step;
        sInput.value = currentParams[activeCtrl.key];
        if (activeCtrl.cls) sInput.classList.add(activeCtrl.cls);
        sInput.addEventListener("input", () => {
          const prev = currentParams[activeCtrl.key];
          const next = Number(sInput.value);
          if (prev !== 0 && next === 0) haptic();
          currentParams[activeCtrl.key] = next;
          valEl.textContent = formatValue(next, activeCtrl.unit);
          const chipVal = document.querySelector(`.tool-chip[data-key="${activeCtrl.key}"] .tool-chip-val`);
          if (chipVal) chipVal.textContent = formatValue(next, activeCtrl.unit);
          const chip = document.querySelector(`.tool-chip[data-key="${activeCtrl.key}"]`);
          if (chip) chip.classList.toggle("modified", Math.round(next) !== DEFAULT_PARAMS[activeCtrl.key]);
          markEdited();
          scheduleRender();
        });
        sInput.addEventListener("change", pushHistory);
        sliderWrap.append(top, sInput);

        const chips = document.createElement("div");
        chips.className = "tool-chips";
        for (const c of group.controls) {
          const chip = document.createElement("button");
          chip.type = "button";
          chip.className = "tool-chip"
            + (c.key === activeCtrl.key ? " active" : "")
            + (Math.round(currentParams[c.key]) !== DEFAULT_PARAMS[c.key] ? " modified" : "");
          chip.dataset.key = c.key;
          chip.innerHTML = `<span>${c.label}</span><span class="tool-chip-val">${formatValue(currentParams[c.key], c.unit)}</span>`;
          chip.addEventListener("click", () => {
            mobileActiveTool[mobileTab] = c.key;
            renderMobileTray();
          });
          chips.appendChild(chip);
        }

        mobileTray.append(sliderWrap, chips);
      }

      function markEdited() {
        const active = getAllPresets().find((p) => p.id === currentPresetId);
        presetStatusLabel.textContent = active ? `${active.name} *` : "Custom";
        updateExportFilename();
      }

      function syncAllUI(opts = {}) {
        for (const g of CONTROL_GROUPS) {
          for (const c of g.controls) {
            const s = document.getElementById(`slider-${c.key}`);
            const v = document.getElementById(`val-${c.key}`);
            if (s) s.value = currentParams[c.key];
            if (v) v.textContent = formatValue(currentParams[c.key], c.unit);
          }
        }
        strengthSlider.value = presetStrength;
        valStrength.textContent = `${presetStrength}%`;
        document.querySelectorAll(".preset-card").forEach((el) => {
          el.classList.toggle("active", el.dataset.id === currentPresetId);
        });
        if (!opts.skipMobileTray) renderMobileTray();
      }

      // ===== Rendering =====
      function scheduleRender() {
        if (rafId) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(renderMainCanvas);
      }

      function renderMainCanvas() {
        rafId = null;
        if (!previewSourceImageData) return;
        const p = holdingBefore ? DEFAULT_PARAMS : currentParams;
        const out = previewCtx.createImageData(previewSourceImageData.width, previewSourceImageData.height);
        applyChromaGrade(previewSourceImageData, out, p);
        if (!holdingBefore) applyFase2(out, true);
        previewCtx.putImageData(out, 0, 0);
        if (CP && !holdingBefore) {
          const w = previewSourceImageData.width, h = previewSourceImageData.height;
          if (baseLeak) CP.drawLightLeak(previewCtx, w, h, baseLeak * presetStrength / 100, 98);
          if (baseDateStamp && presetStrength > 0) CP.drawDateStamp(previewCtx, w, h);
        }
        if (showHistogram) renderHistogram(out);
      }

      function loadImageObject(img, fileName) {
        originalImage = img;
        originalWidth = img.naturalWidth || img.width;
        originalHeight = img.naturalHeight || img.height;
        originalFileName = (fileName || "Photo").replace(/\.[^.]+$/, "");

        fileNameLabel.textContent = originalFileName;
        dimsLabel.textContent = `${originalWidth} × ${originalHeight}`;
        emptyState.classList.add("hidden");

        const scale = Math.min(1, MAX_PREVIEW_DIM / Math.max(originalWidth, originalHeight));
        const pw = Math.max(1, Math.round(originalWidth * scale));
        const ph = Math.max(1, Math.round(originalHeight * scale));

        const srcC = document.createElement("canvas");
        srcC.width = pw; srcC.height = ph;
        const srcCtx = srcC.getContext("2d", { willReadFrequently: true });
        srcCtx.drawImage(img, 0, 0, pw, ph);
        previewSourceImageData = srcCtx.getImageData(0, 0, pw, ph);
        resetBrushMask(pw, ph);

        previewCanvas.width = pw; previewCanvas.height = ph;
        originalCanvas.width = pw; originalCanvas.height = ph;
        originalCtx.drawImage(img, 0, 0, pw, ph);

        const tScale = THUMB_WIDTH / Math.max(originalWidth, originalHeight);
        const tw = Math.max(32, Math.round(originalWidth * tScale));
        const th = Math.max(24, Math.round(originalHeight * tScale));
        const tC = document.createElement("canvas");
        tC.width = tw; tC.height = th;
        const tCtx = tC.getContext("2d", { willReadFrequently: true });
        tCtx.drawImage(img, 0, 0, tw, th);
        thumbSourceImageData = tCtx.getImageData(0, 0, tw, th);

        renderAllThumbnails();
        updateExportFilename();
        fitCanvasDisplay();
        requestAnimationFrame(() => {
          fitCanvasDisplay();
          setTimeout(fitCanvasDisplay, 80);
        });
        scheduleRender();
        renderSuggestions(suggestRowDesktop, true);
      }

      // Clean minimalist studio color-grading swatch solely for preset thumbnails before a photo is opened
      function initEmptyThumbSwatches() {
        const c = document.createElement("canvas");
        c.width = 160; c.height = 120;
        const ctx = c.getContext("2d");
        const grad = ctx.createLinearGradient(0, 0, 160, 120);
        grad.addColorStop(0, "#102a43");
        grad.addColorStop(0.35, "#2b6cb0");
        grad.addColorStop(0.62, "#d69e6e");
        grad.addColorStop(1, "#f6d5a4");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 160, 120);

        const glow = ctx.createRadialGradient(112, 42, 4, 112, 42, 58);
        glow.addColorStop(0, "rgba(255,248,232,0.85)");
        glow.addColorStop(0.4, "rgba(245,158,11,0.28)");
        glow.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, 160, 120);

        // Subtle botanical/shadow strip for contrast preview
        const sh = ctx.createLinearGradient(0, 82, 0, 120);
        sh.addColorStop(0, "rgba(10,16,24,0)");
        sh.addColorStop(1, "rgba(8,12,18,0.75)");
        ctx.fillStyle = sh;
        ctx.fillRect(0, 82, 160, 38);

        thumbSourceImageData = ctx.getImageData(0, 0, 160, 120);
        renderAllThumbnails();
      }

      // ===== HEIC / HEIF Local Support (self-hosted lazy decoder, 100% private) =====
      let heicLibPromise = null;
      function isHeicFile(file) {
        if (!file) return false;
        const t = String(file.type || "").toLowerCase();
        const n = String(file.name || "").toLowerCase();
        return t === "image/heic" || t === "image/heif" || /\.(heic|heif)$/.test(n);
      }
      function isSupportedImageFile(file) {
        if (!file) return false;
        return Boolean(file.type && file.type.startsWith("image/")) || /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(file.name || "");
      }
      function ensureHeic2Any() {
        if (window.heic2any) return Promise.resolve(window.heic2any);
        if (heicLibPromise) return heicLibPromise;
        heicLibPromise = new Promise((resolve, reject) => {
          const s = document.createElement("script");
          s.src = "./vendor/heic2any.min.js";
          s.onload = () => window.heic2any ? resolve(window.heic2any) : reject(new Error("heic2any missing"));
          s.onerror = () => { heicLibPromise = null; reject(new Error("Could not load local HEIC decoder")); };
          document.head.appendChild(s);
        });
        return heicLibPromise;
      }
      async function decodeHeicToJpegFile(file) {
        showToast(`Converting HEIC (EXIF/P3 stripped): ${file.name}…`);
        const converter = await ensureHeic2Any();
        const result = await converter({ blob: file, toType: "image/jpeg", quality: 0.96 });
        const blob = Array.isArray(result) ? result[0] : result;
        const jpegName = String(file.name || "photo.heic").replace(/\.(heic|heif)$/i, "") + ".jpg";
        return new File([blob], jpegName, { type: "image/jpeg" });
      }
      function loadImgFromUrl(url) {
        return new Promise((resolve, reject) => {
          const im = new Image();
          im.onload = () => resolve(im);
          im.onerror = () => reject(new Error("decode"));
          im.src = url;
        });
      }
      async function loadImageWithHeicFallback(file) {
        let activeFile = file;
        let url = URL.createObjectURL(activeFile);
        try {
          const img = await loadImgFromUrl(url);
          return { img, url, file: activeFile };
        } catch (err) {
          URL.revokeObjectURL(url);
          if (!isHeicFile(file)) throw err;
          activeFile = await decodeHeicToJpegFile(file);
          url = URL.createObjectURL(activeFile);
          const img = await loadImgFromUrl(url);
          return { img, url, file: activeFile };
        }
      }

      async function handleFile(file) {
        if (!isSupportedImageFile(file)) { showToast("Choose a JPG, PNG, WebP, or HEIC image."); return; }
        if (file.size > MAX_FILE_BYTES) { showToast("File too large (max 100 MB)."); return; }
        try {
          const res = await loadImageWithHeicFallback(file);
          loadImageObject(res.img, res.file.name);
          showToast(`Loaded ${res.file.name}`);
        } catch (err) {
          console.error("Image decode failed:", err);
          const msg = err && err.message ? String(err.message).slice(0, 70) : "";
          showToast(isHeicFile(file) ? `Could not decode HEIC${msg ? `: ${msg}` : "."}` : "Could not decode image.");
        }
      }

      function setExportSizePreset(id) {
        exportSizePresetId = id || "full";
        if (exportSizePreset) exportSizePreset.value = exportSizePresetId;
        if (batchExportSize) batchExportSize.value = exportSizePresetId;
        updateExportFilename();
      }
      function exportTarget(sw, sh, frame) {
        if (exportSizePresetId !== "full" && CP) {
          const t = CP.exportSize(sw, sh, exportSizePresetId);
          return { w: t.w, h: t.h, scaled: false, crop: true, aspect: t.aspect };
        }
        const c = cappedExportSize(sw, sh, frame);
        return { w: c.w, h: c.h, scaled: c.scaled, crop: false };
      }
      function drawSource(ctx, img, sw, sh, ew, eh, crop, aspect) {
        if (!crop) { ctx.drawImage(img, 0, 0, ew, eh); return; }
        let cw = sw, ch = Math.round(sw / aspect);
        if (ch > sh) { ch = sh; cw = Math.round(sh * aspect); }
        ctx.drawImage(img, Math.round((sw - cw) / 2), Math.round((sh - ch) / 2), cw, ch, 0, 0, ew, eh);
      }
      function drawLookEffects(ctx, w, h, leak, dateStamp, strength) {
        if (!CP) return;
        if (leak) CP.drawLightLeak(ctx, w, h, leak * (strength == null ? 100 : strength) / 100, 98);
        if (dateStamp && (strength == null || strength > 0)) CP.drawDateStamp(ctx, w, h);
      }

      // ===== For This Photo (analisis statistik lokal tanpa upload / tanpa token) =====
      function photoStats() {
        if (!previewSourceImageData) return null;
        const d = previewSourceImageData.data;
        let sum = 0, sumSq = 0, satSum = 0, warmSum = 0;
        let skin = 0, dark = 0, bright = 0, green = 0, blue = 0, count = 0;
        for (let i = 0; i < d.length; i += 48) {
          const r = d[i], g = d[i + 1], b = d[i + 2];
          const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
          const sat = mx - mn;
          sum += luma; sumSq += luma * luma;
          satSum += sat;
          warmSum += (r - b);
          if (luma < 48) dark++;
          else if (luma > 215) bright++;
          // Simple skin-tone detector (RGB rule)
          if (r > 95 && g > 40 && b > 20 && r > g && r > b && (r - g) > 12 && (mx - mn) > 15) skin++;
          // Nature greens & sky/water blues
          if (g > r + 14 && g > b + 8 && g > 55) green++;
          if (b > r + 18 && b >= g - 4 && b > 60) blue++;
          count++;
        }
        if (!count) return null;
        const mean = sum / count;
        return {
          brightness: mean,
          contrast: Math.sqrt(Math.max(0, sumSq / count - mean * mean)),
          saturation: satSum / count,
          warmth: Math.max(-100, Math.min(100, (warmSum / count) * 0.75)),
          skinRatio: skin / count,
          darkRatio: dark / count,
          brightRatio: bright / count,
          greenRatio: green / count,
          blueRatio: blue / count
        };
      }
      function renderSuggestions(container, silent) {
        if (!container) return;
        const stats = photoStats();
        if (!stats || !CP) { if (!silent) showToast("Open a photo first."); return; }
        const suggestions = CP.suggestLooks(stats);
        container.innerHTML = "";
        if (suggestions.length && suggestions[0].scene) {
          const badge = document.createElement("span");
          badge.style.cssText = "width:100%; font-size:10px; font-weight:700; letter-spacing:0.05em; text-transform:uppercase; color:var(--teal); margin-bottom:2px;";
          badge.textContent = `Detected: ${suggestions[0].scene}`;
          container.appendChild(badge);
        }
        for (const sug of suggestions) {
          const preset = getAllPresets().find((p) => p.id === sug.id);
          if (!preset) continue;
          const chip = document.createElement("button");
          chip.type = "button";
          chip.className = "suggest-chip";
          const pct = sug.strength || 85;
          chip.textContent = `${preset.name} · ${pct}%`;
          chip.title = sug.reason || "";
          chip.addEventListener("click", () => {
            presetStrength = pct;
            applyPreset(preset, true);
            showToast(sug.reason ? `${preset.name}: ${sug.reason}` : `${preset.name} applied`);
          });
          container.appendChild(chip);
        }
        if (!silent && suggestions[0] && suggestions[0].reason) {
          showToast(`${suggestions[0].scene}: ${suggestions[0].reason}`);
        }
      }

      // ===== Recipe Code (share/import edit utuh) =====
      async function copyRecipeCode() {
        if (!CP) { showToast("Recipe unavailable."); return; }
        const active = getAllPresets().find((p) => p.id === currentPresetId);
        const code = CP.encodeRecipe({
          name: active ? active.name : "My Recipe",
          look: currentPresetId,
          strength: presetStrength,
          params: { ...basePresetParams, leak: baseLeak, dateStamp: baseDateStamp },
          edit: { ...currentParams, leak: baseLeak, dateStamp: baseDateStamp }
        });
        try { await navigator.clipboard.writeText(code); showToast("Recipe code copied"); }
        catch { window.prompt("Copy this recipe code:", code); }
      }
      function importRecipeCode() {
        if (!CP) { showToast("Recipe unavailable."); return; }
        const code = window.prompt("Paste recipe code (CHROMA1....):");
        if (!code) return;
        try {
          const r = CP.decodeRecipe(code.trim());
          basePresetParams = sanitizeParams(r.params);
          baseLeak = r.params.leak || 0;
          baseDateStamp = Boolean(r.params.dateStamp);
          presetStrength = r.strength;
          if (r.edit) currentParams = sanitizeParams(r.edit);
          else blendWithStrength();
          const mappedLook = resolvePresetAlias(r.look);
          currentPresetId = getAllPresets().some((p) => p.id === mappedLook) ? mappedLook : "recipe-import";
          presetStatusLabel.textContent = r.name;
          library.pushRecent(currentPresetId);
          syncAllUI();
          updateExportFilename();
          scheduleRender();
          pushHistory();
          showToast(`Recipe "${r.name}" applied — + Save to keep`);
        } catch { showToast("Invalid recipe code."); }
      }

      function updateExportFilename() {
        const extMap = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
        const ext = extMap[exportFormat.value] || "jpg";
        const active = getAllPresets().find((p) => p.id === currentPresetId);
        const safe = (active ? active.name : "Edit").replace(/\s+/g, "_").replace(/[^a-zA-Z0-9_&-]/g, "");
        const base = originalFileName === "Sample_Scene" ? "Chroma" : `${originalFileName}_Chroma`;
        const sizeSuffix = exportSizePresetId !== "full" ? `_${exportSizePresetId}` : "";
        const full = `${base}_${safe}${sizeSuffix}.${ext}`;
        exportPreviewName.textContent = full;
        const resNote = document.getElementById("exportResNote");
        if (resNote && originalWidth && originalHeight) {
          const t = exportTarget(originalWidth, originalHeight, currentFrame);
          const mp = (t.w * t.h) / 1e6;
          let estMb = 0;
          if (exportFormat.value === "image/png") estMb = mp * 2.2;
          else if (exportFormat.value === "image/webp") estMb = mp * (0.28 * (Number(exportQuality.value) / 96));
          else estMb = mp * (0.52 * (Number(exportQuality.value) / 96));
          const warn = exportFormat.value === "image/png" && mp > 15 ? " (large file)" : "";
          resNote.textContent = `${t.w}×${t.h} (~${mp.toFixed(1)} MP) · est. ~${estMb.toFixed(1)} MB${warn}`;
        }
        return full;
      }

      function renderFullCanvasToBlob(cb) {
        if (!originalImage) return cb(null, "");
        const { w: ew, h: eh, scaled, crop, aspect } = exportTarget(originalWidth, originalHeight, currentFrame);
        if (scaled) showToast(`Large photo exported at ${ew}×${eh} (device memory limit).`);
        else if (crop && (ew > originalWidth || eh > originalHeight)) showToast(`Source smaller than target — upscaled to ${ew}×${eh}.`);
        const baseC = document.createElement("canvas");
        try {
          baseC.width = ew; baseC.height = eh;
          const bCtx = baseC.getContext("2d", { willReadFrequently: true });
          bCtx.imageSmoothingEnabled = true;
          bCtx.imageSmoothingQuality = "high";
          drawSource(bCtx, originalImage, originalWidth, originalHeight, ew, eh, crop, aspect);
          const srcData = bCtx.getImageData(0, 0, ew, eh);
          const dstData = bCtx.createImageData(ew, eh);
          applyChromaGrade(srcData, dstData, currentParams);
          applyFase2(dstData, true);
          bCtx.putImageData(dstData, 0, 0);
          drawLookEffects(bCtx, ew, eh, baseLeak, baseDateStamp, presetStrength);
        } catch { releaseCanvas(baseC); return cb(null, ""); }

        let outCanvas = baseC;
        if (currentFrame !== "none") {
          const pad = Math.round(Math.min(ew, eh) * 0.045);
          const bottomPad = currentFrame === "polaroid" ? Math.round(pad * 2.8) : pad;
          outCanvas = document.createElement("canvas");
          outCanvas.width = ew + pad * 2;
          outCanvas.height = eh + pad + bottomPad;
          const oCtx = outCanvas.getContext("2d");
          oCtx.fillStyle = currentFrame === "black" ? "#050507" : "#f8f7f4";
          oCtx.fillRect(0, 0, outCanvas.width, outCanvas.height);
          oCtx.drawImage(baseC, pad, pad);
          releaseCanvas(baseC);
        }

        const mime = exportFormat.value;
        const quality = Number(exportQuality.value) / 100;
        const filename = updateExportFilename();
        outCanvas.toBlob((blob) => { releaseCanvas(outCanvas); cb(blob, filename); }, mime, mime === "image/png" ? undefined : quality);
      }

      function exportFullResolution() {
        downloadBtn.disabled = true;
        renderFullCanvasToBlob((blob, filename) => {
          downloadBtn.disabled = false;
          if (!blob) { showToast("Export failed."); return; }
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url; a.download = filename;
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          showToast(`Saved ${filename}`);
        });
      }

      function shareFullResolution() {
        renderFullCanvasToBlob(async (blob, filename) => {
          if (!blob) { showToast("Share failed."); return; }
          const file = new File([blob], filename, { type: blob.type });
          if (navigator.canShare && navigator.canShare({ files: [file] })) {
            try { await navigator.share({ files: [file], title: "Chroma Studio by Vive" }); }
            catch {}
          } else {
            exportFullResolution();
          }
        });
      }

      function updateSplitUI() {
        canvasInner.classList.toggle("split-active", splitMode);
        splitBtn.classList.toggle("active", splitMode);
        const pct = Math.max(2, Math.min(98, splitPosition * 100));
        originalCanvas.style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
        compareDivider.style.left = `${pct}%`;
      }

      function openSaveModal() {
        presetNameInput.value = "";
        saveModal.classList.add("show");
        setTimeout(() => presetNameInput.focus(), 60);
      }

      // ===== Batch Photo Editing Logic =====
      function saveCurrentEditsToBatchItem() {
        if (activeBatchIndex < 0 || !batchItems[activeBatchIndex]) return;
        const item = batchItems[activeBatchIndex];
        item.params = { ...currentParams };
        item.base = { ...basePresetParams };
        item.presetId = currentPresetId;
        item.strength = presetStrength;
        item.frame = currentFrame;
        item.leak = baseLeak;
        item.dateStamp = baseDateStamp;
      }

      // Batch items keep only the File + object URL; the full-res Image is
      // decoded on demand and released after use (memory, bug 7).
      function ensureItemImage(item) {
        if (item.img) return Promise.resolve(item.img);
        return new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => { item.img = img; resolve(img); };
          img.onerror = () => reject(new Error("decode"));
          img.src = item.url;
        });
      }
      function releaseItemImage(item) {
        if (item && item.url && item.img) { item.img.src = ""; item.img = null; }
      }
      function resolvePresetAlias(id) {
        return (CP && CP.resolvePresetId) ? CP.resolvePresetId(id) : id;
      }
      function makeThumbBlobUrl(canvas) {
        return new Promise((resolve) => {
          canvas.toBlob((blob) => {
            resolve(blob ? URL.createObjectURL(blob) : "");
          }, "image/jpeg", 0.72);
        });
      }
      function disposeBatchItem(item) {
        releaseItemImage(item);
        if (item && item.url) { URL.revokeObjectURL(item.url); item.url = null; }
        if (item && item.thumbUrl && item.thumbUrl.startsWith("blob:")) {
          URL.revokeObjectURL(item.thumbUrl);
          item.thumbUrl = "";
        }
      }

      async function selectBatchItem(idx) {
        if (idx < 0 || idx >= batchItems.length) return;
        saveCurrentEditsToBatchItem();
        activeBatchIndex = idx;
        const item = batchItems[idx];
        currentParams = { ...item.params };
        basePresetParams = { ...item.base };
        currentPresetId = item.presetId;
        presetStrength = item.strength;
        currentFrame = item.frame || "none";
        baseLeak = item.leak || 0;
        baseDateStamp = Boolean(item.dateStamp);
        const activePreset = getAllPresets().find((p) => p.id === currentPresetId);
        presetStatusLabel.textContent = activePreset ? activePreset.name : "Custom";
        try { await ensureItemImage(item); } catch { showToast(`Could not decode ${item.name}`); return; }
        if (idx !== activeBatchIndex) return;
        loadImageObject(item.img, item.name);
        updateFrameUI();
        syncAllUI();
        updateBatchUI();
      }

      function handleFiles(fileList) {
        const raw = Array.from(fileList || []).filter(isSupportedImageFile);
        const files = raw.filter((f) => f.size <= MAX_FILE_BYTES);
        if (files.length < raw.length) showToast("Skipped file(s) over 100 MB.");
        if (!files.length) { showToast("Choose JPG, PNG, WebP, or HEIC image(s)."); return; }

        if (files.length === 1 && batchItems.length === 0) {
          handleFile(files[0]);
          return;
        }

        // Preserve current edits first
        saveCurrentEditsToBatchItem();

        // If user already had a single photo open (not yet in batchItems), keep it as #1
        if (batchItems.length === 0 && originalImage) {
          const tc0 = document.createElement("canvas");
          tc0.width = 96; tc0.height = 96;
          const tctx0 = tc0.getContext("2d");
          const iw0 = originalWidth, ih0 = originalHeight;
          const side0 = Math.min(iw0, ih0);
          tctx0.drawImage(originalImage, (iw0 - side0) / 2, (ih0 - side0) / 2, side0, side0, 0, 0, 96, 96);
          const seedItem = {
            id: `b-seed-${Date.now()}`,
            name: originalFileName,
            width: iw0,
            height: ih0,
            img: originalImage,
            thumbUrl: "",
            params: { ...currentParams },
            base: { ...basePresetParams },
            presetId: currentPresetId,
            strength: presetStrength,
            frame: currentFrame,
            leak: baseLeak,
            dateStamp: baseDateStamp,
            status: "ready"
          };
          makeThumbBlobUrl(tc0).then((u) => { seedItem.thumbUrl = u; releaseCanvas(tc0); updateBatchUI(); });
          batchItems.push(seedItem);
          activeBatchIndex = 0;
        }

        const room = Math.max(0, MAX_BATCH_ITEMS - batchItems.length);
        const accepted = files.slice(0, room);
        if (accepted.length < files.length) showToast(`Batch capped at ${MAX_BATCH_ITEMS} photos.`);
        const startIdx = batchItems.length;
        const baseLook = {
          params: { ...currentParams },
          base: { ...basePresetParams },
          presetId: currentPresetId,
          strength: presetStrength,
          frame: currentFrame,
          leak: baseLeak,
          dateStamp: baseDateStamp
        };

        // Sequential load: deterministic order, failures counted (bugs 2+3) + HEIC fallback.
        (async () => {
          let added = 0, failed = 0;
          for (const rawFile of accepted) {
            let url = null;
            try {
              const res = await loadImageWithHeicFallback(rawFile);
              url = res.url;
              const img = res.img;
              const file = res.file;
              const tc = document.createElement("canvas");
              tc.width = 96; tc.height = 96;
              const tctx = tc.getContext("2d");
              const iw = img.naturalWidth, ih = img.naturalHeight;
              const side = Math.min(iw, ih);
              tctx.drawImage(img, (iw - side) / 2, (ih - side) / 2, side, side, 0, 0, 96, 96);
              const thumbUrl = await makeThumbBlobUrl(tc);
              batchItems.push({
                id: `b-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                name: file.name, width: iw, height: ih,
                file, url, img: null,
                thumbUrl,
                params: { ...baseLook.params }, base: { ...baseLook.base },
                presetId: baseLook.presetId, strength: baseLook.strength,
                frame: baseLook.frame, leak: baseLook.leak, dateStamp: baseLook.dateStamp, status: "ready"
              });
              releaseCanvas(tc);
              img.src = ""; // release decoded full-res bitmap
              added++;
              if (added === 1 && startIdx === 0) { activeBatchIndex = -1; selectBatchItem(0); }
              else updateBatchUI();
            } catch {
              if (url) URL.revokeObjectURL(url);
              failed++;
            }
          }
          updateBatchUI();
          if (added) showToast(`Added ${added} photo(s) to Batch${failed ? `, ${failed} failed (HEIC/corrupt)` : ""}`);
          else if (failed) showToast(`Could not decode ${failed} photo(s) — HEIC may need conversion.`);
        })();
      }

      function applyCurrentLookToAll() {
        if (!batchItems.length) { showToast("Add photos to Batch first."); return; }
        saveCurrentEditsToBatchItem();
        for (const item of batchItems) {
          item.params = { ...currentParams };
          item.base = { ...basePresetParams };
          item.presetId = currentPresetId;
          item.strength = presetStrength;
          item.frame = currentFrame;
          item.leak = baseLeak;
          item.dateStamp = baseDateStamp;
          item.status = "ready";
        }
        updateBatchUI();
        haptic();
        const presetName = (getAllPresets().find((p) => p.id === currentPresetId) || {}).name || "Current Look";
        showToast(`Applied "${presetName}" to all ${batchItems.length} photos`);
      }

      function gradedThumb(item, cb) {
        const key = JSON.stringify(item.params) + "|" + (item.leak || 0);
        if (item._gridKey === key && item._gridThumb) { cb(item._gridThumb); return; }
        const img = new Image();
        img.onload = () => {
          try {
            const c = document.createElement("canvas");
            c.width = 96; c.height = 96;
            const ctx = c.getContext("2d", { willReadFrequently: true });
            ctx.drawImage(img, 0, 0, 96, 96);
            const src = ctx.getImageData(0, 0, 96, 96);
            const out = ctx.createImageData(96, 96);
            applyChromaGrade(src, out, { ...DEFAULT_PARAMS, ...item.params }, { fastThumb: true });
            ctx.putImageData(out, 0, 0);
            if (CP && item.leak) CP.drawLightLeak(ctx, 96, 96, item.leak, 98);
            item._gridKey = key;
            item._gridThumb = c.toDataURL("image/jpeg", 0.78);
            releaseCanvas(c);
            cb(item._gridThumb);
          } catch { cb(null); }
        };
        img.onerror = () => cb(null);
        img.src = item.thumbUrl;
      }

      function updateBatchUI() {
        const count = batchItems.length;
        batchCountBadge.textContent = count;
        batchCountBadge.classList.toggle("show", count > 0);
        batchStrip.classList.toggle("show", count > 1);
        requestAnimationFrame(fitCanvasDisplay);
        batchSubtitle.textContent = count
          ? `${count} photo(s) in queue — click any photo to tweak individually.`
          : "Load 10, 20, or more photos and export all at full resolution.";
        batchExportAllBtn.disabled = count === 0 || batchRunning;
        batchExportAllBtn.textContent = count ? `Export All (${count})` : "Export All";
        batchApplyAllBtn.disabled = count === 0 || batchRunning;
        batchClearBtn.disabled = batchRunning;

        // Horizontal quick strip under canvas (pure DOM API — no innerHTML)
        batchStrip.innerHTML = "";
        batchItems.forEach((item, idx) => {
          const el = document.createElement("div");
          el.className = "batch-thumb-item" + (idx === activeBatchIndex ? " active" : "");
          const im = document.createElement("img");
          im.src = item.thumbUrl;
          im.alt = "";
          const idxSpan = document.createElement("span");
          idxSpan.className = "batch-thumb-idx";
          idxSpan.textContent = String(idx + 1);
          el.append(im, idxSpan);
          el.addEventListener("click", () => selectBatchItem(idx));
          batchStrip.appendChild(el);
        });

        // Batch modal list / grid 3x3 feed preview
        batchList.classList.toggle("grid-mode", batchView === "grid");
        if (batchGridBtn) batchGridBtn.textContent = batchView === "grid" ? "List" : "Grid 3×3";
        batchList.innerHTML = "";
        if (!count) {
          batchList.innerHTML = `<div style="text-align:center; padding:28px 12px; color:var(--text-dim); font-size:12px;">No photos in batch queue yet.<br/>Tap <b>+ Add Photos</b> to select 10+ photos at once.</div>`;
          return;
        }
        if (batchView === "grid") {
          batchItems.forEach((item, idx) => {
            const cell = document.createElement("div");
            cell.className = "grid-cell" + (idx === activeBatchIndex ? " active" : "");
            const img = document.createElement("img");
            img.alt = "";
            img.src = item.thumbUrl;
            gradedThumb(item, (url) => { if (url) img.src = url; });
            const badge = document.createElement("span");
            badge.className = "grid-idx";
            badge.textContent = idx + 1;
            cell.append(img, badge);
            cell.addEventListener("click", () => selectBatchItem(idx));
            batchList.appendChild(cell);
          });
          return;
        }
        batchItems.forEach((item, idx) => {
          const row = document.createElement("div");
          row.className = "batch-row" + (idx === activeBatchIndex ? " active" : "");
          const pName = (getAllPresets().find((p) => p.id === item.presetId) || {}).name || "Custom";
          const statusLabel = item.status === "rendering" ? "Rendering…" : item.status === "done" ? "Done ✓" : item.status === "err" ? "Error" : "Ready";
          const im = document.createElement("img");
          im.src = item.thumbUrl;
          im.alt = "";
          const info = document.createElement("div");
          info.className = "batch-row-info";
          const nameEl = document.createElement("div");
          nameEl.className = "batch-row-name";
          nameEl.textContent = item.name;
          const metaEl = document.createElement("div");
          metaEl.className = "batch-row-meta";
          metaEl.textContent = `${item.width}×${item.height} · ${pName}`;
          info.append(nameEl, metaEl);
          const statusEl = document.createElement("span");
          statusEl.className = `batch-status ${item.status}`;
          statusEl.textContent = statusLabel;
          const delBtn = document.createElement("button");
          delBtn.type = "button";
          delBtn.className = "preset-del";
          delBtn.title = "Remove";
          delBtn.textContent = "×";
          row.append(im, info, statusEl, delBtn);
          row.addEventListener("click", () => {
            selectBatchItem(idx);
            batchModal.classList.remove("show");
          });
          delBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            if (batchRunning) return;
            const removingActive = idx === activeBatchIndex;
            disposeBatchItem(batchItems[idx]);
            batchItems.splice(idx, 1);
            if (batchItems.length === 0) {
              activeBatchIndex = -1;
              updateBatchUI();
              return;
            }
            if (removingActive) {
              const nextIdx = Math.min(idx, batchItems.length - 1);
              activeBatchIndex = -1; // prevent overwriting next item with deleted item's edits
              selectBatchItem(nextIdx);
            } else {
              if (idx < activeBatchIndex) activeBatchIndex--;
              updateBatchUI();
            }
          });
          batchList.appendChild(row);
        });
      }

      async function renderItemToBlob(item) {
        const img = await ensureItemImage(item);
        const { w: ew, h: eh, crop, aspect } = exportTarget(item.width, item.height, item.frame);
        const baseC = document.createElement("canvas");
        try {
          baseC.width = ew; baseC.height = eh;
          const bCtx = baseC.getContext("2d", { willReadFrequently: true });
          drawSource(bCtx, img, item.width, item.height, ew, eh, crop, aspect);
          const srcData = bCtx.getImageData(0, 0, ew, eh);
          const dstData = bCtx.createImageData(ew, eh);
          applyChromaGrade(srcData, dstData, item.params);
          applyFase2(dstData, false);
          bCtx.putImageData(dstData, 0, 0);
          drawLookEffects(bCtx, ew, eh, item.leak || 0, Boolean(item.dateStamp), item.strength);
        } catch (e) { releaseCanvas(baseC); throw e; }
        finally { if (batchItems[activeBatchIndex] !== item) releaseItemImage(item); }

        let outCanvas = baseC;
        if (item.frame && item.frame !== "none") {
          const pad = Math.round(Math.min(ew, eh) * 0.045);
          const bottomPad = item.frame === "polaroid" ? Math.round(pad * 2.8) : pad;
          outCanvas = document.createElement("canvas");
          outCanvas.width = ew + pad * 2;
          outCanvas.height = eh + pad + bottomPad;
          const oCtx = outCanvas.getContext("2d");
          oCtx.fillStyle = item.frame === "black" ? "#050507" : "#f8f7f4";
          oCtx.fillRect(0, 0, outCanvas.width, outCanvas.height);
          oCtx.drawImage(baseC, pad, pad);
          releaseCanvas(baseC);
        }

        const extMap = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
        const mime = exportFormat.value;
        const quality = Number(exportQuality.value) / 100;
        const ext = extMap[mime] || "jpg";
        const baseName = item.name.replace(/\.[^.]+$/, "");
        const pName = ((getAllPresets().find((p) => p.id === item.presetId) || {}).name || "Edit").replace(/\s+/g, "_").replace(/[^a-zA-Z0-9_&-]/g, "");
        const sizeSuffix = exportSizePresetId !== "full" ? `_${exportSizePresetId}` : "";
        const filename = `${baseName}_Chroma_${pName}${sizeSuffix}.${ext}`;
        const blob = await new Promise((resolve) => outCanvas.toBlob(resolve, mime, mime === "image/png" ? undefined : quality));
        releaseCanvas(outCanvas);
        return { blob, filename };
      }

      async function exportBatchAll() {
        if (!batchItems.length || batchRunning) return;
        saveCurrentEditsToBatchItem();
        batchRunning = true;
        batchCancelRequested = false;
        batchProgressTrack.classList.add("show");
        batchProgressFill.style.width = "0%";
        batchCancelExportBtn.style.display = "inline-flex";
        batchExportAllBtn.disabled = true;
        batchApplyAllBtn.disabled = true;

        let done = 0;
        for (let i = 0; i < batchItems.length; i++) {
          if (batchCancelRequested) break;
          const item = batchItems[i];
          item.status = "rendering";
          updateBatchUI();
          await new Promise((r) => setTimeout(r, 25));

          try {
            const { blob, filename } = await renderItemToBlob(item);
            if (!blob) throw new Error("Blob failed");
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url; a.download = filename;
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 4000);
            item.status = "done";
            done++;
          } catch {
            item.status = "err";
          }

          batchProgressFill.style.width = `${Math.round(((i + 1) / batchItems.length) * 100)}%`;
          updateBatchUI();
          await new Promise((r) => setTimeout(r, 280));
        }

        batchRunning = false;
        batchCancelExportBtn.style.display = "none";
        updateBatchUI();
        showToast(batchCancelRequested ? `Stopped (${done} exported)` : `Exported ${done} photo(s)!`);
      }

      // ===== Event Wiring =====
      openBtn.addEventListener("click", () => fileInput.click());
      emptyOpenBtn.addEventListener("click", () => fileInput.click());
      batchBtn.addEventListener("click", () => { saveCurrentEditsToBatchItem(); updateBatchUI(); batchModal.classList.add("show"); });
      closeBatchBtn.addEventListener("click", () => batchModal.classList.remove("show"));
      batchModal.addEventListener("click", (e) => { if (e.target === batchModal && !batchRunning) batchModal.classList.remove("show"); });
      batchAddBtn.addEventListener("click", () => fileInput.click());
      batchApplyAllBtn.addEventListener("click", applyCurrentLookToAll);
      batchExportAllBtn.addEventListener("click", exportBatchAll);
      batchGridBtn.addEventListener("click", () => {
        batchView = batchView === "grid" ? "list" : "grid";
        updateBatchUI();
      });
      exportSizePreset.addEventListener("change", () => setExportSizePreset(exportSizePreset.value));
      batchExportSize.addEventListener("change", () => setExportSizePreset(batchExportSize.value));
      forThisPhotoBtn.addEventListener("click", () => renderSuggestions(suggestRowDesktop));
      copyRecipeBtn.addEventListener("click", copyRecipeCode);
      importRecipeBtn.addEventListener("click", importRecipeCode);
      batchCancelExportBtn.addEventListener("click", () => { batchCancelRequested = true; });
      batchClearBtn.addEventListener("click", () => {
        if (batchRunning) return;
        batchItems.forEach(disposeBatchItem);
        batchItems = [];
        activeBatchIndex = -1;
        batchProgressTrack.classList.remove("show");
        updateBatchUI();
      });

      fileInput.addEventListener("change", (e) => {
        if (e.target.files?.length) handleFiles(e.target.files);
        e.target.value = "";
      });
      autoBtn.addEventListener("click", openAutoModal);
      undoBtn.addEventListener("click", () => applyHistory(historyIndex - 1));
      redoBtn.addEventListener("click", () => applyHistory(historyIndex + 1));
      splitBtn.addEventListener("click", () => { splitMode = !splitMode; updateSplitUI(); haptic(); });
      histBtn.addEventListener("click", () => {
        showHistogram = !showHistogram;
        histBtn.classList.toggle("active", showHistogram);
        histogramBox.classList.toggle("show", showHistogram);
        if (showHistogram) scheduleRender();
      });
      resetBtn.addEventListener("click", () => { applyPreset(BUILTIN_PRESETS[0], false); showToast("Reset to Original"); });
      downloadBtn.addEventListener("click", exportFullResolution);
      exportBtnDesktop.addEventListener("click", exportFullResolution);
      shareBtnDesktop.addEventListener("click", shareFullResolution);

      strengthSlider.addEventListener("input", () => {
        presetStrength = Number(strengthSlider.value);
        valStrength.textContent = `${presetStrength}%`;
        blendWithStrength();
        syncAllUI({ skipMobileTray: true });
        scheduleRender();
      });
      strengthSlider.addEventListener("change", pushHistory);

      exportFormat.addEventListener("change", () => {
        const isPng = exportFormat.value === "image/png";
        exportQuality.disabled = isPng;
        valQuality.style.opacity = isPng ? "0.35" : "1";
        updateExportFilename();
      });
      exportQuality.addEventListener("input", () => { valQuality.textContent = `${exportQuality.value}%`; updateExportFilename(); });

      // Press-and-hold directly ON THE PHOTO to peek Original (before/after)
      let holdTimer = null;
      const startBefore = () => {
        if (splitMode) return;
        holdingBefore = true;
        wasHoldingBefore = true;
        canvasInner.classList.add("holding-before");
        scheduleRender();
      };
      const endBefore = () => {
        clearTimeout(holdTimer);
        if (!holdingBefore) return;
        holdingBefore = false;
        canvasInner.classList.remove("holding-before");
        scheduleRender();
      };
      previewCanvas.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 && e.pointerType === "mouse") return;
        holdTimer = setTimeout(startBefore, 140);
      });
      window.addEventListener("pointerup", endBefore);
      window.addEventListener("pointercancel", endBefore);

      // Double-tap photo canvas for fullscreen clean view (ignore if releasing a before/after hold)
      let lastTap = 0;
      let wasHoldingBefore = false;
      previewCanvas.addEventListener("touchstart", () => { wasHoldingBefore = false; }, { passive: true });
      previewCanvas.addEventListener("touchend", () => {
        if (holdingBefore || wasHoldingBefore) { wasHoldingBefore = false; lastTap = 0; return; }
        const now = Date.now();
        if (now - lastTap < 280) {
          appEl.classList.toggle("chrome-hidden");
        }
        lastTap = now;
      });

      // Split Compare Drag
      let draggingSplit = false;
      const moveSplit = (clientX) => {
        const rect = canvasInner.getBoundingClientRect();
        splitPosition = Math.max(0.02, Math.min(0.98, (clientX - rect.left) / rect.width));
        updateSplitUI();
      };
      compareDivider.addEventListener("pointerdown", (e) => {
        draggingSplit = true;
        compareDivider.setPointerCapture(e.pointerId);
        e.preventDefault(); e.stopPropagation();
      });
      window.addEventListener("pointermove", (e) => { if (draggingSplit) moveSplit(e.clientX); });
      window.addEventListener("pointerup", () => { draggingSplit = false; });

      // Mobile Bottom Nav Tabs
      mobileNav.querySelectorAll(".dock-tab").forEach((tab) => {
        tab.addEventListener("click", () => {
          mobileTab = tab.dataset.tab;
          mobileNav.querySelectorAll(".dock-tab").forEach((t) => t.classList.toggle("active", t === tab));
          renderMobileTray();
        });
      });

      // Drag & Drop + Paste
      let dragDepth = 0;
      stage.addEventListener("dragenter", (e) => { e.preventDefault(); dragDepth++; dropOverlay.classList.add("show"); });
      stage.addEventListener("dragover", (e) => e.preventDefault());
      stage.addEventListener("dragleave", () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) dropOverlay.classList.remove("show"); });
      stage.addEventListener("drop", (e) => {
        e.preventDefault(); dragDepth = 0; dropOverlay.classList.remove("show");
        if (e.dataTransfer?.files?.length) handleFiles(e.dataTransfer.files);
      });
      window.addEventListener("paste", (e) => {
        for (const item of e.clipboardData?.items || []) {
          if (item.type.startsWith("image/")) { const f = item.getAsFile(); if (f) handleFile(f); break; }
        }
      });

      // Keyboard Shortcuts
      window.addEventListener("keydown", (e) => {
        if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
        const mod = e.metaKey || e.ctrlKey;
        if (mod && e.key.toLowerCase() === "z") {
          e.preventDefault();
          applyHistory(e.shiftKey ? historyIndex + 1 : historyIndex - 1);
          return;
        }
        if (e.code === "Space" && !e.repeat) { e.preventDefault(); startBefore(); }
        else if (e.key.toLowerCase() === "s") { splitMode = !splitMode; updateSplitUI(); }
        else if (e.key.toLowerCase() === "h") { histBtn.click(); }
        else if (e.key.toLowerCase() === "a") { openAutoModal(); }
        else if (e.key.toLowerCase() === "r") { applyPreset(BUILTIN_PRESETS[0], false); showToast("Reset to Original"); }
        else if (e.key.toLowerCase() === "o") { fileInput.click(); }
        else if (e.key.toLowerCase() === "b") { batchBtn.click(); }
        else if (e.key.toLowerCase() === "e") { exportFullResolution(); }
      });
      window.addEventListener("keyup", (e) => { if (e.code === "Space") endBefore(); });

      // Save Custom Preset Modal
      savePresetBtn.addEventListener("click", openSaveModal);
      cancelSaveBtn.addEventListener("click", () => saveModal.classList.remove("show"));
      saveModal.addEventListener("click", (e) => { if (e.target === saveModal) saveModal.classList.remove("show"); });
      const commitSavePreset = () => {
        const name = presetNameInput.value.trim();
        if (!name) return;
        const p = { id: `custom-${Date.now()}`, name, params: { ...currentParams }, leak: baseLeak, dateStamp: baseDateStamp };
        customPresets.push(p);
        saveCustomPresets();
        currentPresetId = p.id;
        basePresetParams = { ...p.params };
        presetStrength = 100;
        saveModal.classList.remove("show");
        renderPresetGrids();
        if (mobileTab === "presets") renderMobileTray();
        presetStatusLabel.textContent = name;
        updateExportFilename();
        showToast(`Saved "${name}"`);
      };
      confirmSaveBtn.addEventListener("click", commitSavePreset);
      presetNameInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") commitSavePreset();
        if (e.key === "Escape") saveModal.classList.remove("show");
      });

      // Backup / Import JSON
      exportPresetsBtn.addEventListener("click", () => {
        if (!customPresets.length) { showToast("No custom presets yet."); return; }
        const blob = new Blob([JSON.stringify(customPresets, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a"); a.href = url; a.download = "chroma-custom-presets.json"; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showToast("Exported presets backup");
      });
      importPresetsBtn.addEventListener("click", () => importPresetsInput.click());
      importPresetsInput.addEventListener("change", (e) => {
        const file = e.target.files?.[0]; if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
          try {
            const parsed = JSON.parse(ev.target.result);
            if (!Array.isArray(parsed)) throw new Error();
            let count = 0;
            const seen = new Set(customPresets.map((p) => p.name + JSON.stringify(p.params)));
            for (const raw of parsed.slice(0, MAX_CUSTOM_PRESETS)) {
              if (customPresets.length >= MAX_CUSTOM_PRESETS) break;
              const p = sanitizePreset(raw);
              if (!p) continue;
              const key = p.name + JSON.stringify(p.params);
              if (seen.has(key)) continue;
              seen.add(key);
              p.id = `custom-${Date.now()}-${count++}`;
              customPresets.push(p);
            }
            saveCustomPresets();
            renderPresetGrids();
            if (mobileTab === "presets") renderMobileTray();
            showToast(`Imported ${count} preset(s)`);
          } catch { showToast("Invalid presets JSON."); }
        };
        reader.readAsText(file); e.target.value = "";
      });

      // Keep canvas perfectly fitted on window resize, orientation change, and batch strip toggle
      if (window.ResizeObserver) {
        new ResizeObserver(() => fitCanvasDisplay()).observe(canvasWrap);
      }
      window.addEventListener("resize", fitCanvasDisplay);
      window.addEventListener("orientationchange", () => setTimeout(fitCanvasDisplay, 120));

      // ===== Fase 2: LUT .cube, HSL per warna, selective brush, story, kamera =====
      const F2 = window.ChromaFase2 || null;
      const fase2 = {
        lut: null, lutName: "", lutStrength: 100,
        hsl: F2 ? F2.defaultHSL() : {}, hslChannel: "blue",
        brushOn: false, brushErase: false, brushSize: 60,
        brushAdj: { exposure: 40, saturation: 0, contrast: 0 },
        mask: null, maskW: 0, maskH: 0,
        storyTpl: "cream", storyCaption: ""
      };
      function resetBrushMask(w, h) {
        fase2.maskW = w; fase2.maskH = h;
        fase2.mask = new Uint8ClampedArray(w * h);
      }
      function scaledMask(w, h) {
        if (!fase2.mask || (fase2.maskW === w && fase2.maskH === h)) return fase2.mask;
        const src = document.createElement("canvas");
        src.width = fase2.maskW; src.height = fase2.maskH;
        const sctx = src.getContext("2d");
        const id = sctx.createImageData(fase2.maskW, fase2.maskH);
        for (let i = 0, p = 0; i < id.data.length; i += 4, p++) {
          id.data[i] = id.data[i + 1] = id.data[i + 2] = fase2.mask[p]; id.data[i + 3] = 255;
        }
        sctx.putImageData(id, 0, 0);
        const dst = document.createElement("canvas");
        dst.width = w; dst.height = h;
        const dctx = dst.getContext("2d", { willReadFrequently: true });
        dctx.drawImage(src, 0, 0, w, h);
        const dd = dctx.getImageData(0, 0, w, h).data;
        const out = new Uint8ClampedArray(w * h);
        for (let i = 0, p = 0; i < dd.length; i += 4, p++) out[p] = dd[i];
        releaseCanvas(src); releaseCanvas(dst);
        return out;
      }
      function applyFase2(dstData, withBrush) {
        if (!F2) return;
        try {
          if (fase2.lut) F2.applyLUTToImageData(fase2.lut, dstData, fase2.lutStrength);
          F2.applyHSLToImageData(fase2.hsl, dstData);
          if (withBrush && fase2.mask) {
            F2.applyBrushToImageData(dstData, scaledMask(dstData.width, dstData.height), fase2.brushAdj);
          }
        } catch (e) { /* fase2 tidak boleh menjatuhkan render utama */ }
      }
      function f2Slider(label, min, max, value, onInput) {
        const row = document.createElement("div"); row.className = "slider-row";
        const top = document.createElement("div"); top.className = "slider-top";
        const lbl = document.createElement("span"); lbl.className = "slider-label"; lbl.textContent = label;
        const val = document.createElement("span"); val.className = "slider-val"; val.textContent = value;
        top.append(lbl, val);
        const s = document.createElement("input");
        s.type = "range"; s.min = min; s.max = max; s.step = 1; s.value = value;
        s.addEventListener("input", () => { val.textContent = s.value; onInput(Number(s.value)); scheduleRender(); });
        s.addEventListener("change", pushHistory);
        row.append(top, s);
        return row;
      }
      function f2Group(title) {
        const box = document.createElement("div"); box.className = "control-group";
        const header = document.createElement("button");
        header.type = "button"; header.className = "group-toggle";
        header.innerHTML = `<span>${title}</span><span class="group-chevron">▼</span>`;
        header.addEventListener("click", () => box.classList.toggle("collapsed"));
        const body = document.createElement("div"); body.className = "group-body";
        box.append(header, body);
        return { box, body };
      }
      function buildFase2Panel(container) {
        if (!F2) return;
        // LUT
        const lutG = f2Group("LUT .cube");
        const lutInfo = document.createElement("div");
        lutInfo.style.cssText = "font-size:11px;color:var(--text-muted);padding:2px 0 6px;";
        lutInfo.textContent = fase2.lut ? `${fase2.lutName} (${fase2.lut.size}³)` : "Belum ada LUT. Import file .cube 3D.";
        const lutInput = document.createElement("input");
        lutInput.type = "file"; lutInput.accept = ".cube,text/plain"; lutInput.hidden = true;
        lutInput.addEventListener("change", () => {
          const file = lutInput.files && lutInput.files[0]; if (!file) return;
          if (file.size > 40 * 1024 * 1024) { showToast("File LUT terlalu besar (maks 40 MB)"); lutInput.value = ""; return; }
          file.text().then((txt) => {
            try {
              fase2.lut = F2.parseCube(txt);
              fase2.lutName = fase2.lut.title || file.name;
              lutInfo.textContent = `${fase2.lutName} (${fase2.lut.size}³)`;
              showToast(`LUT loaded: ${fase2.lutName}`);
              scheduleRender(); pushHistory();
            } catch (err) { showToast(err.message || "LUT tidak valid"); }
          }).catch(() => showToast("Gagal membaca file LUT"));
          lutInput.value = "";
        });
        const lutRow = document.createElement("div");
        lutRow.style.cssText = "display:flex;gap:8px;";
        const lutBtn = document.createElement("button"); lutBtn.className = "btn"; lutBtn.style.flex = "1";
        lutBtn.textContent = "Import .cube";
        lutBtn.addEventListener("click", () => lutInput.click());
        const lutClear = document.createElement("button"); lutClear.className = "btn";
        lutClear.textContent = "Hapus";
        lutClear.addEventListener("click", () => {
          fase2.lut = null; fase2.lutName = "";
          lutInfo.textContent = "Belum ada LUT. Import file .cube 3D.";
          scheduleRender(); pushHistory();
        });
        lutRow.append(lutBtn, lutClear);
        lutG.body.append(lutInfo, lutRow, lutInput,
          f2Slider("LUT Strength", 0, 100, fase2.lutStrength, (v) => { fase2.lutStrength = v; }));
        container.append(lutG.box);

        // HSL per warna
        const hslG = f2Group("HSL per Warna");
        const chips = document.createElement("div"); chips.className = "tool-chips";
        const hslSliders = document.createElement("div");
        const renderHslSliders = () => {
          hslSliders.innerHTML = "";
          const ch = fase2.hslChannel;
          hslSliders.append(
            f2Slider("Hue", -100, 100, fase2.hsl[ch].hue, (v) => { fase2.hsl[ch].hue = v; }),
            f2Slider("Saturation", -100, 100, fase2.hsl[ch].sat, (v) => { fase2.hsl[ch].sat = v; }),
            f2Slider("Luminance", -100, 100, fase2.hsl[ch].lum, (v) => { fase2.hsl[ch].lum = v; }));
        };
        for (const c of F2.HSL_CHANNELS) {
          const chip = document.createElement("button");
          chip.type = "button";
          chip.className = "tool-chip" + (c.id === fase2.hslChannel ? " active" : "");
          chip.textContent = c.label;
          chip.addEventListener("click", () => {
            fase2.hslChannel = c.id;
            chips.querySelectorAll(".tool-chip").forEach((el) => el.classList.toggle("active", el === chip));
            renderHslSliders();
          });
          chips.appendChild(chip);
        }
        const hslReset = document.createElement("button"); hslReset.className = "btn btn-ghost";
        hslReset.textContent = "Reset HSL";
        hslReset.addEventListener("click", () => { fase2.hsl = F2.defaultHSL(); renderHslSliders(); scheduleRender(); });
        renderHslSliders();
        hslG.body.append(chips, hslSliders, hslReset);
        container.append(hslG.box);

        // Selective brush
        const brG = f2Group("Selective Brush");
        const brRow = document.createElement("div");
        brRow.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;";
        const brToggle = document.createElement("button"); brToggle.className = "btn"; brToggle.style.flex = "1";
        const syncBrushBtn = () => { brToggle.textContent = fase2.brushOn ? "Brush: ON (lukis di foto)" : "Brush: OFF"; };
        syncBrushBtn();
        brToggle.addEventListener("click", () => { fase2.brushOn = !fase2.brushOn; syncBrushBtn(); haptic(); });
        const brErase = document.createElement("button"); brErase.className = "btn";
        brErase.textContent = "Erase";
        brErase.addEventListener("click", () => {
          fase2.brushErase = !fase2.brushErase;
          brErase.textContent = fase2.brushErase ? "Erase: ON" : "Erase";
        });
        const brClear = document.createElement("button"); brClear.className = "btn";
        brClear.textContent = "Clear";
        brClear.addEventListener("click", () => {
          if (fase2.mask) fase2.mask.fill(0);
          scheduleRender();
        });
        brRow.append(brToggle, brErase, brClear);
        brG.body.append(brRow,
          f2Slider("Brush Size", 10, 220, fase2.brushSize, (v) => { fase2.brushSize = v; }),
          f2Slider("Exposure", -100, 100, fase2.brushAdj.exposure, (v) => { fase2.brushAdj.exposure = v; }),
          f2Slider("Saturation", -100, 100, fase2.brushAdj.saturation, (v) => { fase2.brushAdj.saturation = v; }),
          f2Slider("Contrast", -100, 100, fase2.brushAdj.contrast, (v) => { fase2.brushAdj.contrast = v; }));
        container.append(brG.box);

        // Story template + kamera
        const stG = f2Group("Story & Kamera");
        const tplSel = document.createElement("select"); tplSel.className = "select";
        tplSel.setAttribute("aria-label", "Story template");
        for (const t of F2.STORY_TEMPLATES) {
          const opt = document.createElement("option");
          opt.value = t.id; opt.textContent = `Story: ${t.label}`;
          if (t.id === fase2.storyTpl) opt.selected = true;
          tplSel.appendChild(opt);
        }
        tplSel.addEventListener("change", () => { fase2.storyTpl = tplSel.value; });
        const capInput = document.createElement("input");
        capInput.type = "text"; capInput.className = "text-input";
        capInput.placeholder = "Caption story (opsional)"; capInput.maxLength = 60;
        capInput.value = fase2.storyCaption;
        capInput.addEventListener("input", () => { fase2.storyCaption = capInput.value; });
        const stRow = document.createElement("div");
        stRow.style.cssText = "display:flex;gap:8px;";
        const storyBtn = document.createElement("button"); storyBtn.className = "btn btn-primary"; storyBtn.style.flex = "1";
        storyBtn.textContent = "Export Story 9:16";
        storyBtn.addEventListener("click", exportStory);
        const camBtn = document.createElement("button"); camBtn.className = "btn"; camBtn.style.flex = "1";
        camBtn.textContent = "Kamera Live";
        camBtn.addEventListener("click", openCamera);
        stRow.append(storyBtn, camBtn);
        stG.body.append(tplSel, capInput, stRow);
        container.append(stG.box);
      }
      function exportStory() {
        if (!originalImage) { showToast("Buka foto dulu."); return; }
        renderFullCanvasToBlob((blob) => {
          if (!blob) { showToast("Export story gagal."); return; }
          const url = URL.createObjectURL(blob);
          const img = new Image();
          img.onload = () => {
            const c = document.createElement("canvas");
            c.width = 1080; c.height = 1920;
            F2.drawStory(c.getContext("2d"), img, fase2.storyTpl, fase2.storyCaption);
            URL.revokeObjectURL(url);
            c.toBlob((sb) => {
              releaseCanvas(c);
              if (!sb) { showToast("Export story gagal."); return; }
              const u = URL.createObjectURL(sb);
              const a = document.createElement("a");
              a.href = u; a.download = `${originalFileName}_Chroma_Story.jpg`;
              document.body.appendChild(a); a.click(); a.remove();
              setTimeout(() => URL.revokeObjectURL(u), 1000);
              showToast("Story saved 1080×1920");
            }, "image/jpeg", 0.92);
          };
          img.onerror = () => { URL.revokeObjectURL(url); showToast("Export story gagal."); };
          img.src = url;
        });
      }
      // Kamera live (getUserMedia) — capture masuk pipeline edit yang sama
      let camStream = null, camFacing = "environment";
      function closeCamera(overlay) {
        if (camStream) { camStream.getTracks().forEach((t) => t.stop()); camStream = null; }
        if (overlay) overlay.remove();
      }
      async function openCamera() {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          showToast("Kamera tidak didukung browser ini."); return;
        }
        const overlay = document.createElement("div");
        overlay.style.cssText = "position:fixed;inset:0;background:#000;z-index:9999;display:flex;flex-direction:column;";
        const video = document.createElement("video");
        video.autoplay = true; video.playsInline = true; video.muted = true;
        video.style.cssText = "flex:1;width:100%;object-fit:cover;min-height:0;";
        const bar = document.createElement("div");
        bar.style.cssText = "display:flex;gap:12px;justify-content:center;padding:16px;background:#111;";
        const snap = document.createElement("button"); snap.className = "btn btn-primary";
        snap.textContent = "Ambil Foto";
        const flip = document.createElement("button"); flip.className = "btn"; flip.textContent = "Flip";
        const close = document.createElement("button"); close.className = "btn"; close.textContent = "Tutup";
        bar.append(close, snap, flip);
        overlay.append(video, bar);
        document.body.appendChild(overlay);
        const start = async () => {
          try {
            if (camStream) camStream.getTracks().forEach((t) => t.stop());
            camStream = await navigator.mediaDevices.getUserMedia(F2.cameraConstraints(camFacing));
            video.srcObject = camStream;
          } catch (e) {
            showToast("Izin kamera ditolak / tidak tersedia.");
            closeCamera(overlay);
          }
        };
        flip.addEventListener("click", () => {
          camFacing = camFacing === "environment" ? "user" : "environment"; start();
        });
        close.addEventListener("click", () => closeCamera(overlay));
        snap.addEventListener("click", () => {
          if (!video.videoWidth) return;
          const size = F2.captureSize(video.videoWidth, video.videoHeight);
          const c = document.createElement("canvas");
          c.width = size.w; c.height = size.h;
          const ctx = c.getContext("2d");
          if (camFacing === "user") { ctx.translate(size.w, 0); ctx.scale(-1, 1); }
          ctx.drawImage(video, 0, 0, size.w, size.h);
          closeCamera(overlay);
          c.toBlob((blob) => {
            releaseCanvas(c);
            if (!blob) { showToast("Capture gagal."); return; }
            handleFile(new File([blob], `Chroma_Camera_${Date.now()}.jpg`, { type: "image/jpeg" }));
          }, "image/jpeg", 0.95);
        });
        start();
      }
      // Lukis mask brush di preview (capture phase supaya tidak bentrok hold-before)
      let brushPainting = false;
      function brushStampAt(e) {
        if (!fase2.mask || !previewCanvas.width) return;
        const rect = previewCanvas.getBoundingClientRect();
        if (!rect.width) return;
        const x = (e.clientX - rect.left) / rect.width * fase2.maskW;
        const y = (e.clientY - rect.top) / rect.height * fase2.maskH;
        const r = fase2.brushSize / rect.width * fase2.maskW / 2;
        F2.stampMask(fase2.mask, fase2.maskW, fase2.maskH, x, y, r, 50, fase2.brushErase);
        scheduleRender();
      }
      previewCanvas.addEventListener("pointerdown", (e) => {
        if (!fase2.brushOn || !F2) return;
        e.preventDefault(); e.stopPropagation();
        brushPainting = true;
        try { previewCanvas.setPointerCapture(e.pointerId); } catch (err) {}
        brushStampAt(e);
      }, true);
      previewCanvas.addEventListener("pointermove", (e) => {
        if (!brushPainting) return;
        e.preventDefault(); e.stopPropagation();
        brushStampAt(e);
      }, true);
      window.addEventListener("pointerup", () => {
        if (brushPainting) { brushPainting = false; pushHistory(); }
      });


      // Initialize
      buildDesktopControls();
      buildFase2Panel(controlsContainer);
      renderPresetGrids();
      renderFrameButtons(frameRowDesktop);
      syncAllUI();
      updateSplitUI();
      fileNameLabel.textContent = "No photo loaded";
      dimsLabel.textContent = "—";
      initEmptyThumbSwatches();
      pushHistory();

      // ===== Info Modal (About, FAQ, Privacy, Terms, Changelog, Shortcuts) =====
      const infoBtn = document.getElementById("infoBtn");
      const footerVerBtn = document.getElementById("footerVerBtn");
      const brandVerBadge = document.getElementById("brandVerBadge");
      const infoModal = document.getElementById("infoModal");
      const closeInfoBtn = document.getElementById("closeInfoBtn");
      const infoTabs = document.getElementById("infoTabs");
      const infoBody = document.getElementById("infoBody");
      const infoVerPill = document.getElementById("infoVerPill");
      const infoBuildDate = document.getElementById("infoBuildDate");

      if (brandVerBadge) brandVerBadge.textContent = `v${APP_VERSION}`;
      if (footerVerBtn) footerVerBtn.textContent = VERSION_LABEL;
      if (infoVerPill) infoVerPill.textContent = VERSION_LABEL;
      if (infoBuildDate) infoBuildDate.textContent = `Build ${APP_BUILD_DATE} · 100% Local & Private`;

      const INFO_PAGES = {
        about: `
          <div class="info-card">
            <h4 style="margin-top:0;">Tentang Chroma Studio by Vive</h4>
            <p>Editor filter dan <em>color grading</em> foto modern yang berjalan <strong>100% lokal di browser</strong> Anda — tanpa login, tanpa kuota, tanpa watermark, dan tanpa mengirim foto ke server mana pun.</p>
            <p style="margin-bottom:0;"><strong>Versi:</strong> <code>${APP_VERSION}</code> &nbsp;·&nbsp; <strong>Build:</strong> <code>#${APP_BUILD}</code> (${APP_BUILD_DATE})</p>
          </div>
          <h4>Fitur Utama</h4>
          <ul>
            <li>28+ look &amp; preset warna kurasi + import <strong>LUT 3D .cube</strong>.</li>
            <li><strong>For This Photo</strong> lokal (deteksi kecerahan, kontras, warna kulit, alam/langit &amp; low-light — offline &amp; gratis).</li>
            <li><strong>HSL 8-channel</strong>, Split Toning, Selective Brush, Film Grain, Halation, Vignette, &amp; Light Leak.</li>
            <li><strong>Batch Photo Editor</strong> (10–30 foto sekaligus) + Grid 3×3 preview &amp; export ukuran sosmed (4:5, 1:1, 9:16).</li>
            <li><strong>Story 9:16 Template</strong>, <strong>Kamera Live</strong>, &amp; <strong>Recipe Code</strong> (copy/share look).</li>
          </ul>
          <p style="font-size:11.5px; color:var(--text-dim);">Dibuat di ekosistem Vive Gelato · <code>chroma.vivegelato.my.id</code></p>
        `,
        faq: `
          <div class="info-card">
            <h4 style="margin-top:0;">Apakah foto saya di-upload ke internet?</h4>
            <p style="margin-bottom:0;"><strong>Tidak.</strong> Semua pemrosesan pixel, filter, histogram, dan export dilakukan sepenuhnya di perangkat Anda.</p>
          </div>
          <div class="info-card">
            <h4 style="margin-top:0;">Apakah gratis selamanya?</h4>
            <p style="margin-bottom:0;"><strong>Ya.</strong> Tidak ada akun, langganan, iklan, maupun watermark. Fitur <em>For This Photo</em> juga bekerja 100% offline tanpa token AI.</p>
          </div>
          <div class="info-card">
            <h4 style="margin-top:0;">Bagaimana cara install sebagai aplikasi di HP?</h4>
            <p style="margin-bottom:0;"><strong>iPhone (Safari):</strong> tekan ikon Share → <em>Add to Home Screen</em>.<br/><strong>Android (Chrome):</strong> menu ⋮ → <em>Install app</em> / <em>Add to Home screen</em>.</p>
          </div>
          <div class="info-card">
            <h4 style="margin-top:0;">Bagaimana cara bagikan filter ke teman?</h4>
            <p style="margin-bottom:0;">Gunakan tombol <strong>Copy Recipe</strong> untuk menyalin kode <code>CHROMA1.…</code>, lalu teman cukup klik <strong>Import Recipe</strong>.</p>
          </div>
          <div class="info-card">
            <h4 style="margin-top:0;">Berapa foto yang bisa diedit sekaligus?</h4>
            <p style="margin-bottom:0;">Hingga <strong>30 foto per batch</strong> (tergantung memori perangkat). Gunakan <em>Apply Look to All</em> lalu <em>Export All</em>.</p>
          </div>
        `,
        privacy: `
          <div class="info-card">
            <h4 style="margin-top:0;">Ringkasan Privasi (Zero Data Collection)</h4>
            <ul style="margin-bottom:0;">
              <li><strong>Tidak ada upload foto:</strong> gambar tidak pernah meninggalkan perangkat Anda.</li>
              <li><strong>Tidak ada akun / analytics / iklan:</strong> kami tidak melacak aktivitas maupun menyimpan data pribadi.</li>
              <li><strong>Penyimpanan lokal saja:</strong> preset custom, favorit, dan riwayat look hanya disimpan di <code>localStorage</code> browser Anda.</li>
              <li><strong>Kamera Live:</strong> izin kamera hanya dipakai di perangkat untuk preview &amp; ambil foto secara lokal.</li>
            </ul>
          </div>
          <h4>Hapus Data Lokal</h4>
          <p>Menghapus semua custom preset, daftar favorit, dan riwayat recent look dari browser ini.</p>
          <button type="button" class="btn" id="clearLocalDataBtn" style="border-color:rgba(239,68,68,0.45); color:#fca5a5;">Clear Local Data</button>
          <p style="font-size:11.5px; color:var(--text-dim); margin-top:8px;">URL publik Privacy Policy (untuk Play Store / TWA): <a href="./privacy.html" target="_blank" rel="noopener" style="color:var(--accent);">chroma.vivegelato.my.id/privacy.html</a></p>
          <p style="font-size:11px; color:var(--text-dim); margin-top:6px;">Terakhir diperbarui: ${APP_BUILD_DATE} (Build #${APP_BUILD}).</p>
        `,
        terms: `
          <h4>Ketentuan Penggunaan</h4>
          <ul>
            <li>Chroma Studio by Vive disediakan <em>sebagaimana adanya</em> (as-is) untuk keperluan pengeditan foto pribadi maupun komersial.</li>
            <li>Anda memegang penuh hak cipta atas foto yang Anda buka dan hasil yang Anda export.</li>
            <li>Seluruh nama preset di aplikasi merupakan <strong>gaya warna orisinal</strong> / deskripsi estetika generik — tidak berafiliasi dengan, disponsori oleh, atau mewakili merek kamera/film mana pun.</li>
            <li>Lakukan <strong>Backup</strong> preset custom Anda ke file JSON secara berkala karena pembersihan cache browser dapat menghapus <code>localStorage</code>.</li>
          </ul>
          <p style="font-size:11.5px; color:var(--text-dim);">Kontak / saran / laporan bug: melalui kanal resmi <strong>vivegelato.id</strong>.</p>
        `,
        changelog: `
          <div class="info-card">
            <h4 style="margin-top:0;">v1.17.0 · Build #22 <span style="color:var(--text-dim); font-weight:500;">(2027-01-02)</span></h4>
            <ul style="margin-bottom:0;">
              <li><strong>Keamanan (CSP lebih ketat):</strong> seluruh JS utama dipindah ke <code>app.js</code> sehingga <code>'unsafe-inline'</code> dihapus dari <code>script-src</code>.</li>
              <li><strong>ID preset internal 100% generik</strong> (bebas nama merek) + <code>LEGACY_ID_MAP</code> agar Recipe Code &amp; favorit lama tetap kompatibel.</li>
              <li><strong>Hemat RAM Batch:</strong> thumbnail memakai Blob URL (bukan dataURL) &amp; di-revoke otomatis.</li>
              <li><strong>Export info akurat:</strong> estimasi ukuran file (MB) live &amp; peringatan PNG besar, batas <code>localStorage</code> 256 KB, label <em>Undo adjustments</em> jujur, dan toast HEIC jujur.</li>
              <li>Tambah <code>scripts/bump-version.js</code> (1 sumber update versi) &amp; <code>README_PLAY_STORE.md</code>.</li>
            </ul>
          </div>
          <div class="info-card">
            <h4 style="margin-top:0;">v1.16.1 · Build #21 <span style="color:var(--text-dim); font-weight:500;">(2026-12-31)</span></h4>
            <ul style="margin-bottom:0;">
              <li>Lanjutan audit Muse AI: <code>manifest.json</code> (<code>id</code>, <code>lang</code>, <code>categories</code>, icon <code>maskable</code> terpisah).</li>
              <li><code>sw.js</code> v21: <strong>cache-first</strong> aset statis &amp; <strong>stale-while-revalidate</strong> HTML.</li>
              <li>Mobile RAM/FPS: preview HP <code>1024px</code> &amp; batch HP cap <code>15</code> foto (export tetap full-res).</li>
              <li>Area sentuh Split Compare <strong>44px</strong>, <code>aria-label</code> tombol ikon, &amp; batas file <strong>100 MB</strong>.</li>
            </ul>
          </div>
          <div class="info-card">
            <h4 style="margin-top:0;">v1.16.0 · Build #20 <span style="color:var(--text-dim); font-weight:500;">(2026-12-31)</span></h4>
            <ul style="margin-bottom:0;">
              <li>Hasil audit Muse AI: halaman publik <a href="./privacy.html" target="_blank" rel="noopener" style="color:var(--accent);">privacy.html</a> + file <code>LICENSE</code> (MIT).</li>
              <li>Batas aman export iOS Safari diturunkan ke <strong>12.2 MP</strong> (pas 4032×3024, jauh lebih aman dari OOM); Desktop &amp; Android tetap 50 MP.</li>
              <li><code>batchStrip</code> &amp; <code>batchList</code> beralih ke pure DOM API (bebas <code>innerHTML</code> interpolasi).</li>
              <li><code>sw.js</code> kini mem-precache <code>vendor/heic2any.min.js</code> untuk dukungan HEIC offline.</li>
              <li>Area sentuh divider Split Compare diperlebar (±18px) + peringatan toast jika crop sosmed melakukan upscale.</li>
            </ul>
          </div>
          <div class="info-card">
            <h4 style="margin-top:0;">v1.15.3 · Build #19 <span style="color:var(--text-dim); font-weight:500;">(2026-12-30)</span></h4>
            <ul style="margin-bottom:0;">
              <li>Fix bug <strong>filmstrip mobile lompat ke filter #1</strong> setelah klik preset (posisi scroll kini tetap di tempat).</li>
              <li>Tambah preset gaya optik 3D: <strong>Micro Contrast 3D</strong> (kategori <em>Camera</em>).</li>
            </ul>
          </div>
          <div class="info-card">
            <h4 style="margin-top:0;">v1.15.2 · Build #18 <span style="color:var(--text-dim); font-weight:500;">(2026-12-29)</span></h4>
            <ul style="margin-bottom:0;">
              <li>Fix <strong>bottom nav mobile</strong> (semua 7 tab kini 1 baris rapi, <em>Frame</em> tidak turun ke baris 2).</li>
              <li>Fix jarak <strong>logo &amp; ikon upload</strong> di top bar HP sempit.</li>
              <li>Empty state memakai logo baru <strong>Spectral Aperture</strong> + tombol <strong>Install App</strong> otomatis (<code>beforeinstallprompt</code>).</li>
            </ul>
          </div>
          <div class="info-card">
            <h4 style="margin-top:0;">v1.15.1 · Build #17 <span style="color:var(--text-dim); font-weight:500;">(2026-12-29)</span></h4>
            <ul style="margin-bottom:0;">
              <li>Fix CSP untuk decoder HEIC lokal (<code>worker-src blob:</code>, <code>child-src blob:</code>, <code>'unsafe-eval'</code> untuk <code>heic2any</code>) sehingga gambar HEIC langsung tampil setelah konversi.</li>
            </ul>
          </div>
          <div class="info-card">
            <h4 style="margin-top:0;">v1.15.0 · Build #16 <span style="color:var(--text-dim); font-weight:500;">(2026-12-29)</span></h4>
            <ul style="margin-bottom:0;">
              <li><strong>Dukungan penuh HEIC / HEIF</strong> di Chrome, Edge, Firefox &amp; Android (lazy-loaded decoder lokal <code>vendor/heic2any.min.js</code>, 100% privat tanpa upload).</li>
              <li>Mendukung upload satuan maupun <strong>Batch 10+ foto HEIC</strong> sekaligus.</li>
            </ul>
          </div>
          <div class="info-card">
            <h4 style="margin-top:0;">v1.14.0 · Build #15 <span style="color:var(--text-dim); font-weight:500;">(2026-12-29)</span></h4>
            <ul style="margin-bottom:0;">
              <li><strong>Auto Enhance 3 pilihan:</strong> <em>Natural</em>, <em>Vibrant</em>, dan <em>Bright &amp; Airy</em>.</li>
              <li><strong>Kualitas export ditingkatkan:</strong> batas resolusi hingga <strong>50 MP</strong> di Desktop/Android (tetap aman 16 MP di iOS Safari), kualitas JPEG default <strong>96%</strong>, &amp; smoothing tinggi.</li>
            </ul>
          </div>
          <div class="info-card">
            <h4 style="margin-top:0;">v1.13.0 · Build #14 <span style="color:var(--text-dim); font-weight:500;">(2026-12-29)</span></h4>
            <ul style="margin-bottom:0;">
              <li>Security hardening: <strong>Content-Security-Policy (CSP)</strong> ketat di halaman web.</li>
              <li>Cek ukuran file <code>&lt;= 40 MB</code> sebelum membaca file LUT <code>.cube</code>.</li>
              <li>Batas panjang <code>decodeRecipe()</code> (8 KB) &amp; proteksi <code>try/catch</code> pada <code>localStorage.setItem()</code>.</li>
            </ul>
          </div>
          <div class="info-card">
            <h4 style="margin-top:0;">v1.12.1 · Build #13 <span style="color:var(--text-dim); font-weight:500;">(2026-12-29)</span></h4>
            <ul style="margin-bottom:0;">
              <li>Rebrand resmi ke <strong>Chroma Studio by Vive</strong> (header, empty state, Info, share title &amp; PWA manifest).</li>
            </ul>
          </div>
          <div class="info-card">
            <h4 style="margin-top:0;">v1.12.0 · Build #12 <span style="color:var(--text-dim); font-weight:500;">(2026-12-29)</span></h4>
            <ul style="margin-bottom:0;">
              <li>Logo baru <strong>Spectral Aperture</strong> (SVG + ikon PNG 180/192/512).</li>
              <li>Menu Info lengkap: <strong>About, FAQ, Privacy (+ Clear Data), Terms, Changelog, Shortcuts</strong>.</li>
              <li>Sistem <strong>Version &amp; Build number</strong> terpusat (<code>VERSION.json</code> + footer + modal).</li>
            </ul>
          </div>
          <div class="info-card">
            <h4 style="margin-top:0;">v1.11.0 · Build #11 <span style="color:var(--text-dim); font-weight:500;">(2026-12-28)</span></h4>
            <ul style="margin-bottom:0;">
              <li>Upgrade <strong>For This Photo</strong> lokal: deteksi scene (<em>Night, Portrait, Bright, Outdoor, Flat</em>) + Top 3 rekomendasi preset &amp; strength %.</li>
              <li>HTTPS aktif penuh di <code>https://chroma.vivegelato.my.id/</code>.</li>
            </ul>
          </div>
          <div class="info-card">
            <h4 style="margin-top:0;">v1.10.0 · Build #10 <span style="color:var(--text-dim); font-weight:500;">(2026-12-28)</span></h4>
            <ul style="margin-bottom:0;">
              <li>Fase 2: Import LUT 3D <code>.cube</code>, HSL 8-channel, Selective Brush, Story Template 9:16, Kamera Live.</li>
            </ul>
          </div>
          <div class="info-card">
            <h4 style="margin-top:0;">v1.9.0 · Build #9 <span style="color:var(--text-dim); font-weight:500;">(2026-12-28)</span></h4>
            <ul style="margin-bottom:0;">
              <li>Fase 1: Recipe Code, 6 look generik baru, ukuran export sosmed, Grid 3×3 batch, Favorite/Recent/Mood.</li>
            </ul>
          </div>
          <div class="info-card">
            <h4 style="margin-top:0;">v1.8.0 · Build #8 <span style="color:var(--text-dim); font-weight:500;">(2026-12-28)</span></h4>
            <ul style="margin-bottom:0;">
              <li>Perbaikan 8 bug audit (batas canvas iOS, batch order/memory, validasi preset, ikon PNG, viewport zoom).</li>
            </ul>
          </div>
        `,
        shortcuts: `
          <h4>Keyboard (Desktop)</h4>
          <ul>
            <li><span class="kbd">O</span> — Buka foto (bisa multi-pilih)</li>
            <li><span class="kbd">B</span> — Buka Batch Editor / Grid 3×3</li>
            <li><span class="kbd">A</span> — Auto Enhance</li>
            <li><span class="kbd">S</span> — Split Compare Before/After</li>
            <li><span class="kbd">Space</span> — Tahan untuk lihat Before</li>
            <li><span class="kbd">H</span> — Toggle Histogram RGB</li>
            <li><span class="kbd">⌘Z</span> / <span class="kbd">⌘⇧Z</span> — Undo / Redo</li>
            <li><span class="kbd">R</span> — Reset ke Original</li>
            <li><span class="kbd">E</span> — Export resolusi penuh</li>
            <li><span class="kbd">⌘V</span> — Tempel foto dari clipboard</li>
          </ul>
          <h4>Gesture (HP / Tablet)</h4>
          <ul>
            <li><strong>Tekan &amp; tahan foto</strong> — intip Before (asli).</li>
            <li><strong>Double-tap foto</strong> — masuk/keluar fullscreen bersih.</li>
            <li><strong>Ketuk nilai slider</strong> — reset parameter ke <code>0</code>.</li>
          </ul>
        `
      };

      function renderInfoTab(tabId) {
        infoTabs.querySelectorAll(".info-tab").forEach((t) => t.classList.toggle("active", t.dataset.infoTab === tabId));
        infoBody.innerHTML = INFO_PAGES[tabId] || INFO_PAGES.about;
        if (tabId === "privacy") {
          const clrBtn = document.getElementById("clearLocalDataBtn");
          if (clrBtn) {
            clrBtn.addEventListener("click", () => {
              if (!confirm("Hapus semua custom preset, favorit, dan riwayat look dari browser ini?")) return;
              try {
                localStorage.removeItem(STORAGE_KEY);
                localStorage.removeItem("chroma.favorites");
                localStorage.removeItem("chroma.recent");
              } catch {}
              customPresets = [];
              renderPresetGrids();
              if (mobileTab === "presets") renderMobileTray();
              showToast("Data lokal sudah dibersihkan");
            });
          }
        }
      }
      function openInfoModal(tabId = "about") {
        renderInfoTab(tabId);
        infoModal.classList.add("show");
      }
      if (infoBtn) infoBtn.addEventListener("click", () => openInfoModal("about"));
      if (footerVerBtn) footerVerBtn.addEventListener("click", () => openInfoModal("changelog"));
      if (closeInfoBtn) closeInfoBtn.addEventListener("click", () => infoModal.classList.remove("show"));
      if (infoModal) infoModal.addEventListener("click", (e) => { if (e.target === infoModal) infoModal.classList.remove("show"); });
      if (infoTabs) infoTabs.querySelectorAll(".info-tab").forEach((t) => t.addEventListener("click", () => renderInfoTab(t.dataset.infoTab)));

      // Native 1-tap Install App (PWA beforeinstallprompt on Android/Desktop Chrome)
      let deferredInstallPrompt = null;
      const installAppBtn = document.getElementById("installAppBtn");
      window.addEventListener("beforeinstallprompt", (e) => {
        e.preventDefault();
        deferredInstallPrompt = e;
        if (installAppBtn) installAppBtn.style.display = "inline-flex";
      });
      if (installAppBtn) {
        installAppBtn.addEventListener("click", async () => {
          if (!deferredInstallPrompt) {
            showToast("Menu ⋮ Chrome → Add to Home screen → Install");
            return;
          }
          deferredInstallPrompt.prompt();
          try { await deferredInstallPrompt.userChoice; } catch {}
          deferredInstallPrompt = null;
          installAppBtn.style.display = "none";
        });
      }
      window.addEventListener("appinstalled", () => {
        deferredInstallPrompt = null;
        if (installAppBtn) installAppBtn.style.display = "none";
        showToast("Chroma Studio by Vive installed!");
      });

      if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
        window.addEventListener("load", () => {
          navigator.serviceWorker.register("./sw.js").catch(() => {});
        });
      }
    })();
