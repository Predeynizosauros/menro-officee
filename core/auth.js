// core/auth.js - login, logout, and which account is which role.
import { auth } from "./firebase.js";
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

// The Firestore security rules use the same emails.
export const ACCOUNTS = {
  "jem@menro.test":    { name: "Jem",    role: "receiving", label: "Receiving" },
  "jean@menro.test":   { name: "Jean",   role: "approval",  label: "Approval" },
  "raiza@menro.test":  { name: "Raiza",  role: "approval",  label: "Approval" },
  "jayson@menro.test": { name: "Jayson", role: "archiving", label: "Archiving" },
  "cj@menro.test":     { name: "CJ",     role: "archiving", label: "Archiving" },   // same letter work as Jayson, but no nests or inventory (see main.js and firestore.rules)
  "jc@menro.test":     { name: "Sir JC", role: "menro",     label: "MENRO" },
  "zeus@menro.test":   { name: "Zeus", role: "pr",        label: "Purchase Requests" },
  "alan@menro.test":   { name: "Alan", role: "payroll",    label: "Payroll Tracking" },
  "tv@menro.test":     { name: "TV Display", role: "tv",    label: "TV Display" }
};
export const logout = () => signOut(auth);

function friendly(code) {
  if (["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found", "auth/invalid-email"].includes(code)) return "Wrong email or password.";
  if (code === "auth/too-many-requests") return "Too many tries. Please wait a few minutes and try again.";
  if (code === "auth/network-request-failed") return "No internet connection.";
  if (code === "auth/unauthorized-domain") return "This web address is not allowed yet. Add it in Firebase: Authentication, Settings, Authorized domains.";
  return "Could not log in (" + code + ").";
}

// cb(user) is called with {email, uid, name, role, label}, or with null when logged out.
export function onUser(cb) {
  const form = document.querySelector("#loginBox form");
  const msg = form.querySelector(".lg-msg"), btn = form.querySelector("button");
  form.onsubmit = async e => {
    e.preventDefault(); msg.textContent = ""; btn.disabled = true;
    try { await signInWithEmailAndPassword(auth, form.email.value.trim(), form.password.value); }
    catch (err) { msg.textContent = friendly(err.code); }
    finally { btn.disabled = false; }
  };
  onAuthStateChanged(auth, u => {
    if (!u) { form.password.value = ""; return cb(null); }
    const a = ACCOUNTS[(u.email || "").toLowerCase()];
    if (!a) { signOut(auth); msg.textContent = "This account is not set up for the office system."; return cb(null); }
    cb({ email: u.email, uid: u.uid, ...a });
  });
}