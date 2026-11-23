// core/firebase.js - the one place that connects to Firebase.
// These values only say which project to use. They are not passwords.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const app = initializeApp({
  apiKey: "AIzaSyDJIuOwpH88m3_fYjk2GkZnxUXlZuxCTGQ",
  authDomain: "menro-sariaya-office.firebaseapp.com",
  projectId: "menro-sariaya-office",
  storageBucket: "menro-sariaya-office.firebasestorage.app",
  messagingSenderId: "688300126269",
  appId: "1:688300126269:web:e5918e67ff82838328fa54"
});
export const auth = getAuth(app);
export const db = getFirestore(app);
