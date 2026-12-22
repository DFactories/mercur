# Mercur Skill for AI Coding Agents

Agent skill for building on Mercur, the multi-vendor marketplace layer on top of Medusa v2. It covers what is different from plain Medusa, which is where agents go wrong: products are shared and sellers sell through offers, a vendor route's `actor_id` is a member and not a seller, and the panels are extended with the dashboard SDK and not Medusa's admin SDK.

## Usage

Once installed, the agent invokes the skill when a task touches Mercur code: vendor or admin routes, seller scoping, offers, commissions, payouts, panel pages, widgets or the typed client.

You can also ask for it explicitly:

```
Use the mercur skill: add a vendor endpoint that lists the seller's payouts
```

For agents that don't load skills on their own, add a line to your project's `AGENTS.md`:

```md
For any Mercur-related work, read `.claude/skills/mercur/SKILL.md` before writing code.
```

## Documentation Structure

```
skills/mercur/
├── SKILL.md                          # Index: task table, model, defaults, pitfalls
└── reference/
    ├── MARKETPLACE-MODEL.md          # Sellers, members, products, offers, orders, payouts
    ├── VENDOR-API.md                 # Custom routes, seller scoping, permissions
    ├── WORKFLOWS-AND-MODULES.md      # Workflows, hooks, module services, events, links
    ├── TYPED-CLIENT.md               # Codegen, calling routes, types, errors
    ├── PANEL-EXTENSIONS.md           # Pages, sidebar, widgets, overrides
    ├── PANEL-UI.md                   # List, detail, create and edit pages, forms
    ├── CUSTOM-FIELDS.md              # Extra data on entities and in the panels
    └── CONFIGURATION.md              # withMercur, flags, env vars, panel modules
```

`SKILL.md` stays short; the agent opens a reference file only when the task needs it. For reference detail the skill does not carry (a module's data models, an endpoint's shape), agents use the [docs MCP server](https://docs.mercurjs.com/resources/ai/mcp).

## Resources

- [Mercur Documentation](https://docs.mercurjs.com)
- [Docs index for agents](https://docs.mercurjs.com/llms.txt)
