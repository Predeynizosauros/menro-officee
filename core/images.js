// core/images.js - up to 5 photos per letter, shrunk in the browser and kept in the database.
// (Firebase's own file storage needs a paid plan, so each picture is stored as a small JPEG instead.)
import { db } from "./firebase.js";
import { doc, getDoc, setDoc, deleteDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

export const MAX_PHOTOS = 5;
export const imageCache = new Map();            // letterId -> [{n, data}, ...]
export const errText = err => err.code === "permission-denied" ? "Your account is not allowed to do that." : (err.message || err.code || "Something went wrong.");
// Photo 1 keeps the plain letter id (so photos saved before this change still work); the others add _2, _3...
const pid = (letterId, n) => n === 1 ? String(letterId) : String(letterId) + "_" + n;

// Makes a phone photo small enough: longest side 1600px, then smaller if still too heavy.
export async function compressImage(file) {
  if (!file.type.startsWith("image/")) throw new Error("Please choose a picture.");
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error("That file could not be read as a picture.")); i.src = url; });
    let max = 1600, q = 0.72, out = "";
    for (let n = 0; n < 6; n++) {
      const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      out = c.toDataURL("image/jpeg", q);
      if (out.length < 600000) return out;
      max *= 0.8; q = Math.max(0.5, q - 0.07);
    }
    if (out.length >= 900000) throw new Error("That picture is too large even after shrinking. Try a smaller one.");
    return out;
  } finally { URL.revokeObjectURL(url); }
}

export async function getLetterImages(letterId) {
  const got = await Promise.all(Array.from({ length: MAX_PHOTOS }, (_, i) => i + 1).map(async n => {
    const s = await getDoc(doc(db, "letterImages", pid(letterId, n)));
    return s.exists() ? { n, data: s.data().data } : null;
  }));
  return got.filter(Boolean);
}
export async function saveLetterImageAt(letterId, n, dataUrl, user) {
  await setDoc(doc(db, "letterImages", pid(letterId, n)), { data: dataUrl, createdBy: user.name, createdAt: new Date().toISOString() });
}
// Adds one photo in the first free spot and keeps the cache in step.
export async function addLetterImage(letterId, dataUrl, user) {
  const list = imageCache.get(String(letterId)) || [];
  const n = [1, 2, 3, 4, 5].find(x => !list.some(p => p.n === x));
  if (!n) throw new Error("A letter can have up to " + MAX_PHOTOS + " photos.");
  await saveLetterImageAt(letterId, n, dataUrl, user);
  imageCache.set(String(letterId), [...list, { n, data: dataUrl }].sort((a, b) => a.n - b.n));
}
export async function deleteLetterImage(letterId, n) {
  await deleteDoc(doc(db, "letterImages", pid(letterId, n)));
  imageCache.set(String(letterId), (imageCache.get(String(letterId)) || []).filter(p => p.n !== n));
}