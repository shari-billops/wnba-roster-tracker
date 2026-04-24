# WNBA Roster Watch

Here is a learning project, built and prompted with Claude Code.  It is a command-line tool that uses Claude as an AI analyst to answer natural-language questions about WNBA training camp roster moves — cuts, waivers, signings, and trades.

Very much WIP -- just getting it stood up in Typescript;  Will layer the React UI on top of it.
---

## How It Works
I wanted to understand how the Anthropic client answers questions.

### The Big Picture

You ask a plain English question. Claude figures out what data it needs, calls the right tools to fetch it, and gives you a clear answer. You never have to specify which API to hit or how to parse the response — that's Claude's job.

```
You: "What roster moves happened in the last 7 days?"
        ↓
  Claude decides: call check_recent_transactions(days_back=7)
        ↓
  Tool hits Ball Don't Lie API (or mock data)
        ↓
  Claude reads the results and writes a summary
        ↓
You get a human-readable answer
```

---

### The Three Layers

#### 1. Data Layer — Ball Don't Lie API + Mock Transactions

**Ball Don't Lie** (`balldontlie.io`) provides live WNBA data. Every request follows the same pattern:

```
GET https://api.balldontlie.io/wnba/v1/players?team_ids[]=5
Authorization: Bearer <BDL_API_KEY>
```

The `bdlGet()` helper handles this for every tool call — build the URL, add the auth header, parse the JSON response, return the `data` array.

**Mock transaction data** fills the gap for cuts/waivers/signings, which Ball Don't Lie doesn't cover. In production this would be replaced by a second data source (e.g. RotoWire or Sportradar).

#### 2. Tool Layer — Three Capabilities

Claude can call three tools, each defined with a JSON Schema so Claude knows exactly what inputs to provide:

| Tool | Data Source | What It Does |
|---|---|---|
| `check_recent_transactions` | Mock data | Returns cuts, waivers, signings, trades filtered by date and type |
| `get_team_roster` | Ball Don't Lie API | Fetches current players for a given team by team ID |
| `get_player_status` | BDL (search) + mock | Looks up a player's current team and most recent transaction |

#### 3. Agent Layer — Claude + Agentic Loop

This is the core of the app. The `watchRoster()` function runs a loop:

```
1. Send user query + conversation history → Claude
2. Claude responds with text and/or tool_use blocks
3. If stop_reason === "tool_use":
     - Execute each requested tool
     - Append results to message history
     - Loop back to step 1
4. If stop_reason === "end_turn":
     - Print Claude's final answer
     - Done
```

Claude drives the conversation. It decides which tools to call, in what order, and when it has enough information to answer. One query might trigger one tool call; a complex question might chain two or three.

**Prompt caching** is enabled on the system prompt — since it's identical across all queries, it gets cached after the first request and subsequent calls are significantly cheaper.

---

### Request/Response Flow (one query, two tool calls)

```
watchRoster("What's the latest on Caitlin Clark?")
│
├─→ Claude API call #1
│     messages: [{ role: "user", content: "What's the latest..." }]
│     ← response: tool_use → get_player_status("Caitlin Clark")
│
├─→ executeToolCall("get_player_status", { player_name: "Caitlin Clark" })
│     ← BDL API: GET /wnba/v1/players?search=Caitlin+Clark
│     ← result: "Caitlin Clark — Indiana Fever (G)"
│
├─→ Claude API call #2
│     messages: [..., assistant tool_use, user tool_result]
│     ← response: end_turn + text answer
│
└─→ Print answer to console
```

---

## Running the App

### Prerequisites

- Node.js 18+
- An Anthropic API key (`console.anthropic.com`)
- A Ball Don't Lie API key (`balldontlie.io`)

### Setup

```bash
cd wnba-roster-watch
npm install
```

### Run

```bash
ANTHROPIC_API_KEY=sk-ant-... BDL_API_KEY=your-bdl-key npm start
```

### Environment Variables

Store keys in your shell profile to avoid typing them every time:

```bash
# Add to ~/.zshrc
export ANTHROPIC_API_KEY=sk-ant-...
export BDL_API_KEY=your-bdl-key
```

Then just `npm start`.

---

## Project Structure

```
wnba-roster-watch/
├── wnba-roster-watch.ts   # All application code
├── package.json
└── README.md
```

The entire app lives in one file, organized in four sections:

1. **API helper** (`bdlGet`) — reusable fetch wrapper for Ball Don't Lie
2. **Mock data** — transactions that BDL doesn't provide
3. **Tool definitions** — JSON Schema specs Claude uses to call each tool
4. **Tool implementations** — the actual logic behind each tool
5. **Agentic loop** (`watchRoster`) — sends queries to Claude and handles tool calls

---

## Next Steps

### Short Term — Make It More Useful

- [ ] **Wire up real transaction data** — integrate RotoWire, Sportradar, or ESPN API to replace the mock `TRANSACTIONS` array with live cut/waiver/signing data
- [ ] **Add a `get_game_scores` tool** — BDL has a `/games` endpoint; adding it lets you ask "how did the Fever do last night?"
- [ ] **Add a `get_player_stats` tool** — BDL's `/season_averages` endpoint enables questions like "who is Indiana Fever's leading scorer?"
- [ ] **Verify team IDs** — the `TEAM_IDS` map was hand-coded; confirm them against `GET /wnba/v1/teams` to ensure accuracy

### Medium Term — Make It a Real App

- [ ] **Move to a web interface** — replace `console.log` output with a simple Express API so a frontend can query it
- [ ] **Add streaming** — use `client.messages.stream()` so responses appear word-by-word instead of all at once
- [ ] **Persist conversation history** — right now each `watchRoster()` call starts fresh; storing history would let you ask follow-up questions
- [ ] **Schedule daily digests** — run the transaction check on a cron job and push results to Slack or email

### Longer Term — What This Points Toward

This app is a working prototype of the exact pattern Quinn Engineering is building at scale:

- **MCP servers** — the three tools here (`check_recent_transactions`, `get_team_roster`, `get_player_status`) are equivalent to what an MCP server exposes. The next step is packaging them as a proper MCP server so any AI agent can discover and call them via the standard protocol.
- **Event-driven data ingestion** — instead of polling the BDL API on every query, a production system would use webhooks or a message queue (e.g. Google Pub/Sub) to push transaction events into a knowledge graph as they happen. The agent then queries the graph rather than hitting external APIs in real time.
- **Third-party integrations** — the `bdlGet()` helper is a minimal version of what Boomi and Azure Service Bus integrations do at scale: normalize data from an external source into a format your system understands.
