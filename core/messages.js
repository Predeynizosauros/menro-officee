// core/messages.js - private chats and the shared office chat.
import { db } from "./firebase.js";
import { ACCOUNTS } from "./auth.js";
import {
  addDoc, collection, doc, limit, onSnapshot, orderBy, query, setDoc, where,
  runTransaction, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

export const MAX_MESSAGE_LENGTH = 2000;
const OFFICE_MESSAGES = "officeMessages";
const PRIVATE_CHATS = "privateChats";
const MESSAGE_READS = "messageReadState";
const accountByEmail = email => ACCOUNTS[String(email || "").toLowerCase()];
const messageAccounts = () => Object.entries(ACCOUNTS)
  .filter(([, account]) => account.role !== "tv");

export function messageContacts(user) {
  const email = String(user.email || "").toLowerCase();
  return messageAccounts()
    .filter(([other]) => other !== email)
    .map(([other, account]) => ({ email: other, name: account.name, role: account.label }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function messageText(value) {
  const text = String(value || "").trim();
  if (!text) throw new Error("Write a message first.");
  if (text.length > MAX_MESSAGE_LENGTH) throw new Error("Messages can be up to 2,000 characters.");
  return text;
}

function requireMessageAccount(user) {
  if (!accountByEmail(user.email) || accountByEmail(user.email).role === "tv") {
    throw Object.assign(new Error("Your account cannot use messaging."), { code: "permission-denied" });
  }
}

const messageList = snapshot => snapshot.docs
  .map(item => ({ ...item.data({ serverTimestamps: "estimate" }), id: item.id }))
  .reverse();

export function watchOfficeMessages(ok, fail) {
  const latest = query(collection(db, OFFICE_MESSAGES), orderBy("sentAt", "desc"), limit(100));
  return onSnapshot(latest, snapshot => ok(messageList(snapshot)), fail || console.error);
}

export function watchPrivateChats(user, ok, fail) {
  requireMessageAccount(user);
  const email = String(user.email).toLowerCase();
  const chats = query(collection(db, PRIVATE_CHATS), where("participants", "array-contains", email));
  return onSnapshot(chats, snapshot => ok(snapshot.docs.map(item => ({ ...item.data(), id: item.id }))), fail || console.error);
}

export function watchMessageReadStates(user, ok, fail) {
  requireMessageAccount(user);
  const email = String(user.email).toLowerCase();
  const states = query(collection(db, MESSAGE_READS), where("email", "==", email));
  return onSnapshot(states, snapshot => ok(snapshot.docs.map(item => item.data({ serverTimestamps: "estimate" }))), fail || console.error);
}

export async function markMessageRead(roomId, user) {
  requireMessageAccount(user);
  const email = String(user.email).toLowerCase();
  await setDoc(doc(db, MESSAGE_READS, `${roomId}__${email}`), {
    email, roomId, lastReadAt: serverTimestamp()
  }, { merge: true });
}

export function watchUnreadMessages(user, ok, fail) {
  requireMessageAccount(user);
  const email = String(user.email).toLowerCase();
  let office = [], chats = [], reads = [], readsReady = false;
  const privateMessages = new Map(), privateStops = new Map(), initialized = new Set();
  const stops = [];
  const failed = fail || (error => console.error("Could not track unread messages:", error));

  const initRoom = roomId => {
    if (!readsReady || initialized.has(roomId) || reads.some(read => read.roomId === roomId)) return;
    initialized.add(roomId);
    markMessageRead(roomId, user).catch(failed);
  };
  const publish = () => {
    const readAt = new Map(reads.map(read => {
      const value = read.lastReadAt && typeof read.lastReadAt.toDate === "function"
        ? read.lastReadAt.toDate().getTime()
        : new Date(read.lastReadAt || 0).getTime();
      return [read.roomId, Number.isNaN(value) ? 0 : value];
    }));
    const unread = [];
    const addUnread = (roomId, messages) => {
      const cursor = readAt.get(roomId);
      if (cursor === undefined) return;
      messages.forEach(message => {
        const sentAt = message.sentAt && typeof message.sentAt.toDate === "function"
          ? message.sentAt.toDate().getTime()
          : new Date(message.sentAt || 0).getTime();
        if (message.senderEmail !== email && sentAt > cursor) unread.push({ ...message, roomId });
      });
    };
    addUnread("office", office);
    privateMessages.forEach((messages, roomId) => addUnread(roomId, messages));
    ok(unread);
  };

  stops.push(watchOfficeMessages(messages => {
    office = messages;
    initRoom("office");
    publish();
  }, failed));
  stops.push(watchPrivateChats(user, nextChats => {
    chats = nextChats;
    const currentIds = new Set(chats.map(chat => chat.id));
    privateStops.forEach((stop, id) => {
      if (!currentIds.has(id)) {
        stop();
        privateStops.delete(id);
        privateMessages.delete(id);
      }
    });
    chats.forEach(chat => {
      initRoom(chat.id);
      if (privateStops.has(chat.id)) return;
      privateStops.set(chat.id, watchPrivateMessages(chat.id, messages => {
        privateMessages.set(chat.id, messages);
        publish();
      }, failed));
    });
    publish();
  }, failed));
  stops.push(watchMessageReadStates(user, nextReads => {
    reads = nextReads;
    readsReady = true;
    initRoom("office");
    chats.forEach(chat => initRoom(chat.id));
    publish();
  }, failed));

  return () => {
    stops.forEach(stop => stop());
    privateStops.forEach(stop => stop());
  };
}

export async function sendOfficeMessage(value, user) {
  requireMessageAccount(user);
  await addDoc(collection(db, OFFICE_MESSAGES), {
    text: messageText(value),
    senderEmail: String(user.email).toLowerCase(),
    senderName: user.name,
    sentAt: serverTimestamp()
  });
}

function privateChatId(first, second) {
  return [String(first).toLowerCase(), String(second).toLowerCase()].sort().join("__");
}

export async function ensurePrivateChat(otherEmail, user) {
  requireMessageAccount(user);
  const currentEmail = String(user.email).toLowerCase();
  const contactEmail = String(otherEmail || "").toLowerCase();
  if (!accountByEmail(contactEmail) || accountByEmail(contactEmail).role === "tv" || contactEmail === currentEmail) {
    throw new Error("Choose another office account.");
  }
  const participants = [currentEmail, contactEmail].sort();
  const id = privateChatId(currentEmail, contactEmail);
  const ref = doc(db, PRIVATE_CHATS, id);
  await runTransaction(db, async transaction => {
    const snapshot = await transaction.get(ref);
    if (snapshot.exists()) {
      const saved = snapshot.data().participants;
      if (!Array.isArray(saved) || saved.length !== 2 || participants.some(email => !saved.includes(email))) {
        throw new Error("This private chat has invalid participants.");
      }
      return;
    }
    transaction.set(ref, {
      participants,
      createdBy: currentEmail,
      createdAt: serverTimestamp()
    });
  });
  return id;
}

export function watchPrivateMessages(chatId, ok, fail) {
  const latest = query(
    collection(db, PRIVATE_CHATS, chatId, "messages"),
    orderBy("sentAt", "desc"),
    limit(100)
  );
  return onSnapshot(latest, snapshot => ok(messageList(snapshot)), fail || console.error);
}

export async function sendPrivateMessage(chatId, value, user) {
  requireMessageAccount(user);
  if (!chatId) throw new Error("Choose a private chat first.");
  await addDoc(collection(db, PRIVATE_CHATS, chatId, "messages"), {
    text: messageText(value),
    senderEmail: String(user.email).toLowerCase(),
    senderName: user.name,
    sentAt: serverTimestamp()
  });
}
