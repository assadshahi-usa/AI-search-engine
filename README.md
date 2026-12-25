# AI search engine

Ask how to build a website or app. It searches the web with Groq and answers with steps, code and links to the pages it used. You can ask follow-up questions.

## Set up (once)

You need [Node.js](https://nodejs.org) 22.9 or newer, and a [Groq](https://console.groq.com) account.

1. Install the parts the app uses: `npm install`
2. Create an API key at https://console.groq.com/keys
3. On Windows, double-click `Add Groq key.cmd` and paste the key. Or copy `.env.example` to `.env` and paste the key after `GROQ_API_KEY=`. Never share the `.env` file.

## Run

`npm start`, then open http://localhost:3000. Press Ctrl+C to stop. On Windows you can double-click `Start search engine.cmd` instead.

A new API key works as soon as you save `.env`. Other settings need a restart.

## Limits and cost

Groq limits how many requests and tokens you can use per minute and per day. See yours at https://console.groq.com/settings/limits and prices at https://groq.com/pricing.

If you hit limits often, set these in `.env`:

- `GROQ_MODEL=openai/gpt-oss-20b`: a smaller, cheaper model. Web search only works with Groq's `openai/gpt-oss` models.
- `MAX_ANSWER_TOKENS`: the longest answer allowed (default 5000). Lower uses less; higher suits long code.

## Files

| File | What it does |
| --- | --- |
| `server.js` | Talks to Groq. The instructions it follows are in `SYSTEM_PROMPT`. |
| `store.js` | Saves your searches in the `data` folder |
| `public/index.html` | The page |
| `public/style.css` | Colors and layout |
| `public/app.js` | Shows answers as they arrive |

Your questions are sent to Groq. Your searches are saved as files in the `data` folder on your computer until you delete them; follow-ups send Groq only the most recent part. The server only accepts connections from your own computer. Before putting it online, add user sign-in and spending limits, since every visitor would use your Groq account.
