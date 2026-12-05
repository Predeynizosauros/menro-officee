// core/photostore.js - up to 5 small photos for any record (used by the nest monitor).
import { db } from "./firebase.js";
import { doc, getDoc, setDoc, deleteDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

export function photoStore(col, max = 5) {
  const cache = new Map();                                    // recordId -> [{n, data}]
  const slots = Array.from({ length: max }, (_, i) => i + 1);
  return {
    cache, max,
    async get(id) {
      const got = await Promise.all(slots.map(async n => { const s = await getDoc(doc(db, col, id + "_" + n)); return s.exists() ? { n, data: s.data().data } : null; }));
      return got.filter(Boolean);
    },
    async add(id, dataUrl, user) {
      const list = cache.get(id) || [], n = slots.find(x => !list.some(p => p.n === x));
      if (!n) throw new Error("Up to " + max + " photos.");
      await setDoc(doc(db, col, id + "_" + n), { refId: id, n, data: dataUrl, createdBy: user.name, createdAt: new Date().toISOString() });
      cache.set(id, [...list, { n, data: dataUrl }].sort((a, b) => a.n - b.n));
    },
    async remove(id, n) { await deleteDoc(doc(db, col, id + "_" + n)); cache.set(id, (cache.get(id) || []).filter(p => p.n !== n)); },
    async removeAll(id) { for (const n of slots) await deleteDoc(doc(db, col, id + "_" + n)); cache.delete(id); }
  };
}