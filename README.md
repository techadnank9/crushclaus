# Crush Claus

**3 minutes with your celebrity crush.** Tell Santa who you wish to meet. He counts every fan who wants the same person, his AI elves find that person's official channel and draft the invite, and when they say yes each fan picks a 3-minute call slot.

Built at Merry Shipmas (NERDCONF), San Francisco, December 2026.

- Live app: https://crushclaus--kpl7ag.us.sb.luxor.sh
- How it's built: https://crushclaus--kpl7ag.us.sb.luxor.sh/sponsors
- Demo video: [demo/crush-claus-demo-voiced.mp4](demo/crush-claus-demo-voiced.mp4)

## Three ways in, one wish list

| Way in | What the fan does |
|---|---|
| Web app | Taps only, never types: categories, faces, reason, time |
| iMessage / SMS | Texts Santa and replies with numbers (Linq) |
| ASI:One | Hires the Crush Claus agent: "I want to meet Marques Brownlee" |

## How the sponsors are used

| Sponsor | Job | Code |
|---|---|---|
| **Fetch.ai / ASI:One** | Santa is an ASI:One model using tool calling. He directs the Scout elf (web search) and Invite elf. A uAgents chat agent makes Crush Claus hireable in ASI:One. | `src/workshop.js`, `src/asi.js`, `fetch-agent/` |
| **Linq** | Santa's phone number: inbound webhook and outbound texts | `src/linq.js`, `src/flow.js` |
| **Nebius** | Open model (Qwen3 30B) curates scouted accounts down to real individuals, and reads chatty replies | `src/curator.js`, `src/llm.js` |
| **Luxor** | The whole product runs in a Luxor sandbox with a public address | `deploy-luxor.sh` |

Also: Oriane for real creator data (`src/oriane.js`), Meshy for the 3D Santa.

## What is and is not built

Built: the wish list, tap flow, text flow, agent workshop (scout, invite draft, proof code), ASI:One agent, slot booking once someone is marked as joined.

Not built yet: the video call itself, and sending invites. Invites are drafts that a human approves. People on the list have not agreed to anything until they are marked as joined.

## Run it

```bash
cp .env.example .env   # add the keys you have; everything is optional
npm start              # http://localhost:3001
npm test
```

No dependencies: plain Node 20+. The ASI:One agent lives in `fetch-agent/` (Python, see its `.env.example`).

`fetch-agent/` is based on the official [nerdconf/shipmas-starter](https://github.com/nerdconf/shipmas-starter).
