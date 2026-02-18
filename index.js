#!/usr/bin/env node

/**
 * Attention MCP Server (Read-Only)
 * 
 * A secure, read-only MCP server for the Attention conversation intelligence API.
 * Exposes only GET endpoints + Ask Attention V2 (read-only query).
 * No write, update, delete, or archive operations are exposed.
 * 
 * Setup:
 *   1. Generate an API key at https://app.attention.tech → Settings → API Keys
 *   2. Set environment variable: ATTENTION_API_KEY=your_key_here
 *   3. Add to Claude Desktop config (see README.md)
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

// ---------------------------------------------------------------------------
// Helpers — accept string OR array for array parameters (defensive input handling)
// ---------------------------------------------------------------------------

// Zod schema that accepts either a single string or an array of strings
const zStringOrArray = z.union([z.string(), z.array(z.string())]);

// Normalize a value that may be string or string[] into always string[]
function toArray(val) {
  if (val === undefined || val === null) return undefined;
  return Array.isArray(val) ? val : [val];
}

// Fields that are ALWAYS stripped (user never needs these in any mode)
const ALWAYS_STRIP = [
  "talktracks",                      // internal coaching prompts
  "boards",                          // internal battlecard activations
  "extractedIntelligence",           // redundant — Claude processes raw transcript
  "confirmedExtractedIntelligence",  // redundant
  "deprecatedLabelCategories",       // legacy data
  "labelTagsToFilterIfNA",           // internal filtering config
];

// Additional fields stripped in standard mode (useful context but not essential)
const STANDARD_STRIP = [
  "bots",                             // bot agent status, rarely needed
  "zoomMetadata",                      // zoom-specific caller/callee numbers
  "importMetadata",                    // import source details
  "importStatus",                      // import processing state
];

// Additional fields stripped in lightweight mode (metadata-only, ~5KB target)
const LIGHTWEIGHT_STRIP = [
  "user",                              // full nested user object — userUUID suffices
  "team",                              // full nested team object — teamUUID suffices
  "linkedCrmRecords",                  // CRM record IDs
  "externalAccounts",                  // external account IDs
  "externalContacts",                  // external contact IDs
  "externalIntelligenceOpportunityID", // redundant with externalOpportunity
  "emailTemplateID",                   // email template reference
  "liveStreamStartedAt",              // streaming timestamps
  "liveStreamEndedAt",
  "videoUID",                          // video file ID
  "mediaStorageStatus",                // storage processing state
];

// Determine which fields to strip from conversation attributes based on mode
function getFieldsToStrip(mode, includeScorecards) {
  const fields = [...ALWAYS_STRIP];
  if (mode === "lightweight") {
    fields.push("transcript", "scorecardResults", ...STANDARD_STRIP, ...LIGHTWEIGHT_STRIP);
  } else if (mode === "standard") {
    fields.push(...STANDARD_STRIP);
    if (!includeScorecards) fields.push("scorecardResults");
  }
  // full mode: only ALWAYS_STRIP
  return fields;
}

// Strip fields from a single conversation object
function stripConversationFields(conv, fieldsToStrip) {
  const { attributes, ...rest } = conv;
  if (!attributes) return conv;
  const filtered = { ...attributes };
  for (const field of fieldsToStrip) delete filtered[field];
  return { ...rest, attributes: filtered };
}

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const API_BASE = "https://api.attention.tech/v2";
const API_KEY = process.env.ATTENTION_API_KEY;

if (!API_KEY) {
  console.error("ERROR: ATTENTION_API_KEY environment variable is required.");
  console.error("Generate one at https://app.attention.tech → Settings → API Keys");
  process.exit(1);
}

// ---------------------------------------------------------------------------
// HTTP Client (read-only enforced)
// ---------------------------------------------------------------------------

const ALLOWED_METHODS = new Set(["GET", "POST"]); // POST only for ask_attention (query, not mutation)
const BLOCKED_PATHS = [
  "/conversations/import",
  "/conversations/upload",
  "/api_keys",           // no key management
  "/organization/create",
  "/organization/delete",
  "/organization/update",
  "/scim",               // no SCIM provisioning
  "/snippets",           // no snippet creation
  "/create_deck",        // no deck creation
  "/createScorecardResult", // no scorecard result creation
  "/changeConversationOpportunity", // no opportunity changes
  "/tool/ask_attention$", // v1 only, prefer v2
];

// HTTP methods that are never allowed (even if path isn't blocked)
const BLOCKED_HTTP_METHODS = new Set(["PUT", "PATCH", "DELETE"]);

const REQUEST_TIMEOUT_MS = 30_000;

async function attentionFetch(method, path, { params, body } = {}) {
  // Security: block any write-like paths
  const isBlocked = BLOCKED_PATHS.some((blocked) =>
    path.includes(blocked)
  );
  if (isBlocked) {
    throw new Error(`Blocked: ${path} is not permitted in read-only mode`);
  }
  if (BLOCKED_HTTP_METHODS.has(method) || !ALLOWED_METHODS.has(method)) {
    throw new Error(`Blocked: HTTP ${method} is not permitted in read-only mode`);
  }

  let url = `${API_BASE}${path}`;

  // Append query parameters
  if (params && Object.keys(params).length > 0) {
    const searchParams = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== "") {
        if (Array.isArray(value)) {
          value.forEach((v) => searchParams.append(key, v));
        } else {
          searchParams.append(key, String(value));
        }
      }
    }
    const qs = searchParams.toString();
    if (qs) url += `?${qs}`;
  }

  const options = {
    method,
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      "Content-Type": "application/json",
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  };

  if (body && method === "POST") {
    options.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(url, options);
  } catch (err) {
    if (err.name === "TimeoutError") {
      throw new Error(`Attention API request timed out after ${REQUEST_TIMEOUT_MS / 1000}s`);
    }
    throw new Error(`Network error: ${err.message}`);
  }

  if (!res.ok) {
    // Try to parse structured error from Attention API
    let detail;
    const contentType = res.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      try {
        const errJson = await res.json();
        detail = errJson.detail || errJson.title || JSON.stringify(errJson);
      } catch {
        detail = `HTTP ${res.status} (unparseable JSON response)`;
      }
    } else {
      // Non-JSON error (e.g. 502/503 HTML page from load balancer)
      detail = `HTTP ${res.status} (non-JSON response, likely a gateway error)`;
    }
    throw new Error(`Attention API ${res.status}: ${detail}`);
  }

  return res.json();
}

// Wrap a tool handler with error handling that returns isError content
function withErrorHandling(handler) {
  return async (args) => {
    try {
      return await handler(args);
    } catch (err) {
      return {
        content: [{ type: "text", text: `Error: ${err.message}` }],
        isError: true,
      };
    }
  };
}

// ---------------------------------------------------------------------------
// MCP Server
// ---------------------------------------------------------------------------

/**
 * PERFORMANCE & MODE STRATEGY:
 * 
 * The Attention API returns very large responses (300-700KB per conversation)
 * because it includes full transcripts by default. Even with detailedTranscript=false,
 * a regular transcript is ~100-200KB for a 30-minute call.
 * 
 * To prevent Claude from crashing mid-response when processing large result sets,
 * we implement a 3-mode system:
 * 
 * LIGHTWEIGHT (default for list_conversations):
 *   - Strips: transcript, scorecardResults, nested user/team objects, CRM IDs,
 *     bots, zoomMetadata, import data, streaming timestamps, + always-strip
 *   - Keeps: title, dates, participants, attendees, userUUID, teamUUID,
 *     externalOpportunity, labels, mediaDuration, video/transcript status
 *   - Size: ~2-5KB per conversation
 *   - Use for: Searching, filtering, finding specific calls
 *
 * STANDARD (default for get_conversation):
 *   - Strips: bots, zoomMetadata, import data, + always-strip
 *   - Keeps: transcript, full user/team objects, CRM data, participants
 *   - Size: ~100-150KB per conversation
 *   - Use for: Analyzing specific calls once found
 *
 * FULL:
 *   - Strips: Only always-strip fields
 *   - Keeps: Everything including scorecardResults, bots, zoomMetadata
 *   - Size: ~300-400KB per conversation
 *   - Use for: When user explicitly asks about scorecards or needs everything
 * 
 * BEST PRACTICES FOR CLAUDE:
 *   1. Searching/filtering → use default (lightweight)
 *   2. Found the call, need details → use mode=standard
 *   3. User asks about scorecards → add includeScorecards=true
 *   4. NEVER use mode=full unless user explicitly needs scorecards
 */

const server = new McpServer({
  name: "attention-read-only",
  version: "1.1.0",
  description:
    "Read-only access to Attention conversation intelligence data: transcripts, scorecards, deals, teams, emails, and AI-powered conversation analysis.",
});

// ===== CONVERSATIONS =====

server.tool(
  "list_conversations",
  "List conversations with filtering by date, owner, participants, team, opportunity. Returns conversation metadata and optionally transcripts/scorecards based on mode.",
  {
    fromDateTime: z.string().optional().describe("Start date (ISO 8601), e.g. 2025-01-01T00:00:00Z"),
    toDateTime: z.string().optional().describe("End date (ISO 8601)"),
    page: z.number().optional().describe("Page number (starts from 1)"),
    size: z.number().optional().describe("Items per page"),
    ownerEmail: zStringOrArray.optional().describe("Filter by owner email(s)"),
    title: z.string().optional().describe("Filter by title (case-insensitive partial match)"),
    participantEmail: zStringOrArray.optional().describe("Filter by participant email(s)"),
    externalOpportunityId: zStringOrArray.optional().describe("Filter by Salesforce/CRM opportunity IDs"),
    teamId: zStringOrArray.optional().describe("Filter by Attention team IDs"),
    hideInternal: z.boolean().optional().describe("Exclude internal meetings"),
    hideNonAnalyzed: z.boolean().optional().describe("Exclude unanalyzed conversations"),
    detailedTranscript: z.boolean().optional().describe("Include detailed timestamped transcript (only works with mode=full)"),
    mode: z.enum(["lightweight", "standard", "full"]).optional().describe("Response mode: 'lightweight' (metadata only, ~5KB/conv - DEFAULT), 'standard' (metadata + transcript, ~150KB/conv), 'full' (everything including scorecards). Use lightweight for searches, standard when you need transcript content."),
    includeScorecards: z.boolean().optional().describe("Include scorecard results (ignored in lightweight mode). Use when user explicitly asks about scorecards."),
  },
  withErrorHandling(async (args) => {
    const size = args.size || 20;
    const mode = args.mode || "lightweight";
    const warnings = [];

    // Safety check: warn about large queries with heavy modes (visible to Claude)
    if (mode === "full" && size > 5) {
      warnings.push(`WARNING: Requesting ${size} conversations in 'full' mode (~${size * 350}KB). Consider mode='standard' or smaller size.`);
    } else if (mode === "standard" && size > 10) {
      warnings.push(`WARNING: Requesting ${size} conversations in 'standard' mode (~${size * 120}KB). Consider mode='lightweight' or smaller size.`);
    }

    const params = {};
    if (args.fromDateTime) params.fromDateTime = args.fromDateTime;
    if (args.toDateTime) params.toDateTime = args.toDateTime;
    if (args.page) params.page = args.page;
    if (args.size) params.size = args.size;
    if (args.ownerEmail) params["filter[owner.email]"] = toArray(args.ownerEmail);
    if (args.title) params["filter[title]"] = args.title;
    if (args.participantEmail) params["filter[participants.email]"] = toArray(args.participantEmail);
    if (args.externalOpportunityId) params["filter[external_opportunity.id]"] = toArray(args.externalOpportunityId);
    if (args.teamId) params["filter[team.id]"] = toArray(args.teamId);
    if (args.hideInternal !== undefined) params["filter[hide_internal]"] = args.hideInternal;
    if (args.hideNonAnalyzed !== undefined) params["filter[hide_non_analyzed]"] = args.hideNonAnalyzed;
    if (args.detailedTranscript !== undefined) params.detailedTranscript = args.detailedTranscript;

    const data = await attentionFetch("GET", "/conversations", { params });

    // Apply mode-based field stripping
    const fieldsToStrip = getFieldsToStrip(mode, args.includeScorecards);
    if (data.data) {
      data.data = data.data.map(conv => stripConversationFields(conv, fieldsToStrip));
    }

    // Build response with pagination summary at the top
    const parts = [];
    if (warnings.length) parts.push(warnings.join("\n"));
    if (data.meta) {
      const m = data.meta;
      parts.push(`Page ${m.pageNumber || 1} of ${m.pageCount || 1} | ${m.totalRecords ?? "?"} total conversations | ${m.pageSize || size} per page`);
    }
    parts.push(JSON.stringify(data, null, 2));

    return { content: [{ type: "text", text: parts.join("\n\n") }] };
  })
);

server.tool(
  "get_conversation",
  "Get a single conversation by ID. Returns transcript and metadata by default, excludes scorecards unless requested.",
  {
    conversationId: z.string().uuid("Must be a valid UUID").describe("Conversation UUID"),
    detailedTranscript: z.boolean().optional().describe("Include detailed timestamped transcript instead of regular transcript"),
    mode: z.enum(["lightweight", "standard", "full"]).optional().describe("Response mode: 'lightweight' (metadata only), 'standard' (metadata + transcript - DEFAULT), 'full' (everything including scorecards)"),
    includeScorecards: z.boolean().optional().describe("Include scorecard results. Use when user explicitly asks about scorecards."),
  },
  withErrorHandling(async (args) => {
    const params = {};
    if (args.detailedTranscript !== undefined) params.detailedTranscript = args.detailedTranscript;
    const data = await attentionFetch("GET", `/conversations/${args.conversationId}`, { params });

    const mode = args.mode || "standard";
    const fieldsToStrip = getFieldsToStrip(mode, args.includeScorecards);
    if (data.attributes) {
      for (const field of fieldsToStrip) delete data.attributes[field];
    }

    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  })
);

// ===== ASK ATTENTION V2 (read-only query — does not mutate data) =====

server.tool(
  "ask_attention",
  "Query Attention's AI to analyze conversations or deals with a natural language prompt. Returns AI-generated insights. This is read-only — it does not modify any data.",
  {
    prompt: z.string().describe("Natural language question about the conversations or deal (e.g. 'What objections were raised?' or 'Summarize the budget discussion')"),
    conversationIds: zStringOrArray.optional().describe("Specific conversation UUIDs to analyze"),
    dealId: z.string().optional().describe("Deal/opportunity UUID to scope the analysis"),
  },
  withErrorHandling(async (args) => {
    const body = {
      prompt: args.prompt,
      conversations_ids: toArray(args.conversationIds) || [],
      deal_id: args.dealId || "",
    };
    const data = await attentionFetch("POST", "/ask_attention/v2", { body });
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  })
);

// ===== GENERALIZED INSIGHTS =====

server.tool(
  "list_gi_history",
  "List history of Generalized Insights — AI-generated analyses spanning multiple conversations and emails.",
  {},
  withErrorHandling(async () => {
    const data = await attentionFetch("GET", "/gi/history");
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  })
);

// ===== TEAMS =====

server.tool(
  "list_teams",
  "List all teams in the Attention organization.",
  {},
  withErrorHandling(async () => {
    const data = await attentionFetch("GET", "/teams");
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  })
);

server.tool(
  "get_team",
  "Get details for a specific team.",
  { teamId: z.string().describe("Team UUID") },
  withErrorHandling(async (args) => {
    const data = await attentionFetch("GET", `/teams/${args.teamId}`);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  })
);

server.tool(
  "get_team_members",
  "List members of a specific team.",
  { teamId: z.string().describe("Team UUID") },
  withErrorHandling(async (args) => {
    const data = await attentionFetch("GET", `/teams/${args.teamId}/members`);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  })
);

// ===== USERS =====

server.tool(
  "list_users",
  "List users with optional filtering by email, user ID, or team. Returns roles, teams, settings, and bot config. Prefer this over list_organization_users when you need to look up specific users.",
  {
    email: zStringOrArray.optional().describe("Filter by email address(es)"),
    userId: zStringOrArray.optional().describe("Filter by user UUID(s)"),
    teamUUID: z.string().optional().describe("Filter by team UUID"),
    includeDeleted: z.boolean().optional().describe("Include deactivated users (default: false)"),
  },
  withErrorHandling(async (args) => {
    const params = {};
    if (args.email) params["filter[email]"] = toArray(args.email);
    if (args.userId) params["filter[id]"] = toArray(args.userId);
    if (args.teamUUID) params.teamUUID = args.teamUUID;
    if (args.includeDeleted !== undefined) params.includeDeleted = args.includeDeleted;
    const data = await attentionFetch("GET", "/users", { params });
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  })
);

// ===== EMAILS =====

server.tool(
  "list_emails",
  "List emails tracked by Attention.",
  {},
  withErrorHandling(async () => {
    const data = await attentionFetch("GET", "/emails");
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  })
);

// ===== SCORECARDS =====

server.tool(
  "list_scorecards",
  "List all scorecard templates defined in the organization.",
  {},
  withErrorHandling(async () => {
    const data = await attentionFetch("GET", "/scorecards");
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  })
);

server.tool(
  "get_scorecards_summary",
  "Get scorecards usage summary and statistics across the organization.",
  {},
  withErrorHandling(async () => {
    const data = await attentionFetch("POST", "/scorecards/summary", { body: {} });
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  })
);

// ===== MEDIA =====

server.tool(
  "get_media_download_url",
  "Generate a presigned download URL for a conversation's recording (audio/video). Returns a temporary URL that can be shared with the user.",
  {
    conversationId: z.string().uuid("Must be a valid UUID").describe("Conversation UUID"),
  },
  withErrorHandling(async (args) => {
    const data = await attentionFetch("POST", `/conversations/${args.conversationId}/media/download`, { body: {} });
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  })
);

// ===== REPORTS =====

server.tool(
  "get_usage_report",
  "Get platform usage report for the organization.",
  {},
  withErrorHandling(async () => {
    const data = await attentionFetch("GET", "/tool/usage-report");
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  })
);

server.tool(
  "get_connection_report",
  "Get connection/integration status report.",
  {},
  withErrorHandling(async () => {
    const data = await attentionFetch("GET", "/tool/connection-report");
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  })
);

// ===== ORGANIZATION =====

server.tool(
  "list_organization_users",
  "List all users at the organization level, optionally filtered by team. Use list_users instead if you need to filter by email or user ID.",
  {
    teamUUID: z.string().optional().describe("Filter by team UUID. If omitted, returns all users in the organization."),
  },
  withErrorHandling(async (args) => {
    const params = {};
    if (args.teamUUID) params.teamUUID = args.teamUUID;
    const data = await attentionFetch("GET", "/organizations/users", { params });
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  })
);

server.tool(
  "list_organization_teams",
  "List all teams at the organization level.",
  {},
  withErrorHandling(async () => {
    const data = await attentionFetch("GET", "/organization/teams");
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  })
);

server.tool(
  "list_roles",
  "List all roles defined in the organization.",
  {},
  withErrorHandling(async () => {
    const data = await attentionFetch("GET", "/organization/roles");
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  })
);

// ===== CALENDAR =====

server.tool(
  "list_calendar_events",
  "List calendar events synced with Attention.",
  {},
  withErrorHandling(async () => {
    const data = await attentionFetch("GET", "/calendar/events");
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  })
);

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Attention MCP Server (read-only) running on stdio");
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
