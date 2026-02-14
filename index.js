import axios from "axios";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

// --- .env Loader (no external dependencies) ---

function loadDotEnv() {
    const __filename = fileURLToPath(import.meta.url);
    const __dirname = path.dirname(__filename);

    const candidates = [
        path.resolve(__dirname, ".env"),
        path.resolve(process.cwd(), ".env"),
        path.resolve(__dirname, "../.env"),
        path.resolve(process.env.HOME || "~", ".trello.env"),
    ];

    const parseLine = (line) => {
        let inQuotes = false;
        let quoteChar = null;
        let result = "";
        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if ((ch === '"' || ch === "'")) {
                if (!inQuotes) {
                    inQuotes = true;
                    quoteChar = ch;
                } else if (quoteChar === ch) {
                    inQuotes = false;
                    quoteChar = null;
                }
            }
            if (ch === "#" && !inQuotes) break;
            result += ch;
        }
        let cleaned = result.trim();
        if (!cleaned) return null;

        if (cleaned.startsWith("export ")) {
            cleaned = cleaned.slice("export ".length);
        }

        const eq = cleaned.indexOf("=");
        if (eq === -1) return null;

        const rawKey = cleaned.slice(0, eq).trim();
        let rawVal = cleaned.slice(eq + 1).trim();

        if (
            (rawVal.startsWith('"') && rawVal.endsWith('"')) ||
            (rawVal.startsWith("'") && rawVal.endsWith("'"))
        ) {
            rawVal = rawVal.slice(1, -1);
        }

        return { key: rawKey, value: rawVal };
    };

    for (const envPath of candidates) {
        try {
            if (!fs.existsSync(envPath)) continue;
            const content = fs.readFileSync(envPath, "utf8").replace(/^\uFEFF/, "");
            for (const line of content.split(/\r?\n/)) {
                const parsed = parseLine(line);
                if (!parsed) continue;
                const { key, value } = parsed;
                if (!(key in process.env)) {
                    process.env[key] = value;
                }
            }
            if (process.env.TRELLO_KEY && process.env.TRELLO_TOKEN) break;
        } catch {
            // continue with next candidate
        }
    }

    // Map common alternative env var names
    if (!process.env.TRELLO_KEY && process.env.TRELLO_API_KEY) {
        process.env.TRELLO_KEY = process.env.TRELLO_API_KEY;
    }
    if (!process.env.TRELLO_TOKEN) {
        if (process.env.TRELLO_API_TOKEN) {
            process.env.TRELLO_TOKEN = process.env.TRELLO_API_TOKEN;
        } else if (process.env.TRELLO_ACCESS_TOKEN) {
            process.env.TRELLO_TOKEN = process.env.TRELLO_ACCESS_TOKEN;
        }
    }
}

loadDotEnv();

console.error("Trello MCP: env loaded", {
    TRELLO_KEY: !!process.env.TRELLO_KEY,
    TRELLO_TOKEN: !!process.env.TRELLO_TOKEN,
});

// --- Trello API helpers ---

const TRELLO_API_BASE = "https://api.trello.com/1";

async function trelloRequest(method, pathPart, params = {}, data = {}) {
    const key = process.env.TRELLO_KEY || process.env.TRELLO_API_KEY;
    const token = process.env.TRELLO_TOKEN || process.env.TRELLO_API_TOKEN || process.env.TRELLO_ACCESS_TOKEN;

    if (!key || !token) {
        throw new Error(
            "Trello credentials missing. Set TRELLO_KEY and TRELLO_TOKEN in .env or environment variables."
        );
    }

    const urlParams = new URLSearchParams({ key, token });
    for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== null) urlParams.append(k, v);
    }

    const finalUrl = `${TRELLO_API_BASE}${pathPart}?${urlParams.toString()}`;

    const config = {
        method,
        url: finalUrl,
        headers: { "User-Agent": "trello-mcp/2.0.0" },
    };

    if (method.toLowerCase() !== "get" && Object.keys(data).length > 0) {
        config.data = data;
    }

    const response = await axios(config);
    return response.data;
}

// --- Business logic functions ---

async function listBoards() {
    const boards = await trelloRequest("get", "/members/me/boards", {
        filter: "open",
        fields: "id,name,desc,url,closed",
    });
    return boards;
}

async function listLists({ boardId }) {
    if (!boardId) throw new Error("boardId is required");
    const lists = await trelloRequest("get", `/boards/${boardId}/lists`, {
        fields: "id,name,closed,pos",
    });
    return lists.filter((list) => !list.closed);
}

async function listCards({ boardId }) {
    if (!boardId) throw new Error("boardId is required");
    const cards = await trelloRequest("get", `/boards/${boardId}/cards`, {
        fields: "id,name,desc,idList,labels,pos,due,closed,url",
    });
    return cards;
}

async function getCard({ cardId }) {
    if (!cardId) throw new Error("cardId is required");
    const card = await trelloRequest("get", `/cards/${cardId}`, {
        fields: "id,name,desc,idList,labels,pos,due,closed,url",
    });
    return card;
}

async function createCard({ listId, name, desc }) {
    if (!listId) throw new Error("listId is required");
    if (!name) throw new Error("name is required");
    const card = await trelloRequest("post", "/cards", { idList: listId, name, desc });
    return card;
}

async function updateCard({ cardId, name, desc, idList, due, pos }) {
    if (!cardId) throw new Error("cardId is required");
    const updateParams = {};
    if (name !== undefined) updateParams.name = name;
    if (desc !== undefined) updateParams.desc = desc;
    if (idList !== undefined) updateParams.idList = idList;
    if (due !== undefined) updateParams.due = due;
    if (pos !== undefined) updateParams.pos = pos;
    if (Object.keys(updateParams).length === 0) {
        throw new Error("At least one field (name, desc, idList, due, pos) must be provided");
    }
    const card = await trelloRequest("put", `/cards/${cardId}`, updateParams);
    return card;
}

async function moveCard({ cardId, listId }) {
    if (!cardId) throw new Error("cardId is required");
    if (!listId) throw new Error("listId is required");
    const card = await trelloRequest("put", `/cards/${cardId}`, { idList: listId });
    return card;
}

async function archiveCard({ cardId }) {
    if (!cardId) throw new Error("cardId is required");
    const card = await trelloRequest("put", `/cards/${cardId}`, { closed: "true" });
    return card;
}

async function unarchiveCard({ cardId }) {
    if (!cardId) throw new Error("cardId is required");
    const card = await trelloRequest("put", `/cards/${cardId}`, { closed: "false" });
    return card;
}

async function deleteCard({ cardId }) {
    if (!cardId) throw new Error("cardId is required");
    const result = await trelloRequest("delete", `/cards/${cardId}`);
    return result;
}

async function addComment({ cardId, text }) {
    if (!cardId) throw new Error("cardId is required");
    if (!text) throw new Error("text is required");
    const comment = await trelloRequest("post", `/cards/${cardId}/actions/comments`, { text });
    return comment;
}

async function getComments({ cardId }) {
    if (!cardId) throw new Error("cardId is required");
    const actions = await trelloRequest("get", `/cards/${cardId}/actions`, {
        filter: "commentCard",
    });
    return actions;
}

async function createList({ boardId, name, pos }) {
    if (!boardId) throw new Error("boardId is required");
    if (!name) throw new Error("name is required");
    const params = { name, idBoard: boardId };
    if (pos !== undefined) params.pos = pos;
    const list = await trelloRequest("post", "/lists", params);
    return list;
}

async function archiveList({ listId }) {
    if (!listId) throw new Error("listId is required");
    const list = await trelloRequest("put", `/lists/${listId}`, { closed: "true" });
    return list;
}

async function addLabel({ cardId, color, name }) {
    if (!cardId) throw new Error("cardId is required");
    const params = {};
    if (color) params.color = color;
    if (name) params.name = name;
    if (!color && !name) throw new Error("At least color or name must be provided");
    const label = await trelloRequest("post", `/cards/${cardId}/labels`, params);
    return label;
}

async function removeLabel({ cardId, labelId }) {
    if (!cardId) throw new Error("cardId is required");
    if (!labelId) throw new Error("labelId is required");
    const result = await trelloRequest("delete", `/cards/${cardId}/idLabels/${labelId}`);
    return result;
}

async function getLabels({ boardId }) {
    if (!boardId) throw new Error("boardId is required");
    const labels = await trelloRequest("get", `/boards/${boardId}/labels`);
    return labels;
}

async function addChecklist({ cardId, name }) {
    if (!cardId) throw new Error("cardId is required");
    if (!name) throw new Error("name is required");
    const checklist = await trelloRequest("post", "/checklists", { idCard: cardId, name });
    return checklist;
}

async function addCheckItem({ checklistId, name, checked }) {
    if (!checklistId) throw new Error("checklistId is required");
    if (!name) throw new Error("name is required");
    const params = { name };
    if (checked !== undefined) params.checked = checked ? "true" : "false";
    const item = await trelloRequest("post", `/checklists/${checklistId}/checkItems`, params);
    return item;
}

async function getChecklists({ cardId }) {
    if (!cardId) throw new Error("cardId is required");
    const checklists = await trelloRequest("get", `/cards/${cardId}/checklists`);
    return checklists;
}

async function setDueDate({ cardId, due }) {
    if (!cardId) throw new Error("cardId is required");
    if (!due) throw new Error("due is required (ISO 8601 date string)");
    const card = await trelloRequest("put", `/cards/${cardId}`, { due });
    return card;
}

async function searchCards({ boardId, query }) {
    if (!query) throw new Error("query is required");
    const params = { query, modelTypes: "cards" };
    if (boardId) params.idBoards = boardId;
    const result = await trelloRequest("get", "/search", params);
    return result.cards || [];
}

// --- Error handlers ---

process.on("uncaughtException", (err) => {
    console.error("Uncaught Exception:", err);
});
process.on("unhandledRejection", (err) => {
    console.error("Unhandled Rejection:", err);
});

// --- MCP Server setup ---

const server = new McpServer({
    name: "trello-mcp",
    version: "2.0.0",
});

// Helper to wrap handler with error handling for MCP responses
function wrapHandler(fn) {
    return async (args) => {
        try {
            const result = await fn(args);
            return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
        } catch (error) {
            const msg = error.response?.data?.message || error.message;
            return { content: [{ type: "text", text: `Error: ${msg}` }], isError: true };
        }
    };
}

// --- Tool registrations ---

server.registerTool(
    "listBoards",
    {
        description: "List all accessible Trello boards for the authenticated user.",
        inputSchema: {},
    },
    wrapHandler(async () => listBoards())
);

server.registerTool(
    "listLists",
    {
        description: "List all open lists on a Trello board.",
        inputSchema: {
            boardId: z.string().describe("ID of the Trello board"),
        },
    },
    wrapHandler(async ({ boardId }) => listLists({ boardId }))
);

server.registerTool(
    "listCards",
    {
        description: "List all cards on a Trello board (includes list ID, labels, due date).",
        inputSchema: {
            boardId: z.string().describe("ID of the Trello board"),
        },
    },
    wrapHandler(async ({ boardId }) => listCards({ boardId }))
);

server.registerTool(
    "getCard",
    {
        description: "Get details of a single Trello card by its ID.",
        inputSchema: {
            cardId: z.string().describe("ID of the Trello card"),
        },
    },
    wrapHandler(async ({ cardId }) => getCard({ cardId }))
);

server.registerTool(
    "createCard",
    {
        description: "Create a new card in a Trello list.",
        inputSchema: {
            listId: z.string().describe("ID of the target Trello list"),
            name: z.string().describe("Name/title of the card"),
            desc: z.string().optional().describe("Description of the card (Markdown supported)"),
        },
    },
    wrapHandler(async ({ listId, name, desc }) => createCard({ listId, name, desc }))
);

server.registerTool(
    "updateCard",
    {
        description: "Update a Trello card. Can change name, description, list (move), due date, and position.",
        inputSchema: {
            cardId: z.string().describe("ID of the card to update"),
            name: z.string().optional().describe("New name/title"),
            desc: z.string().optional().describe("New description"),
            idList: z.string().optional().describe("ID of the list to move the card to"),
            due: z.string().optional().describe("Due date (ISO 8601, e.g. 2025-12-31T23:59:00.000Z) or null to remove"),
            pos: z.string().optional().describe("Position: 'top', 'bottom', or a positive number"),
        },
    },
    wrapHandler(async ({ cardId, name, desc, idList, due, pos }) =>
        updateCard({ cardId, name, desc, idList, due, pos })
    )
);

server.registerTool(
    "moveCard",
    {
        description: "Move a Trello card to a different list (e.g. from 'To Do' to 'In Progress').",
        inputSchema: {
            cardId: z.string().describe("ID of the card to move"),
            listId: z.string().describe("ID of the target list"),
        },
    },
    wrapHandler(async ({ cardId, listId }) => moveCard({ cardId, listId }))
);

server.registerTool(
    "archiveCard",
    {
        description: "Archive (close) a Trello card. The card is hidden but not deleted.",
        inputSchema: {
            cardId: z.string().describe("ID of the card to archive"),
        },
    },
    wrapHandler(async ({ cardId }) => archiveCard({ cardId }))
);

server.registerTool(
    "unarchiveCard",
    {
        description: "Unarchive (reopen) a previously archived Trello card.",
        inputSchema: {
            cardId: z.string().describe("ID of the card to unarchive"),
        },
    },
    wrapHandler(async ({ cardId }) => unarchiveCard({ cardId }))
);

server.registerTool(
    "deleteCard",
    {
        description: "Permanently delete a Trello card. This cannot be undone.",
        inputSchema: {
            cardId: z.string().describe("ID of the card to delete"),
        },
    },
    wrapHandler(async ({ cardId }) => deleteCard({ cardId }))
);

server.registerTool(
    "addComment",
    {
        description: "Add a comment to a Trello card.",
        inputSchema: {
            cardId: z.string().describe("ID of the card"),
            text: z.string().describe("Comment text (Markdown supported)"),
        },
    },
    wrapHandler(async ({ cardId, text }) => addComment({ cardId, text }))
);

server.registerTool(
    "getComments",
    {
        description: "Get all comments on a Trello card.",
        inputSchema: {
            cardId: z.string().describe("ID of the card"),
        },
    },
    wrapHandler(async ({ cardId }) => getComments({ cardId }))
);

server.registerTool(
    "createList",
    {
        description: "Create a new list on a Trello board.",
        inputSchema: {
            boardId: z.string().describe("ID of the board"),
            name: z.string().describe("Name of the new list"),
            pos: z.string().optional().describe("Position: 'top', 'bottom', or a positive number"),
        },
    },
    wrapHandler(async ({ boardId, name, pos }) => createList({ boardId, name, pos }))
);

server.registerTool(
    "archiveList",
    {
        description: "Archive (close) a Trello list.",
        inputSchema: {
            listId: z.string().describe("ID of the list to archive"),
        },
    },
    wrapHandler(async ({ listId }) => archiveList({ listId }))
);

server.registerTool(
    "addLabel",
    {
        description: "Add a label to a Trello card. Specify color and/or name.",
        inputSchema: {
            cardId: z.string().describe("ID of the card"),
            color: z
                .enum(["green", "yellow", "orange", "red", "purple", "blue", "sky", "lime", "pink", "black"])
                .optional()
                .describe("Label color"),
            name: z.string().optional().describe("Label name/text"),
        },
    },
    wrapHandler(async ({ cardId, color, name }) => addLabel({ cardId, color, name }))
);

server.registerTool(
    "removeLabel",
    {
        description: "Remove a label from a Trello card.",
        inputSchema: {
            cardId: z.string().describe("ID of the card"),
            labelId: z.string().describe("ID of the label to remove"),
        },
    },
    wrapHandler(async ({ cardId, labelId }) => removeLabel({ cardId, labelId }))
);

server.registerTool(
    "getLabels",
    {
        description: "Get all available labels for a Trello board.",
        inputSchema: {
            boardId: z.string().describe("ID of the board"),
        },
    },
    wrapHandler(async ({ boardId }) => getLabels({ boardId }))
);

server.registerTool(
    "addChecklist",
    {
        description: "Add a checklist to a Trello card.",
        inputSchema: {
            cardId: z.string().describe("ID of the card"),
            name: z.string().describe("Name of the checklist"),
        },
    },
    wrapHandler(async ({ cardId, name }) => addChecklist({ cardId, name }))
);

server.registerTool(
    "addCheckItem",
    {
        description: "Add an item to a checklist on a Trello card.",
        inputSchema: {
            checklistId: z.string().describe("ID of the checklist"),
            name: z.string().describe("Text of the checklist item"),
            checked: z.boolean().optional().describe("Whether the item is checked (default: false)"),
        },
    },
    wrapHandler(async ({ checklistId, name, checked }) => addCheckItem({ checklistId, name, checked }))
);

server.registerTool(
    "getChecklists",
    {
        description: "Get all checklists and their items for a Trello card.",
        inputSchema: {
            cardId: z.string().describe("ID of the card"),
        },
    },
    wrapHandler(async ({ cardId }) => getChecklists({ cardId }))
);

server.registerTool(
    "setDueDate",
    {
        description: "Set or update the due date on a Trello card.",
        inputSchema: {
            cardId: z.string().describe("ID of the card"),
            due: z.string().describe("Due date in ISO 8601 format (e.g. 2025-12-31T23:59:00.000Z) or 'null' to remove"),
        },
    },
    wrapHandler(async ({ cardId, due }) => setDueDate({ cardId, due: due === "null" ? null : due }))
);

server.registerTool(
    "searchCards",
    {
        description: "Search for Trello cards by text query. Optionally restrict to a specific board.",
        inputSchema: {
            query: z.string().describe("Search query text"),
            boardId: z.string().optional().describe("Optional board ID to restrict search to"),
        },
    },
    wrapHandler(async ({ query, boardId }) => searchCards({ boardId, query }))
);

// --- Start server ---

async function main() {
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error("Trello MCP server v2.0.0: connected and ready.");
}

main().catch((err) => {
    console.error("Failed to start MCP server:", err);
    process.exit(1);
});
