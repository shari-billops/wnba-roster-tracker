/**
 * WNBA Roster Watch — tracks training camp cuts, waivers, and signings
 * using Anthropic SDK tool use (manual agentic loop).
 *
 * Run:  npm install && npm start
 *
 * Requires two env vars:
 *   ANTHROPIC_API_KEY  — from console.anthropic.com
 *   BDL_API_KEY        — from balldontlie.io
 *
 * How API calls work:
 *   Every HTTP request to Ball Don't Lie looks like this:
 *
 *     GET https://api.balldontlie.io/wnba/v1/teams
 *     Authorization: Bearer <your-key>
 *
 *   The server checks your key, finds your plan, and returns JSON.
 *   fetch() sends the request; response.json() parses the body.
 *   That's it — same pattern for every endpoint.
 *
 * What Ball Don't Lie covers:
 *   ✅  Teams, players, game scores, season stats
 *   ❌  Transactions (cuts/waivers/signings) — those stay as mock data
 *       until you add a second source (e.g. RotoWire, Sportradar)
 */

import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic();

const BDL_KEY = process.env.BDL_API_KEY;
const BDL_BASE = "https://api.balldontlie.io/wnba/v1";

// One reusable helper — this is the entire "how API calls work":
//   1. Build the URL with query params
//   2. Send GET with Authorization header
//   3. Parse JSON and return the data array
async function bdlGet(path: string, params: Record<string, string | number> = {}) {
  const url = new URL(`${BDL_BASE}${path}`);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, String(v));
  }

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${BDL_KEY}` },
  });

  if (!res.ok) {
    throw new Error(`Ball Don't Lie API error: ${res.status} ${res.statusText}`);
  }

  const json = await res.json() as { data: unknown[] };
  return json.data;
}

// ---------------------------------------------------------------------------
// Mock data — replace with real API calls in production
// ---------------------------------------------------------------------------

type TransactionType = "signing" | "waiver" | "cut" | "trade";

interface Transaction {
  date: string;
  type: TransactionType;
  player: string;
  team: string;
  details: string;
}

const TRANSACTIONS: Transaction[] = [
  { date: "2026-04-22", type: "signing", player: "Arike Ogunbowale",  team: "Dallas Wings",     details: "3-year extension signed" },
  { date: "2026-04-21", type: "trade",   player: "Sabrina Ionescu",   team: "Seattle Storm",    details: "Traded from New York Liberty for draft picks" },
  { date: "2026-04-20", type: "signing", player: "Breanna Stewart",   team: "New York Liberty", details: "Re-signed to 2-year deal" },
  { date: "2026-04-18", type: "waiver",  player: "Lexie Hull",        team: "Indiana Fever",    details: "Released during training camp" },
  { date: "2026-04-17", type: "cut",     player: "Jordin Canada",     team: "Las Vegas Aces",   details: "Waived, failed physical" },
  { date: "2026-04-15", type: "cut",     player: "Natisha Hiedeman",  team: "Connecticut Sun",  details: "Cut to reach roster limit" },
  { date: "2026-04-14", type: "signing", player: "Kelsey Mitchell",   team: "Indiana Fever",    details: "Re-signed on 1-year deal" },
  { date: "2026-04-10", type: "waiver",  player: "Stephanie Watts",   team: "Chicago Sky",      details: "Waived after rookie camp" },
];

// Team name → Ball Don't Lie team ID (from GET /wnba/v1/teams)
// These IDs are stable — fetch once and cache them like this.
const TEAM_IDS: Record<string, number> = {
  "Atlanta Dream":       1,
  "Chicago Sky":         2,
  "Connecticut Sun":     3,
  "Dallas Wings":        4,
  "Indiana Fever":       5,
  "Las Vegas Aces":      6,
  "Los Angeles Sparks":  7,
  "Minnesota Lynx":      8,
  "New York Liberty":    9,
  "Phoenix Mercury":     10,
  "Seattle Storm":       11,
  "Washington Mystics":  12,
};

// ---------------------------------------------------------------------------
// Tool definitions (JSON Schema — no library needed)
// ---------------------------------------------------------------------------

const TOOLS: Anthropic.Tool[] = [
  {
    name: "check_recent_transactions",
    description:
      "Check recent WNBA roster transactions (cuts, waivers, signings, trades) " +
      "within a given time window. Optionally filter by transaction type.",
    input_schema: {
      type: "object",
      properties: {
        days_back: {
          type: "number",
          description: "How many calendar days back to search (1–90)",
        },
        type_filter: {
          type: "string",
          enum: ["all", "signing", "waiver", "cut", "trade"],
          description: "Narrow results to a specific transaction type",
        },
      },
      required: ["days_back"],
    },
  },
  {
    name: "get_team_roster",
    description: "Get the current training camp roster for a WNBA team.",
    input_schema: {
      type: "object",
      properties: {
        team_name: {
          type: "string",
          description: "Full team name, e.g. 'Las Vegas Aces' or 'Indiana Fever'",
        },
      },
      required: ["team_name"],
    },
  },
  {
    name: "get_player_status",
    description:
      "Look up the most recent transaction for a specific WNBA player. " +
      "Returns their latest cut, waiver, signing, or trade if one exists.",
    input_schema: {
      type: "object",
      properties: {
        player_name: {
          type: "string",
          description: "Player's full name or partial name to search",
        },
      },
      required: ["player_name"],
    },
  },
];

// ---------------------------------------------------------------------------
// Tool implementations — this is where you'd call a real API
// ---------------------------------------------------------------------------

async function executeToolCall(name: string, input: Record<string, unknown>): Promise<string> {
  switch (name) {
    case "check_recent_transactions": {
      const daysBack = input.days_back as number;
      const typeFilter = (input.type_filter as TransactionType | "all") ?? "all";

      const cutoff = new Date();
      cutoff.setDate(cutoff.getDate() - daysBack);

      let results = TRANSACTIONS.filter((t) => new Date(t.date) >= cutoff);
      if (typeFilter !== "all") {
        results = results.filter((t) => t.type === typeFilter);
      }

      if (results.length === 0) {
        return `No ${typeFilter === "all" ? "" : typeFilter + " "}transactions in the last ${daysBack} days.`;
      }

      return results
        .sort((a, b) => b.date.localeCompare(a.date))
        .map((t) => `[${t.date}] ${t.type.toUpperCase()}: ${t.player} (${t.team}) — ${t.details}`)
        .join("\n");
    }

    case "get_team_roster": {
      const teamName = input.team_name as string;
      const teamKey = Object.keys(TEAM_IDS).find(
        (k) => k.toLowerCase() === teamName.toLowerCase()
      );
      if (!teamKey) {
        return `Team "${teamName}" not found. Available teams:\n${Object.keys(TEAM_IDS).join("\n")}`;
      }

      // Real API call: GET /wnba/v1/players?team_ids[]=<id>&per_page=50
      // Ball Don't Lie returns a data array of player objects.
      const players = await bdlGet("/players", {
        "team_ids[]": TEAM_IDS[teamKey],
        per_page: 50,
      }) as Array<{ first_name: string; last_name: string; position: string }>;

      if (players.length === 0) {
        return `No players found for ${teamKey}. Roster data may not be loaded yet for this season.`;
      }

      return (
        `${teamKey} — ${players.length} players:\n` +
        players
          .map((p, i) => `  ${i + 1}. ${p.first_name} ${p.last_name}${p.position ? ` (${p.position})` : ""}`)
          .join("\n")
      );
    }

    case "get_player_status": {
      const playerName = input.player_name as string;

      // Real API call: GET /wnba/v1/players?search=<name>
      // Returns players whose name matches the search string.
      const players = await bdlGet("/players", { search: playerName }) as Array<{
        first_name: string;
        last_name: string;
        position: string;
        team?: { full_name: string };
      }>;

      // Also check mock transactions for any recent moves
      const transactions = TRANSACTIONS.filter((t) =>
        t.player.toLowerCase().includes(playerName.toLowerCase())
      ).sort((a, b) => b.date.localeCompare(a.date));

      const parts: string[] = [];

      if (players.length > 0) {
        const p = players[0];
        const team = p.team?.full_name ?? "no team listed";
        parts.push(`${p.first_name} ${p.last_name} — currently on: ${team} (${p.position || "position N/A"})`);
      }

      if (transactions.length > 0) {
        const [latest, ...prior] = transactions;
        parts.push(`Latest move: ${latest.type.toUpperCase()} (${latest.team}, ${latest.date}) — ${latest.details}`);
        if (prior.length > 0) {
          parts.push("Prior: " + prior.map((t) => `[${t.date}] ${t.type}`).join(", "));
        }
      }

      if (parts.length === 0) {
        return `No data found for "${playerName}".`;
      }

      return parts.join("\n");
    }

    default:
      return `Unknown tool: ${name}`;
  }
}

// ---------------------------------------------------------------------------
// Agentic loop — keeps calling tools until Claude returns end_turn
// ---------------------------------------------------------------------------

const SYSTEM_PROMPT = `You are a WNBA roster analyst specializing in training camp transactions.
Use the available tools to answer questions about cuts, waivers, signings, and trades.
Be factual and concise. Include dates when listing transactions.
Today's date is ${new Date().toISOString().split("T")[0]}.`;

async function watchRoster(query: string): Promise<void> {
  console.log(`\n🏀  ${query}`);
  console.log("─".repeat(60));

  const messages: Anthropic.MessageParam[] = [
    { role: "user", content: query },
  ];

  let totalInputTokens = 0;
  let totalCachedTokens = 0;
  let totalOutputTokens = 0;

  // Agentic loop: keep going until Claude stops requesting tools
  while (true) {
    const response = await client.messages.create({
      model: "claude-opus-4-7",
      max_tokens: 1024,
      // Prompt caching: stable system prompt is cached across all queries
      system: [
        {
          type: "text",
          text: SYSTEM_PROMPT,
          cache_control: { type: "ephemeral" },
        },
      ],
      tools: TOOLS,
      messages,
    });

    totalInputTokens  += response.usage.input_tokens;
    totalCachedTokens += (response.usage as { cache_read_input_tokens?: number }).cache_read_input_tokens ?? 0;
    totalOutputTokens += response.usage.output_tokens;

    // Append assistant's full response (including any tool_use blocks) to history
    messages.push({ role: "assistant", content: response.content });

    // Print any text Claude produced this turn
    for (const block of response.content) {
      if (block.type === "text") {
        console.log(block.text);
      }
    }

    // If no more tool calls, we're done
    if (response.stop_reason !== "tool_use") break;

    // Execute every tool Claude requested and collect results
    const toolResults: Anthropic.ToolResultBlockParam[] = [];

    for (const block of response.content) {
      if (block.type !== "tool_use") continue;

      console.log(`  [tool] ${block.name}(${JSON.stringify(block.input)})`);
      const result = await executeToolCall(block.name, block.input as Record<string, unknown>);

      toolResults.push({
        type: "tool_result",
        tool_use_id: block.id,
        content: result,
      });
    }

    // Feed all results back as a single user message and loop
    messages.push({ role: "user", content: toolResults });
  }

  console.log(
    `\n  tokens — input: ${totalInputTokens}` +
    `  cached: ${totalCachedTokens}` +
    `  output: ${totalOutputTokens}`
  );
}

// ---------------------------------------------------------------------------
// Demo
// ---------------------------------------------------------------------------

async function main() {
  console.log("WNBA Roster Watch\n" + "=".repeat(60));
  await watchRoster("What roster moves have happened in the last 7 days?");
  await watchRoster("Show me the Indiana Fever training camp roster.");
  await watchRoster("What's the latest on Sabrina Ionescu?");
  await watchRoster("Any training camp cuts in the last 10 days?");
}

main().catch(console.error);
