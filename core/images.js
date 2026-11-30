// core/images.js - one photo per letter, shrunk in the browser and kept in the database.
// (Firebase's own file storage needs a paid plan, so the picture is stored as a small JPEG instead.)
import { db } from "./firebase.js";
import { doc, getDoc, setDoc, deleteDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

export const imageCache = new Map();            // letterId -> picture text, or null when there is none
export const errText = err => err.code === "permission-denied" ? "Your account is not allowed to do that." : (err.message || err.code || "Something went wrong.");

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

export async function getLetterImage(letterId) {
  const s = await getDoc(doc(db, "letterImages", String(letterId)));
  return s.exists() ? s.data().data : null;
}
export async function saveLetterImage(letterId, dataUrl, user) {
  await setDoc(doc(db, "letterImages", String(letterId)), { data: dataUrl, createdBy: user.name, createdAt: new Date().toISOString() });
  imageCache.set(String(letterId), dataUrl);
}
export async function deleteLetterImage(letterId) {
  await deleteDoc(doc(db, "letterImages", String(letterId)));
  imageCache.set(String(letterId), null);
}