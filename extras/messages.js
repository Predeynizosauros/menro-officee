// extras/messages.js - shared office chat and private staff-to-staff conversations.
import { page, esc } from "../core/ui.js";
import {
  ensurePrivateChat, messageContacts, sendOfficeMessage, sendPrivateMessage,
  watchOfficeMessages, watchPrivateMessages, markMessageRead
} from "../core/messages.js";

const state = {
  email: "", tab: "office", contactEmail: "", chatId: "", office: [], direct: [],
  officeLoaded: false, directLoaded: false, officeError: "", directError: "",
  status: "", sending: false, privateToken: 0, stopOffice: null, stopPrivate: null, redraw: null
};

function stopPrivate() {
  if (state.stopPrivate) state.stopPrivate();
  state.stopPrivate = null;
}

export function resetMessaging() {
  if (state.stopOffice) state.stopOffice();
  stopPrivate();
  state.privateToken += 1;
  Object.assign(state, {
    email: "", tab: "office", contactEmail: "", chatId: "", office: [], direct: [],
    officeLoaded: false, directLoaded: false, officeError: "", directError: "",
    status: "", sending: false, stopOffice: null, redraw: null
  });
}

function timestamp(value) {
  const date = value && typeof value.toDate === "function" ? value.toDate() : null;
  return date
    ? date.toLocaleString("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
    : "Sending…";
}

function messagesHtml(messages, email) {
  if (!messages.length) return '<p class="empty">No messages yet. Start the conversation.</p>';
  return `<div class="msg-stream" id="msgStream" aria-live="polite">${messages.map(message => {
    const mine = message.senderEmail === email;
    return `<article class="msg-row${mine ? " mine" : ""}"><div class="msg-bubble"><p>${esc(message.text)}</p><small>${esc(mine ? "You" : message.senderName || "Office staff")} · ${esc(timestamp(message.sentAt))}</small></div></article>`;
  }).join("")}</div>`;
}

function render(sec, { user }) {
  const email = String(user.email || "").toLowerCase();
  if (state.email !== email) {
    resetMessaging();
    state.email = email;
  }
  const contacts = messageContacts(user);
  const markRead = roomId => markMessageRead(roomId, user).catch(error => {
    console.error("Could not mark messages as read:", error);
    const status = sec.querySelector(".msg-status");
    if (status) status.textContent = "Could not update the read status.";
  });
  const draw = force => {
    if (!sec.isConnected) return;
    const draft = sec.querySelector("[data-message-draft]");
    if (!force && draft && draft.value.trim()) return;
    render(sec, { user });
  };
  state.redraw = draw;

  if (!state.stopOffice) {
    state.stopOffice = watchOfficeMessages(messages => {
      state.office = messages;
      state.officeLoaded = true;
      state.officeError = "";
      state.redraw && state.redraw();
    }, error => {
      state.officeError = error.message || "Could not load office messages.";
      console.error("Could not load office messages:", error);
      state.redraw && state.redraw();
    });
  }

  const directContact = contacts.find(contact => contact.email === state.contactEmail);
  const activeMessages = state.tab === "office" ? state.office : state.direct;
  const error = state.tab === "office" ? state.officeError : state.directError;
  const privateReady = state.tab === "private" && !!directContact && !!state.chatId && state.directLoaded;
  const canCompose = state.tab === "office" || (state.tab === "private" && !!directContact && !!state.chatId);
  const conversation = state.tab === "office"
    ? (state.officeLoaded ? messagesHtml(activeMessages, email) : '<p class="empty">Loading office messages…</p>')
    : !directContact
      ? '<p class="empty">Choose an office account to start a private chat.</p>'
      : !state.chatId
        ? '<p class="empty">Opening private chat…</p>'
        : state.directLoaded
          ? messagesHtml(activeMessages, email)
          : '<p class="empty">Loading private messages…</p>';
  const contactSelect = state.tab === "private"
    ? `<label class="msg-contact">Private chat with
        <select id="msgContact">
          <option value="">Choose an account</option>
          ${contacts.map(contact => `<option value="${esc(contact.email)}"${contact.email === state.contactEmail ? " selected" : ""}>${esc(contact.name)} · ${esc(contact.role)}</option>`).join("")}
        </select>
      </label>`
    : "";
  const statusText = error || state.status;

  page(sec, "Messages", "Talk with staff in the shared office chat or start a private one-to-one conversation.",
    `<div class="msg-tabs">
       <button type="button" class="chip${state.tab === "office" ? " on" : ""}" data-msg-tab="office">Office chat</button>
       <button type="button" class="chip${state.tab === "private" ? " on" : ""}" data-msg-tab="private">Private chat</button>
     </div>
     ${contactSelect}
     <div class="card msg-card" aria-label="${state.tab === "office" ? "Office chat" : "Private chat"}">
       <div class="msg-history">${conversation}</div>
       ${canCompose ? `<form class="msg-compose" id="msgForm">
         <textarea data-message-draft maxlength="2000" rows="2" placeholder="Write a message…" aria-label="Message"></textarea>
         <button type="submit" class="btn"${state.sending ? " disabled" : ""}>Send</button>
       </form>` : ""}
       <p class="msg-status" role="status">${esc(statusText)}</p>
       <small class="note">Messages are visible to the selected chat participants. The TV display account cannot access chats.</small>
     </div>`);

  if (sec.isConnected && state.tab === "office" && state.officeLoaded) markRead("office");
  if (sec.isConnected && state.tab === "private" && state.chatId && state.directLoaded) markRead(state.chatId);

  sec.querySelectorAll("[data-msg-tab]").forEach(button => {
    button.onclick = () => {
      state.tab = button.dataset.msgTab;
      state.status = "";
      render(sec, { user });
    };
  });
  const selector = sec.querySelector("#msgContact");
  if (selector) selector.onchange = () => openPrivateChat(selector.value, user, sec);
  const form = sec.querySelector("#msgForm");
  if (form) form.onsubmit = async event => {
    event.preventDefault();
    const text = form.querySelector("[data-message-draft]").value;
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    state.sending = true;
    state.status = "";
    sec.querySelector(".msg-status").textContent = "";
    try {
      if (state.tab === "office") await sendOfficeMessage(text, user);
      else if (state.contactEmail) await sendPrivateMessage(state.chatId, text, user);
      form.reset();
      state.status = "";
      state.sending = false;
      state.redraw && state.redraw(true);
    } catch (sendError) {
      state.status = sendError.message || "Could not send this message.";
      console.error("Could not send message:", sendError);
      sec.querySelector(".msg-status").textContent = state.status;
      state.sending = false;
      button.disabled = false;
    }
  };
  if (privateReady) {
    const stream = sec.querySelector("#msgStream");
    if (stream) stream.scrollTop = stream.scrollHeight;
  } else if (state.tab === "office" && state.officeLoaded) {
    const stream = sec.querySelector("#msgStream");
    if (stream) stream.scrollTop = stream.scrollHeight;
  }
}

async function openPrivateChat(otherEmail, user, sec) {
  state.privateToken += 1;
  const token = state.privateToken;
  stopPrivate();
  state.contactEmail = otherEmail;
  state.chatId = "";
  state.direct = [];
  state.directLoaded = false;
  state.directError = "";
  state.status = "";
  if (!otherEmail) {
    render(sec, { user });
    return;
  }
  render(sec, { user });
  try {
    const chatId = await ensurePrivateChat(otherEmail, user);
    if (token !== state.privateToken || !sec.isConnected) return;
    state.chatId = chatId;
    state.stopPrivate = watchPrivateMessages(chatId, messages => {
      if (token !== state.privateToken) return;
      state.direct = messages;
      state.directLoaded = true;
      state.directError = "";
      state.redraw && state.redraw();
    }, error => {
      if (token !== state.privateToken) return;
      state.directError = error.message || "Could not load private messages.";
      console.error("Could not load private messages:", error);
      state.redraw && state.redraw();
    });
    render(sec, { user });
  } catch (error) {
    if (token !== state.privateToken) return;
    state.directError = error.message || "Could not open private chat.";
    console.error("Could not open private chat:", error);
    render(sec, { user });
  }
}

export const messagesPage = {
  id: "messages",
  label: "Messages",
  render,
  hold: () => {
    const draft = document.querySelector("#main [data-message-draft]");
    return !!draft && !!draft.value.trim();
  }
};
