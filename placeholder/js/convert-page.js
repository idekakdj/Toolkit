/* ============================================================
   Placeholder — converter page UI
   ============================================================ */

(function () {
  'use strict';

  const E = window.PlaceholderEngine;

  const dropzone = document.getElementById('dropzone');
  const fileInput = document.getElementById('fileInput');
  const workspace = document.getElementById('workspace');
  const fileBadge = document.getElementById('fileBadge');
  const fileName = document.getElementById('fileName');
  const fileSize = document.getElementById('fileSize');
  const fileType = document.getElementById('fileType');
  const removeBtn = document.getElementById('removeBtn');
  const targetSelect = document.getElementById('targetSelect');
  const qualityControl = document.getElementById('qualityControl');
  const qualityRange = document.getElementById('qualityRange');
  const qualityVal = document.getElementById('qualityVal');
  const resizeControl = document.getElementById('resizeControl');
  const resizeWidth = document.getElementById('resizeWidth');
  const resizeHeight = document.getElementById('resizeHeight');
  const resizeAspect = document.getElementById('resizeAspect');
  const optHint = document.getElementById('optHint');
  const convertBtn = document.getElementById('convertBtn');
  const statusEl = document.getElementById('status');
  const statusText = document.getElementById('statusText');
  const errorBox = document.getElementById('errorBox');
  const resultView = document.getElementById('resultView');
  const resultName = document.getElementById('resultName');
  const resultSize = document.getElementById('resultSize');
  const downloadBtn = document.getElementById('downloadBtn');
  const againBtn = document.getElementById('againBtn');
  const multiView = document.getElementById('multiView');
  const multiList = document.getElementById('multiList');
  const multiSkipped = document.getElementById('multiSkipped');
  const pageSizeSelect = document.getElementById('pageSizeSelect');
  const multiQuality = document.getElementById('multiQuality');
  const pdfName = document.getElementById('pdfName');
  const addMoreBtn = document.getElementById('addMoreBtn');
  const clearMultiBtn = document.getElementById('clearMultiBtn');
  const combineBtn = document.getElementById('combineBtn');
  const multiStatus = document.getElementById('multiStatus');
  const multiStatusText = document.getElementById('multiStatusText');

  let revision = 0;
  let busy = false;
  let currentFile = null;
  let currentDet = null;
  let conversions = [];
  let downloadUrl = null;
  let batch = [];          // files being combined into one PDF: { file, det, kind }
  let skipped = [];        // names of chosen files that cannot go into a PDF
  let appendNext = false;  // the next file pick adds to the batch instead of replacing it

  const show = (el) => el.classList.remove('hidden');
  const hide = (el) => el.classList.add('hidden');
  function lockOptions(locked) {
    targetSelect.disabled = qualityRange.disabled = locked;
    resizeWidth.disabled = resizeHeight.disabled = resizeAspect.disabled = locked;
  }
  function resetSize() {
    resizeWidth.value = resizeHeight.value = '';
    resizeAspect.checked = true;
  }

  function showError(msg) {
    errorBox.textContent = msg;
    show(errorBox);
  }

  function clearError() {
    hide(errorBox);
    errorBox.textContent = '';
  }

  function resetAll() {
    revision++;
    busy = false;
    lockOptions(false);
    resetSize();
    currentFile = null;
    currentDet = null;
    conversions = [];
    batch = [];
    skipped = [];
    appendNext = false;
    if (downloadUrl) { URL.revokeObjectURL(downloadUrl); downloadUrl = null; }
    fileInput.value = '';
    clearError();
    hide(workspace);
    hide(multiView);
    hide(multiStatus);
    lockMulti(false);
    hide(resultView);
    hide(statusEl);
    show(dropzone);
    convertBtn.disabled = false;
    document.getElementById('browseBtn').focus();
  }

  function selectedConversion() {
    return conversions[parseInt(targetSelect.value, 10)] || null;
  }

  function refreshOptionUI() {
    const conv = selectedConversion();
    if (!conv) return;
    if (conv.needsQuality) show(qualityControl); else hide(qualityControl);
    if (conv.resize) show(resizeControl); else hide(resizeControl);
    if (conv.hint) {
      optHint.textContent = conv.hint;
      show(optHint);
    } else {
      hide(optHint);
    }
  }

  // Everything is converted in this tab's memory; a very large file would only freeze the
  // browser, so it is refused up front with a clear message.
  const MAX_INPUT_BYTES = 300 * 1024 * 1024;

  async function acceptFile(file) {
    if (!file) return;
    if (file.size > MAX_INPUT_BYTES) {
      showError('That file is too large (' + E.formatBytes(file.size) + '). The limit is ' + E.formatBytes(MAX_INPUT_BYTES) + '.');
      return;
    }
    const token = ++revision;
    busy = false;
    currentFile = null;
    conversions = [];
    convertBtn.disabled = true;
    lockOptions(false);
    resetSize();
    hide(statusEl);
    clearError();
    hide(resultView);
    if (downloadUrl) { URL.revokeObjectURL(downloadUrl); downloadUrl = null; }

    let det;
    try {
      det = await E.detectFile(file);
    } catch (err) {
      if (token !== revision) return;
      showError('Could not read that file: ' + err.message);
      return;
    }

    if (token !== revision) return;
    batch = [];
    skipped = [];
    hide(multiView);
    currentFile = file;
    currentDet = det;
    conversions = E.getConversions(det);

    // file card
    const badge = det.id === 'binary' ? (det.ext ? det.ext.slice(0, 4) : 'FILE') : det.id;
    fileBadge.textContent = badge.toUpperCase().slice(0, 4);
    fileName.textContent = file.name;
    fileSize.textContent = E.formatBytes(file.size);
    fileType.textContent = 'Detected: ' + det.label;

    // dropdown
    targetSelect.innerHTML = '';
    conversions.forEach((conv, i) => {
      const opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = conv.label;
      targetSelect.appendChild(opt);
    });

    hide(dropzone);
    show(workspace);
    targetSelect.focus();
    convertBtn.disabled = conversions.length === 0;

    if (conversions.length === 0) {
      showError('No client-side conversions are available for this file type.');
      hide(qualityControl);
      hide(optHint);
    } else {
      refreshOptionUI();
    }
  }

  async function runConversion() {
    const conv = selectedConversion();
    if (!conv || !currentFile || busy) return;
    const token = revision;
    const file = currentFile, det = currentDet;
    const quality = parseFloat(qualityRange.value);
    const sizeOptions = conv.resize ? {
      width: resizeWidth.value.trim() ? Number(resizeWidth.value) : undefined,
      height: resizeHeight.value.trim() ? Number(resizeHeight.value) : undefined,
      keepAspect: resizeAspect.checked,
    } : {};
    if ([sizeOptions.width, sizeOptions.height].some(n => n !== undefined && (!Number.isInteger(n) || n < 1 || n > 8000))) {
      showError('Image dimensions must be whole numbers from 1 to 8000.');
      return;
    }
    busy = true;
    lockOptions(true);

    clearError();
    convertBtn.disabled = true;
    statusText.textContent = 'Converting ' + currentDet.label + ' → ' + conv.label.replace(/\s*\(.*\)$/, '') + '…';
    show(statusEl);

    // let the spinner paint before heavy synchronous work starts
    await new Promise((r) => setTimeout(r, 50));

    if (token !== revision) return;
    const started = performance.now();
    try {
      const blob = await conv.run(file, det, {
        quality,
        ...sizeOptions,
      });
      if (token !== revision) return;
      busy = false;
      lockOptions(false);
      const secs = (performance.now() - started) / 1000;
      const elapsed = secs < 0.1 ? 'under 0.1' : secs.toFixed(1);

      if (downloadUrl) URL.revokeObjectURL(downloadUrl);
      downloadUrl = URL.createObjectURL(blob);

      const outName = E.baseName(file.name) + '.' + conv.ext;
      downloadBtn.href = downloadUrl;
      downloadBtn.setAttribute('download', outName);
      resultName.textContent = outName;
      resultSize.textContent = E.formatBytes(blob.size) + ' · done in ' + elapsed + 's';

      hide(statusEl);
      hide(workspace);
      show(resultView);
      downloadBtn.focus();
    } catch (err) {
      if (token !== revision) return;
      busy = false;
      lockOptions(false);
      hide(statusEl);
      convertBtn.disabled = false;
      showError(err && err.message ? err.message : 'The conversion failed unexpectedly.');
    }
  }

  /* ---------------- several files → one PDF ---------------- */

  const KIND_LABEL = { image: 'Image · one page', text: 'Text pages' };

  function lockMulti(locked) {
    [pageSizeSelect, multiQuality, pdfName, addMoreBtn, clearMultiBtn, combineBtn].forEach((el) => { el.disabled = locked; });
    multiList.querySelectorAll('button').forEach((b) => { b.disabled = locked; });
    if (!locked) renderMoveState();
  }

  function renderMoveState() {
    multiList.querySelectorAll('.multi-item').forEach((li, i) => {
      li.querySelector('.move-up').disabled = i === 0;
      li.querySelector('.move-down').disabled = i === batch.length - 1;
    });
  }

  function iconButton(cls, label, glyph, onClick) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'multi-icon-btn ' + cls;
    b.setAttribute('aria-label', label);
    b.title = label;
    b.textContent = glyph;
    b.addEventListener('click', onClick);
    return b;
  }

  function renderBatch(focusIndex, focusCls) {
    multiList.textContent = '';
    batch.forEach((entry, i) => {
      const li = document.createElement('li');
      li.className = 'multi-item';
      li.dataset.index = String(i);
      const grip = document.createElement('span');
      grip.className = 'drag-handle';
      grip.title = 'Drag to reorder';
      grip.setAttribute('aria-hidden', 'true');
      grip.textContent = '⋮⋮';
      li.addEventListener('pointerdown', (e) => startDrag(e, li));
      const badge = document.createElement('span');
      badge.className = 'multi-badge';
      badge.textContent = String(entry.det.id === 'binary' ? 'file' : entry.det.id).toUpperCase().slice(0, 4);
      const info = document.createElement('div');
      info.className = 'multi-info';
      const name = document.createElement('div');
      name.className = 'multi-name';
      name.textContent = entry.file.name;
      const sub = document.createElement('div');
      sub.className = 'multi-sub-line';
      sub.textContent = E.formatBytes(entry.file.size) + ' · ' + KIND_LABEL[entry.kind];
      info.append(name, sub);
      const actions = document.createElement('div');
      actions.className = 'multi-item-actions';
      actions.append(
        iconButton('move-up', 'Move ' + entry.file.name + ' up', '↑', () => moveItem(i, -1, 'move-up')),
        iconButton('move-down', 'Move ' + entry.file.name + ' down', '↓', () => moveItem(i, 1, 'move-down')),
        iconButton('remove-item', 'Remove ' + entry.file.name, '✕', () => removeItem(i)),
      );
      li.append(grip, badge, info, actions);
      multiList.appendChild(li);
    });
    renderMoveState();
    if (skipped.length) {
      multiSkipped.textContent = 'Skipped (these can’t go into a PDF): ' + skipped.join(', ');
      show(multiSkipped);
    } else {
      hide(multiSkipped);
    }
    combineBtn.disabled = batch.length === 0;
    combineBtn.textContent = batch.length === 1 ? 'Make a PDF' : 'Combine ' + batch.length + ' files into one PDF';
    if (focusIndex !== undefined) {
      const row = multiList.children[Math.max(0, Math.min(focusIndex, batch.length - 1))];
      const target = row && (row.querySelector('.' + focusCls + ':not(:disabled)') || row.querySelector('button:not(:disabled)'));
      (target || combineBtn).focus();
    }
  }

  // Drag a row to a new position: anywhere on the row with a mouse, by the grip on touch screens
  // (so the list can still be scrolled with a finger). The ↑/↓ buttons do the same from the keyboard.
  function startDrag(e, li) {
    if (busy || e.button !== 0 || e.target.closest('button')) return;
    if (e.pointerType !== 'mouse' && !e.target.closest('.drag-handle')) return;
    e.preventDefault();
    const pid = e.pointerId;
    const from = Number(li.dataset.index);
    const startY = e.clientY;
    let dragging = false;
    const move = (ev) => {
      if (ev.pointerId !== pid) return;
      if (!dragging) {
        if (Math.abs(ev.clientY - startY) < 4) return;
        dragging = true;
        li.classList.add('dragging');
        multiList.classList.add('is-sorting');
      }
      let before = null;
      for (const other of multiList.children) {
        if (other === li) continue;
        const r = other.getBoundingClientRect();
        if (ev.clientY < r.top + r.height / 2) { before = other; break; }
      }
      if (before !== li.nextElementSibling) multiList.insertBefore(li, before);
      const box = multiList.getBoundingClientRect();
      if (ev.clientY < box.top + 28) multiList.scrollTop -= 14;
      else if (ev.clientY > box.bottom - 28) multiList.scrollTop += 14;
    };
    const end = (ev) => {
      if (ev.pointerId !== pid) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      if (ev.type === 'pointerup') move(ev);   // a fast drag may arrive as a single jump
      if (!dragging) return;
      li.classList.remove('dragging');
      multiList.classList.remove('is-sorting');
      const order = Array.from(multiList.children, (row) => Number(row.dataset.index));
      const to = order.indexOf(from);
      batch = order.map((i) => batch[i]);
      renderBatch();
      const row = multiList.children[to];
      if (row) row.classList.add('just-moved');
    };
    // Listen on the window: the pointer soon leaves the row it started on.
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }

  function moveItem(i, delta, cls) {
    const j = i + delta;
    if (busy || j < 0 || j >= batch.length) return;
    [batch[i], batch[j]] = [batch[j], batch[i]];
    renderBatch(j, cls);
  }

  function removeItem(i) {
    if (busy) return;
    batch.splice(i, 1);
    if (!batch.length && !skipped.length) { resetAll(); return; }
    renderBatch(i, 'remove-item');
  }

  async function acceptMany(files, append) {
    if (!files.length) return;
    const token = ++revision;
    busy = false;
    clearError();
    hide(resultView);
    if (downloadUrl) { URL.revokeObjectURL(downloadUrl); downloadUrl = null; }
    const limits = E.COMBINE_LIMITS;
    const base = append ? batch.slice() : [];
    const baseSkipped = append ? skipped.slice() : [];
    if (base.length + files.length > limits.maxFiles) {
      showError('You can combine at most ' + limits.maxFiles + ' files at once.');
      return;
    }
    const total = base.reduce((s, e) => s + e.file.size, 0) + files.reduce((s, f) => s + f.size, 0);
    if (total > limits.maxTotalBytes) {
      showError('Those files add up to ' + E.formatBytes(total) + '. The limit is ' + E.formatBytes(limits.maxTotalBytes) + ' in total.');
      return;
    }
    const added = [], newSkipped = [];
    for (const file of files) {
      let det = null;
      try { det = await E.detectFile(file); } catch (e) { det = null; }
      if (token !== revision) return;
      const kind = det ? E.combineKind(det) : null;
      if (kind) added.push({ file, det, kind }); else newSkipped.push(file.name);
    }
    batch = base.concat(added);
    skipped = baseSkipped.concat(newSkipped);
    currentFile = null;
    currentDet = null;
    conversions = [];
    hide(dropzone);
    hide(workspace);
    hide(multiStatus);
    show(multiView);
    lockMulti(false);
    renderBatch();
    if (!batch.length) {
      showError('None of these files can go into a PDF. Choose images or text files (TXT, Markdown, HTML, CSV, JSON, XML or YAML).');
      addMoreBtn.focus();
    } else {
      combineBtn.focus();
    }
  }

  // One file keeps the normal converter; several files (or "Add more files") go to the PDF combiner.
  function acceptFiles(list) {
    const files = Array.from(list || []);
    const append = appendNext;
    appendNext = false;
    if (!files.length) return;
    if (append || files.length > 1) acceptMany(files, append);
    else acceptFile(files[0]);
  }

  function cleanPdfName(value) {
    const name = String(value || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\.pdf$/i, '').trim().slice(0, 80);
    return name || 'combined';
  }

  async function runCombine() {
    if (!batch.length || busy) return;
    const token = revision;
    const name = cleanPdfName(pdfName.value);
    const count = batch.length;
    busy = true;
    clearError();
    lockMulti(true);
    multiStatusText.textContent = 'Combining…';
    show(multiStatus);
    const started = performance.now();
    try {
      const blob = await E.combineToPDF(
        batch.map((e) => ({ file: e.file, det: e.det })),
        { pageSize: pageSizeSelect.value, quality: parseFloat(multiQuality.value) },
        async (i, total, file) => {
          if (token !== revision) throw new Error('Cancelled.');
          multiStatusText.textContent = 'Adding ' + (i + 1) + ' of ' + total + ': ' + file.name + '…';
          await new Promise((r) => setTimeout(r, 0));   // let the status paint between files
        },
      );
      if (token !== revision) return;
      busy = false;
      lockMulti(false);
      hide(multiStatus);
      const secs = (performance.now() - started) / 1000;
      if (downloadUrl) URL.revokeObjectURL(downloadUrl);
      downloadUrl = URL.createObjectURL(blob);
      downloadBtn.href = downloadUrl;
      downloadBtn.setAttribute('download', name + '.pdf');
      resultName.textContent = name + '.pdf';
      resultSize.textContent = E.formatBytes(blob.size) + ' · ' + count + (count === 1 ? ' file' : ' files') + ' · done in ' + (secs < 0.1 ? 'under 0.1' : secs.toFixed(1)) + 's';
      hide(multiView);
      show(resultView);
      downloadBtn.focus();
    } catch (err) {
      if (token !== revision) return;
      busy = false;
      lockMulti(false);
      hide(multiStatus);
      showError(err && err.message ? err.message : 'Combining the files failed unexpectedly.');
    }
  }

  /* ---------------- events ---------------- */

  dropzone.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    const files = Array.from(fileInput.files || []);
    fileInput.value = '';            // the File objects are kept; this lets the same file be picked again
    acceptFiles(files);
  });
  addMoreBtn.addEventListener('click', () => { appendNext = true; fileInput.click(); });
  clearMultiBtn.addEventListener('click', resetAll);
  combineBtn.addEventListener('click', runCombine);

  ['dragenter', 'dragover'].forEach((evt) =>
    dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    }));
  ['dragleave', 'drop'].forEach((evt) =>
    dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
    }));
  dropzone.addEventListener('drop', (e) => {
    if (e.dataTransfer.files && e.dataTransfer.files.length) acceptFiles(e.dataTransfer.files);
  });

  // also accept drops anywhere on the page while the dropzone is visible, and add to the
  // list while combining files into a PDF
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => {
    e.preventDefault();
    if (!e.dataTransfer.files || !e.dataTransfer.files.length) return;
    if (!dropzone.classList.contains('hidden') && !dropzone.contains(e.target)) {
      acceptFiles(e.dataTransfer.files);
    } else if (!multiView.classList.contains('hidden') && !busy) {
      appendNext = true;
      acceptFiles(e.dataTransfer.files);
    }
  });

  targetSelect.addEventListener('change', () => { clearError(); refreshOptionUI(); });
  qualityRange.addEventListener('input', () => {
    qualityVal.textContent = Math.round(parseFloat(qualityRange.value) * 100) + '%';
  });
  convertBtn.addEventListener('click', runConversion);
  removeBtn.addEventListener('click', resetAll);
  againBtn.addEventListener('click', resetAll);

  // Allow companion scripts (e.g. design-import.js) to push a file into the
  // pipeline as if the user had dropped it.
  window.PlaceholderConvert = { acceptFile, acceptFiles, resetAll };
})();
