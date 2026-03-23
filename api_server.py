#!/usr/bin/env python3
"""ELO Tracker API — Три Кота Хоккей"""
import sqlite3
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

DB_PATH = "elo_data.db"

def get_db():
    db = sqlite3.connect(DB_PATH, check_same_thread=False)
    db.row_factory = sqlite3.Row
    return db

def init_db():
    db = get_db()
    db.executescript("""
        CREATE TABLE IF NOT EXISTS players (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nickname TEXT UNIQUE NOT NULL,
            visitor_id TEXT NOT NULL,
            hours INTEGER DEFAULT 0,
            elo INTEGER DEFAULT 0,
            matches_played INTEGER DEFAULT 0,
            wins INTEGER DEFAULT 0,
            losses INTEGER DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS matches (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            player_id INTEGER NOT NULL,
            my_score INTEGER NOT NULL,
            enemy_score INTEGER NOT NULL,
            character TEXT NOT NULL,
            elo_change INTEGER NOT NULL,
            elo_after INTEGER NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (player_id) REFERENCES players(id)
        );
    """)
    db.commit()
    db.close()

init_db()

@asynccontextmanager
async def lifespan(app):
    yield

app = FastAPI(lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

# --- Models ---
class RegisterPlayer(BaseModel):
    nickname: str

class SetHours(BaseModel):
    hours: int

class RecordMatch(BaseModel):
    my_score: int
    enemy_score: int
    character: str

# --- ELO Calculation ---
def calc_elo_change(my_score: int, enemy_score: int) -> int:
    if my_score == 5:
        # Win
        diff = enemy_score
        return {0: 50, 1: 40, 2: 30, 3: 20, 4: 10}.get(diff, 0)
    elif enemy_score == 5:
        # Loss
        diff = my_score
        return {0: -50, 1: -40, 2: -30, 3: -20, 4: -10}.get(diff, 0)
    return 0

# --- Routes ---

@app.post("/api/register")
def register(body: RegisterPlayer, request: Request):
    visitor_id = request.headers.get("X-Visitor-Id", "unknown")
    nickname = body.nickname.strip()
    if not nickname or len(nickname) < 2 or len(nickname) > 20:
        raise HTTPException(status_code=400, detail="Никнейм должен быть от 2 до 20 символов")

    db = get_db()
    # Check if nickname exists
    existing = db.execute("SELECT id FROM players WHERE LOWER(nickname) = LOWER(?)", [nickname]).fetchone()
    if existing:
        db.close()
        raise HTTPException(status_code=400, detail="Этот никнейм уже занят")

    # Check if visitor already has a player
    existing_visitor = db.execute("SELECT id, nickname FROM players WHERE visitor_id = ?", [visitor_id]).fetchone()
    if existing_visitor:
        db.close()
        return {"id": existing_visitor["id"], "nickname": existing_visitor["nickname"], "already_registered": True}

    cur = db.execute("INSERT INTO players (nickname, visitor_id) VALUES (?, ?)", [nickname, visitor_id])
    db.commit()
    player_id = cur.lastrowid
    db.close()
    return {"id": player_id, "nickname": nickname, "already_registered": False}

@app.get("/api/me")
def get_me(request: Request):
    visitor_id = request.headers.get("X-Visitor-Id", "unknown")
    db = get_db()
    player = db.execute("SELECT * FROM players WHERE visitor_id = ?", [visitor_id]).fetchone()
    db.close()
    if not player:
        return {"logged_in": False}
    return {
        "logged_in": True,
        "id": player["id"],
        "nickname": player["nickname"],
        "hours": player["hours"],
        "elo": player["elo"],
        "matches_played": player["matches_played"],
        "wins": player["wins"],
        "losses": player["losses"]
    }

@app.post("/api/me/hours")
def set_hours(body: SetHours, request: Request):
    visitor_id = request.headers.get("X-Visitor-Id", "unknown")
    if body.hours < 0 or body.hours > 100000:
        raise HTTPException(status_code=400, detail="Некорректное количество часов")
    db = get_db()
    player = db.execute("SELECT id FROM players WHERE visitor_id = ?", [visitor_id]).fetchone()
    if not player:
        db.close()
        raise HTTPException(status_code=404, detail="Игрок не найден")
    db.execute("UPDATE players SET hours = ? WHERE id = ?", [body.hours, player["id"]])
    db.commit()
    db.close()
    return {"success": True, "hours": body.hours}

@app.post("/api/match")
def record_match(body: RecordMatch, request: Request):
    visitor_id = request.headers.get("X-Visitor-Id", "unknown")

    valid_chars = ["Боня", "Карамелька", "Коржик", "Компот"]
    if body.character not in valid_chars:
        raise HTTPException(status_code=400, detail="Неизвестный персонаж")

    if not ((body.my_score == 5 and 0 <= body.enemy_score <= 4) or
            (body.enemy_score == 5 and 0 <= body.my_score <= 4)):
        raise HTTPException(status_code=400, detail="Некорректный счёт. Один из счетов должен быть 5")

    elo_change = calc_elo_change(body.my_score, body.enemy_score)

    db = get_db()
    player = db.execute("SELECT * FROM players WHERE visitor_id = ?", [visitor_id]).fetchone()
    if not player:
        db.close()
        raise HTTPException(status_code=404, detail="Игрок не найден")

    new_elo = max(0, min(100000000, player["elo"] + elo_change))
    is_win = body.my_score == 5

    db.execute("""
        UPDATE players SET
            elo = ?,
            matches_played = matches_played + 1,
            wins = wins + ?,
            losses = losses + ?
        WHERE id = ?
    """, [new_elo, 1 if is_win else 0, 0 if is_win else 1, player["id"]])

    db.execute("""
        INSERT INTO matches (player_id, my_score, enemy_score, character, elo_change, elo_after)
        VALUES (?, ?, ?, ?, ?, ?)
    """, [player["id"], body.my_score, body.enemy_score, body.character, elo_change, new_elo])

    db.commit()
    db.close()

    return {
        "elo_change": elo_change,
        "new_elo": new_elo,
        "is_win": is_win
    }

@app.get("/api/matches")
def get_matches(request: Request):
    visitor_id = request.headers.get("X-Visitor-Id", "unknown")
    db = get_db()
    player = db.execute("SELECT id FROM players WHERE visitor_id = ?", [visitor_id]).fetchone()
    if not player:
        db.close()
        return []
    rows = db.execute(
        "SELECT * FROM matches WHERE player_id = ? ORDER BY id DESC LIMIT 50",
        [player["id"]]
    ).fetchall()
    db.close()
    return [dict(r) for r in rows]

@app.get("/api/leaderboard")
def leaderboard():
    db = get_db()
    rows = db.execute(
        "SELECT nickname, elo, matches_played, wins, losses, hours FROM players ORDER BY elo DESC LIMIT 100"
    ).fetchall()
    db.close()
    return [dict(r) for r in rows]

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
