// core/documents.js - saved documents (inspection letters now, other outgoing letters next).
import { db } from "./firebase.js";
import { collection, onSnapshot, doc, setDoc, updateDoc, deleteDoc, getDocs, query, where } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// The signatory on every document is fixed.
export const SIGNATORY = { name: "JOHN CARLO D. MANALO", title: "MENRO" };

export function watchDocuments(ok, fail) {
  return onSnapshot(collection(db, "documents"), s => {
    const list = s.docs.map(d => ({ ...d.data(), id: d.id }));
    list.sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
    ok(list);
  }, fail || console.error);
}

// Saves a new document, or updates the one being edited. Returns its id.
export async function saveDocument({ id, kind, letterId, title, data }, user) {
  const now = new Date().toISOString(), clean = JSON.parse(JSON.stringify(data));
  if (id) { await updateDoc(doc(db, "documents", id), { letterId: letterId || "", title, data: clean, updatedBy: user.name, updatedAt: now }); return id; }
  const nid = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  await setDoc(doc(db, "documents", nid), { kind, letterId: letterId || "", title, data: clean, createdBy: user.name, createdAt: now, updatedBy: user.name, updatedAt: now });
  return nid;
}

// Photos of a report live in their own records (one picture each), so a report never gets too big to save.
export async function loadPhotos(docId) {
  const s = await getDocs(query(collection(db, "reportPhotos"), where("docId", "==", docId)));
  return s.docs.map(d => ({ key: d.data().key, data: d.data().data }));
}
export async function savePhoto(docId, p, user) {
  await setDoc(doc(db, "reportPhotos", docId + "_" + p.key), { docId, key: p.key, data: p.data, createdBy: user.name, createdAt: new Date().toISOString() });
}
export const deletePhoto = (docId, key) => deleteDoc(doc(db, "reportPhotos", docId + "_" + key));