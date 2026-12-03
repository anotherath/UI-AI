# UI-AI

Another Intelligence — landing + workspace UI.

## Getting Started

Copy `.env.example` to `.env` and add your OpenAI API key, then:

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Docker

Use the same `.env` file and set `OPENAI_API_KEY` if you use the `/api/chat` route.

```bash
docker compose up --build -d --wait
```

Open [http://localhost:3000](http://localhost:3000). Run the Agent AI backend
separately at `http://localhost:8000`. For a different backend, set
`NEXT_PUBLIC_API_BASE_URL` in `.env` to an address reachable from the browser.
Compose passes it to Next.js at build time.

Run the same command after changing source code or `.env`. To stop the UI, run
`docker compose down`. If your account needs elevated access to Docker, run
these commands with `sudo`.

## Chat location

The app requests browser location once on entry after sign-in when location is
enabled for the account and the browser has yet to record a decision. Use
**Chat location** in the account menu to turn the feature off. If browser
location is unavailable, Agent AI can estimate the area from a public request
IP using the local datasets described in the Agent-AI README. Browser timezone
is sent independently of the location setting.
