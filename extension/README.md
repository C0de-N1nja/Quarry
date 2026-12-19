# Quarry Companion Extension

Lightweight Chrome/Brave extension (Manifest V3) that reuses your already-open **WhatsApp Web** (`web.whatsapp.com`) tab when clicking **Open WhatsApp** inside Quarry Outreach or Business Profile, so you never pile up duplicate WhatsApp tabs.

## One-Time Install (Brave / Chrome / Edge)

1. Open `brave://extensions` (or `chrome://extensions`).
2. Turn on **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this folder:
   `extension/` inside your Quarry project directory.
4. Refresh your open Quarry tab (`localhost:3000`).

## How It Works

- When you click **Open WhatsApp** in Quarry, Quarry sends the phone number and draft message to this extension.
- The extension looks for an existing `https://web.whatsapp.com/*` tab, focuses it, and opens that lead's chat with your pitch pre-filled.
- If no WhatsApp Web tab is open yet, it opens one and reuses that tab for every next lead.
- Only runs on local Quarry URLs (`localhost:3000`, `localhost:5000`) and only touches `web.whatsapp.com` tabs.
