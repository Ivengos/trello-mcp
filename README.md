# Trello MCP Server

A full-featured [Model Context Protocol](https://modelcontextprotocol.io/) server for Trello. Gives AI assistants (Claude Code, GitHub Copilot, etc.) complete access to Trello boards, cards, lists, labels, comments, checklists, and search.

## Features

| Tool | Description |
|------|-------------|
| `listBoards` | List all accessible boards |
| `listLists` | List open lists on a board |
| `listCards` | List all cards on a board (with labels, due dates) |
| `getCard` | Get details of a single card |
| `createCard` | Create a new card in a list |
| `updateCard` | Update card name, description, list, due date, position |
| `moveCard` | Move a card to a different list |
| `archiveCard` | Archive (close) a card |
| `unarchiveCard` | Reopen an archived card |
| `deleteCard` | Permanently delete a card |
| `addComment` | Add a comment to a card |
| `getComments` | Get all comments on a card |
| `createList` | Create a new list on a board |
| `archiveList` | Archive a list |
| `addLabel` | Add a colored label to a card |
| `removeLabel` | Remove a label from a card |
| `getLabels` | Get all labels for a board |
| `addChecklist` | Add a checklist to a card |
| `addCheckItem` | Add an item to a checklist |
| `getChecklists` | Get checklists and items for a card |
| `setDueDate` | Set or remove due date on a card |
| `searchCards` | Search cards by text query |

## Prerequisites

- Node.js 18+ (recommended: 20+)
- Trello API key and token ([get yours here](https://trello.com/power-ups/admin))

## Installation

```bash
cd mcp-trello
npm install
```

## Configuration

Create a `.env` file next to `index.js`:

```env
TRELLO_KEY=yourTrelloApiKey
TRELLO_TOKEN=yourTrelloToken
```

Alternative env var names are also supported: `TRELLO_API_KEY`, `TRELLO_API_TOKEN`, `TRELLO_ACCESS_TOKEN`.

The server searches for `.env` in this order:
1. Next to `index.js`
2. Current working directory
3. One directory up
4. `~/.trello.env`

## Usage

### Standalone (STDIO)

```bash
npm start
# or: node index.js
```

The server communicates via STDIO (MCP protocol). It does not produce terminal output - use an MCP client to interact.

### Claude Code (`~/.claude.json`)

```json
{
  "mcpServers": {
    "trello": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-trello/index.js"],
      "env": {
        "TRELLO_KEY": "your-key",
        "TRELLO_TOKEN": "your-token"
      }
    }
  }
}
```

### GitHub Copilot (JetBrains)

Settings > Tools > GitHub Copilot > Model Context Protocol > Add Server:
- **Name**: trello-mcp
- **Command**: node
- **Args**: /absolute/path/to/mcp-trello/index.js

Or via `~/.config/github-copilot/intellij/mcp.json`:

```json
{
  "mcpServers": {
    "trello-mcp": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-trello/index.js"],
      "env": {
        "TRELLO_KEY": "your-key",
        "TRELLO_TOKEN": "your-token"
      }
    }
  }
}
```

## Finding Trello IDs

```bash
# Your boards
curl "https://api.trello.com/1/members/me/boards?filter=open&fields=id,name&key=$TRELLO_KEY&token=$TRELLO_TOKEN"

# Lists on a board
curl "https://api.trello.com/1/boards/BOARD_ID/lists?fields=id,name&key=$TRELLO_KEY&token=$TRELLO_TOKEN"
```

Or use the `listBoards` and `listLists` tools directly.

## Scrum/Sprint Workflow

This server is designed to support Scrum workflows with AI agents:

1. **Sprint Planning**: `listCards` to read backlog, `createCard` for new tasks
2. **Sprint Execution**: `moveCard` to move cards between lists (To Do → In Progress → Done)
3. **Progress Tracking**: `addComment` for status updates, `addChecklist` for subtasks
4. **Sprint Review**: `searchCards` to find completed work, `getComments` for history

## License

MIT
