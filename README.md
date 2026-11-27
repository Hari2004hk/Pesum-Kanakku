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

## How it works

```
Mic (Chrome Web Speech, ta-IN) → text
  → understand: /api/parse (Claude, optional) or built-in rules (src/parser.js, works offline)
  → save in the browser (localStorage)
  → reply on screen + Tamil voice (speechSynthesis)
```

- `src/parser.js`: understands Tamil script, Tanglish, English and Tamil number words; matches முருகன் = Murugan
- `src/App.jsx`: screens, follow-up questions, undo, WhatsApp reminders and offers
- `src/store.js`: data and sample customers/stock
- `api/parse.js`: optional AI understanding on Vercel. Add `ANTHROPIC_API_KEY` in Vercel → Settings → Environment Variables. **Never put the key in the code.**

## Put it online (live link)
1. Push this folder to a GitHub repository.
2. On vercel.com: Add New → Project → pick the repo → Deploy.
3. (Optional) Add `ANTHROPIC_API_KEY` in Vercel settings and redeploy to switch on AI understanding.
