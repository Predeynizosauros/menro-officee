// extras/photos.js - photo documentation for a document: up to 20 photos, 4 per page, each with a caption, size and fit.
import { esc } from "../core/ui.js";
import { loadPhotos, savePhoto, deletePhoto } from "../core/documents.js";
import { compressImage, errText } from "../core/images.js";
import { takePhoto } from "../core/camera.js";

export const MAX_PHOTOS = 20;
export const newState = () => ({ photos: [], removed: [], loaded: true });

export const panelHtml = () => `<h3>Photo documentation</h3>
  <p class="note" style="margin:0 0 8px">4 photos per page, on extra pages after the form. A new page is added after every 4 photos (up to ${MAX_PHOTOS}).</p>
  <label class="fl1">Add photos<input type="file" id="phFile" accept="image/*" multiple></label>
  <label class="fl1">Size of all photos <span id="phAllN">100%</span><input type="range" id="phAll" min="40" max="100" step="5" value="100"></label>
  <div style="margin:-6px 0 10px"><button type="button" class="btn alt" id="phCam">Take a photo with the camera</button></div><div id="phThumbs" class="gal"></div>`;

// The photo pages. wrap(inner) puts a page header and footer around one page's content.
export function pagesHtml(photos, wrap) {
  let out = "";
  for (let i = 0; i < photos.length; i += 4) {
    const cells = [0, 1, 2, 3].map(k => { const p = photos[i + k];
      return p ? `<figure><div class="rph"><img src="${p.data}" alt="" style="width:${p.size || 100}%;height:${p.size || 100}%;object-fit:${p.fit === "contain" ? "contain;border:0" : "cover"}"></div><figcaption>${esc(p.caption || "")}</figcaption></figure>` : '<figure class="empty"></figure>'; }).join("");
    out += wrap(`<h2 class="rt2">Photo Documentation</h2><div class="rgrid">${cells}</div>`);
  }
  return out;
}
export const metaOf = cur => cur.photos.map(p => ({ key: p.key, caption: p.caption || "", size: p.size || 100, fit: p.fit || "cover" }));

// Brings the photos of a saved document back, in their saved order.
export async function restore(cur) {
  const list = await loadPhotos(cur.id), meta = cur.data.photos || [];
  cur.photos = meta.map(m => { const f = list.find(x => x.key === m.key); return f ? { key: m.key, data: f.data, caption: m.caption || "", size: m.size || 100, fit: m.fit || "cover", saved: true } : null; }).filter(Boolean);
  cur.loaded = true;
}
export async function persist(docId, cur, user) {
  for (const p of cur.photos) if (!p.saved) { await savePhoto(docId, p, user); p.saved = true; }
  for (const k of cur.removed) await deletePhoto(docId, k);
  cur.removed = [];
}

// Connects the panel's buttons. onChange runs after anything that changes the photo pages.
export function wire(sec, cur, { msg, onChange }) {
  const q = s => sec.querySelector(s);
  let tmr = 0; const later = () => { clearTimeout(tmr); tmr = setTimeout(onChange, 250); };
  const draw = () => {
    q("#phThumbs").innerHTML = cur.photos.map((p, i) => `<figure class="gi"><img class="prev" src="${p.data}" alt=""><input data-cap="${i}" placeholder="Caption (optional)" value="${esc(p.caption || "")}" style="max-width:200px">
      <label style="flex-direction:row;align-items:center;gap:6px">Size <input type="range" data-size="${i}" min="40" max="100" step="5" value="${p.size || 100}" style="width:110px"><span>${p.size || 100}%</span></label>
      <select data-fit="${i}" style="max-width:200px"><option value="cover"${p.fit === "contain" ? "" : " selected"}>Fill the box (crops edges)</option><option value="contain"${p.fit === "contain" ? " selected" : ""}>Show the whole photo</option></select>
      <button type="button" class="tk-act" data-trm="${i}">Remove</button></figure>`).join("");
    q("#phCam").textContent = cur.photos.length ? "Take another photo" : "Take a photo with the camera";
  };
  async function add(files) {
    msg.textContent = "";
    for (const f of files) {
      if (cur.photos.length >= MAX_PHOTOS) { msg.textContent = "Up to " + MAX_PHOTOS + " photos per document."; break; }
      try { cur.photos.push({ key: Math.random().toString(36).slice(2, 8), data: await compressImage(f), caption: "", size: 100, fit: "cover", saved: false }); }
      catch (err) { msg.textContent = errText(err); }
    }
    draw(); onChange();
  }
  q("#phFile").onchange = e => { const l = [...e.target.files]; e.target.value = ""; add(l); };
  q("#phCam").onclick = async () => { try { const b = await takePhoto(); if (b) add([b]); } catch (err) { msg.textContent = err.message; } };
  sec.addEventListener("input", e => {
    const t = e.target;
    if (t.dataset.cap !== undefined) cur.photos[+t.dataset.cap].caption = t.value;
    else if (t.dataset.size !== undefined) { cur.photos[+t.dataset.size].size = +t.value; t.nextElementSibling.textContent = t.value + "%"; }
    else if (t.dataset.fit !== undefined) cur.photos[+t.dataset.fit].fit = t.value;
    else if (t.id === "phAll") { cur.photos.forEach(p => { p.size = +t.value; }); q("#phAllN").textContent = t.value + "%"; draw(); }
    else return;
    later();
  });
  sec.addEventListener("click", e => {
    const b = e.target.closest("[data-trm]"); if (!b) return;
    const [p] = cur.photos.splice(+b.dataset.trm, 1); if (p.saved) cur.removed.push(p.key);
    draw(); onChange();
  });
  draw();
  return { draw };
}