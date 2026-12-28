---
sessionId: session-261228-115434-1hnu
---

# Requirements

### Overview & Goals
Extend the existing GRID match parser to enrich current CSV tables with agent and patch metadata and emit a new per-player, per-round `loadouts.csv` snapshot.

### Scope
- Preserve all current columns and checks, adding only `agent` to abilities, `killer_agent` and `victim_agent` to kills, and `patch` to every output table.
- Resolve agents from `meta/rosters.csv` by series, game, and player ID; resolve patches from `meta/games.csv` by series and game.
- Emit one loadout row per player per round at freeze-time end, with agent, side, and semicolon-delimited weapon names from full-state inventory.
- Remove loadout rows when a map is rolled back; add no dependencies and use invented data only in tests.
- Do not print or copy values from `data/` or `stl-hackathon-2026-grid-starter/`; do not run Git commands.

# Technical Design

### Current Implementation
`core/parse_match.py` streams event feeds into `SeriesParser`, which stores `rounds`, `kills`, and `abilities`, writes them through a shared table/writer list, checks them in `warnings()`, and removes abandoned-map rows in `drop_game()`. `core/buy_radar.py` consumes `rounds.csv` by its existing columns. The README describes metadata as external licensed data under `meta/`; no project code currently indexes `games.csv` or `rosters.csv`.

`core/probe.py` confirmed inventory paths under `games[].teams[].players[].inventory.items[]`, including item `name`, `id`, `equipped`, `stashed`, and `quantity`. Loadouts will be captured from the full state associated with `round-ended-freezetime` and associated with player IDs before roster lookup.

### Key Decisions
- Load metadata indexes once in the CLI for the parsing run and pass the shared indexes through `parse_series()` to each `SeriesParser`.
- Store weapons as semicolon-delimited names in one CSV cell, as selected.
- Keep changes in the existing parser and its synthetic test module; use Python’s standard-library CSV support only.

### Proposed Changes
Update `core/parse_match.py` to load and index the two metadata sources, enrich rows in existing tables, and add `loadouts` to the parser’s table lifecycle: collection, CSV writing, totals, checks, and rollback cleanup. Keep unmatched metadata blank rather than changing existing parse behavior. Maintain current round-win and economy checks.

### Data Models / Contracts
- `rounds.csv`, `kills.csv`, `abilities.csv`, and `loadouts.csv` each gain `patch` from the `(series_id, game_id)` game index.
- `abilities.csv` gains `agent`, looked up with `(series_id, game_id, player_id)` for the actor.
- `kills.csv` gains `killer_agent` and `victim_agent`, looked up independently for each role using its player ID and the same game context.
- `loadouts.csv` has one row per player per round, keyed with the existing series/session/game/round context and player identity; it includes player/team identity, `agent`, `side`, `patch`, and semicolon-delimited weapon names from full-state inventory.

### Architecture Diagram
```mermaid
graph LR
  G[meta/games.csv] --> I[Shared metadata indexes]
  R[meta/rosters.csv] --> I
  F[Event feed] --> P[SeriesParser]
  I --> P
  P --> O[rounds kills abilities loadouts CSV]
```

### Risks
The probe verifies inventory paths but does not establish that every freeze-time full state has a usable player identity or inventory. Keep missing inventory or metadata non-fatal, and verify identity association and blank-field behavior with synthetic fixtures.

# Testing

### Validation Approach
Extend `tests/test_parse_match.py` using invented event feeds and invented `meta/games.csv` and `meta/rosters.csv` fixtures only. Do not read licensed match rows or introduce new packages.

### Key Scenarios
- Verify patch appears on every output table and agents resolve for ability actors and both kill roles using the specified lookup keys.
- Verify a freeze-time full-state snapshot produces exactly one loadout row per player/round with the expected side, agent, and semicolon-delimited inventory weapons.
- Verify rolled-back maps remove their loadout rows as well as rounds, kills, and abilities.
- Retain coverage for round economics, weapon-source fallback, session separation, mismatch warnings, and existing columns/checks.

# Delivery Steps

###   Step 1: Index metadata and enrich existing parser tables
The existing rounds, kills, and abilities outputs carry patch and agent metadata without changing their current columns or checks.
- Update `core/parse_match.py` to build shared `(series, game)` patch and `(series, game, player)` agent indexes once per CLI run from `meta/games.csv` and `meta/rosters.csv`, then pass them into each parsed series.
- Add `patch` to rounds, kills, and abilities, `agent` to abilities, and `killer_agent` / `victim_agent` to kills; leave unmatched metadata blank.
- Extend `tests/test_parse_match.py` with invented metadata and events to verify lookup keys, output fields, and continued round/economy checks.

###   Step 2: Add freeze-time loadouts and rollback coverage
`loadouts.csv` contains one player-round snapshot from the freeze-time full state, and abandoned-map snapshots are discarded.
- In `core/parse_match.py`, collect loadout rows at `round-ended-freezetime` from each player’s full-state inventory path, joining player identity and roster agent; include series/session/game/round, player/team, side, patch, and semicolon-delimited weapon names.
- Add `loadouts.csv` to CSV writers, row totals, missing-round/game checks, and `SeriesParser.drop_game()` cleanup.
- Extend `tests/test_parse_match.py` with invented full-state inventory snapshots that verify one row per player-round, weapon encoding, and rolled-back-map removal while preserving current rollback and session tests.