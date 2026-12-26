# Quarry Companion Extension (v2.0.0)

Lightweight Manifest V3 extension for Chrome, Brave, and Edge that turns **WhatsApp Web** (`web.whatsapp.com`) into a live, two-way Mini-CRM connected to your local Quarry server (`http://localhost:5000`).

## Features

- **Single-Tab WhatsApp Reuse**: Clicking **Open WhatsApp** in Quarry focuses your already-open `web.whatsapp.com` tab instead of spawning duplicate tabs.
- **Floating Mini-CRM Bar & Drawer**: View and update lead stage, copy or generate 1-click preview links, add notes, snooze follow-ups (`+1d`, `+3d`, `+7d`, `Clear`), and inspect recent activity directly inside any WhatsApp chat.
- **Smart Fill Reply & Template Picker**: Insert personalized follow-ups, preview link replies, or custom templates into the WhatsApp composer with zero double-pasting.
- **Permanent Chat Linking (`+ Link chat`)**: Link Arabic, Urdu, or renamed WhatsApp Business accounts to a Quarry lead once and have them matched automatically forever via SQLite `whatsapp_alias`.
- **Passive Auto-Sync**: Watches newly sent outgoing messages and incoming replies in the open chat, automatically logging `Msg 1` through `Msg 4` (with 2-minute deduplication) and promoting real human replies to `Replied` while leaving auto-greetings as `Contacted`.
- **3-Tab Focus Radar**: Bottom-right dock showing **Replies** (Human vs Auto-Greeting), **Due** (follow-ups due today), and **Hot** (leads that opened your preview link).
- **Offline Retry Queue**: Buffers sync events in `chrome.storage.local` if your local Quarry server is temporarily stopped and replays them automatically once back online.

## One-Time Install (Brave / Chrome / Edge)

1. Open `brave://extensions` (or `chrome://extensions`).
2. Turn on **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select the `extension/` folder inside your Quarry repository.
4. Refresh your Quarry tab (`http://localhost:3000`) and your WhatsApp Web tab (`https://web.whatsapp.com`).

When connected, the Quarry top bar displays **`Live`** and **`Ext v2.0.0`**.

## Privacy & Permissions

- Runs strictly on `localhost:3000`, `localhost:5000`, `127.0.0.1`, and `https://web.whatsapp.com/*`.
- Never sends your chats or lead data to any external server; all requests go directly to your local Quarry backend.
