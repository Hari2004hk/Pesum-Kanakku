# பேசும் கணக்கு – Pesum Kanakku

A voice-first credit book and expiry tracker for small grocery shops (maligai kadai).
Speak in Tamil, Tanglish or English. The app saves the entry and replies in Tamil voice.

## Run with Docker (one command)

```
docker compose up --build
```
Open http://localhost:3000 in Google Chrome and allow the microphone.

No secret key is needed. Without `ANTHROPIC_API_KEY`, the app shows "AI key not set" and uses its built-in offline understanding, and every feature still works. To turn on AI understanding:
```
ANTHROPIC_API_KEY=your_key docker compose up --build
```

## Run it on your laptop (Windows)

1. Install **Node.js LTS** from https://nodejs.org (click Next until it finishes).
2. Open this folder in **VS Code** (File → Open Folder).
3. Open the terminal in VS Code (Terminal → New Terminal) and type:
   ```
   npm install
   npm run dev
   ```
4. Open the link it shows (http://localhost:5173) in **Google Chrome**.
5. Allow the microphone when Chrome asks. Tap the green mic and speak.

Run the tests: `npm test`

## What you can say

| Say this | What happens |
|---|---|
| Murugan, 2 kilo sugar, 100 ரூபாய் கடன் | Adds credit |
| Murugan 200 கொடுத்தாரு | Records a payment |
| Aavin curd 20 packet expiry 25 | Adds stock with expiry date |
| Bread தீர்ந்துடுச்சு | Marks stock finished |
| யார் யார் காசு தரல? | Who hasn't paid |
| மொத்தம் கடன் எவ்வளவு? | Total credit pending |
| Selvi எவ்வளவு தரணும்? | One customer's balance |
| என்ன expire ஆக போகுது? | What is expiring soon |

If the app isn't sure, it asks again. It never saves a guess.
- Amounts above ₹1,000 are read back for a "yes" first.
- New customers are confirmed before they're created.
- Two people with the same name are told apart by nickname (tap a customer to add a nickname or WhatsApp number).
- Every entry has a 10-second **Undo** button.

## AI assistant (ChatGPT-style, in Tamil)

With a key, Pesum Kanakku becomes a full voice assistant: ask anything in Tamil or English and it answers aloud. It also records credit, payments and stock when you ask it to.

1. Get a **free** Gemini key at https://aistudio.google.com/apikey (or use a Claude key).
2. Copy `.env.example` to `.env` and paste the key: `GEMINI_API_KEY=...`
3. Restart (`npm run dev`, or `docker compose up --build`).
4. On Vercel: Project → Settings → Environment Variables → add `GEMINI_API_KEY`, then Redeploy.

Without a key the app still starts. It shows "AI key not set" and uses its built-in offline understanding for credit, payments, expiry and questions.

**🔁 உரையாடல் mode (hands-free):** after each reply the app listens again by itself, so the shopkeeper never has to touch the phone. Silence ends the mode.

**Tamil voice everywhere:** if the device has no Tamil voice (most Windows laptops), replies are spoken through `/api/tts`.

## How it works

```
🎤 Chrome Web Speech (ta-IN / en-IN) → text
  → /api/chat: AI brain (Gemini or Claude) gets the conversation + live shop data
      → returns {reply, actions[]}: credit, payment, add_customer, add_stock, stock_out, remind, show
  → app applies the actions, saves on the device, and speaks the exact new balance
  → 🔊 Tamil voice reply (device voice, or /api/tts)
No key / no internet → built-in rule parser (src/parser.js) keeps the shop working.
```

- `api/_brain.js`: the AI brain (system prompt, Gemini/Claude, model fallback, Tamil TTS proxy)
- `api/_node.js`: runs the same API in Vite dev, `server.js` (Docker) and Vercel
- `src/App.jsx`: screens, conversation, actions, undo, WhatsApp reminders and offers
- `src/speech.js`: voice in/out, hands-free listening
- `src/parser.js`: offline Tamil/Tanglish understanding (26 tests: `npm test`)
- `src/store.js`: data and sample customers/stock
