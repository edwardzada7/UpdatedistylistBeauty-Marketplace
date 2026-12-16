"""Game leaderboards (needs migrations/phase91_game_scores.sql). Each player keeps one best score per game."""
from __future__ import annotations

import logging
from typing import Any, Optional

from fastapi import APIRouter, Header, HTTPException, Query
from pydantic import BaseModel, Field

from consultation_routes import _current_auth_id

logger = logging.getLogger(__name__)
GAMES = {"run", "match", "memory"}
MAX_SCORE = 5_000_000


class ScoreInput(BaseModel):
    game: str
    score: int = Field(ge=0, le=MAX_SCORE)


def _display_name(supabase: Any, auth_id: str) -> str:
    try:
        row = (supabase.table("users").select("name").eq("auth_id", auth_id).limit(1).execute().data or [{}])[0]
        full = (row.get("name") or "").strip()
        if full:
            parts = full.split()
            return parts[0] + (f" {parts[-1][0]}." if len(parts) > 1 else "")
    except Exception:  # noqa: BLE001
        pass
    return "Player"


def register_game_routes(api_router: APIRouter, supabase: Any) -> None:
    @api_router.post("/games/score")
    def submit_score(payload: ScoreInput, authorization: Optional[str] = Header(None)):
        if payload.game not in GAMES:
            raise HTTPException(status_code=400, detail="Unknown game")
        auth_id = _current_auth_id(authorization)
        try:
            cur = supabase.table("game_scores").select("score").eq("auth_id", auth_id).eq("game", payload.game).limit(1).execute().data
            if cur and int(cur[0].get("score") or 0) >= payload.score:
                return {"ok": True, "best": int(cur[0]["score"]), "improved": False}
            supabase.table("game_scores").upsert({"auth_id": auth_id, "game": payload.game, "name": _display_name(supabase, auth_id), "score": payload.score, "updated_at": "now()"}).execute()
            return {"ok": True, "best": payload.score, "improved": True}
        except HTTPException:
            raise
        except Exception as exc:  # noqa: BLE001
            logger.warning("score not saved (run phase91_game_scores.sql?): %s", exc)
            raise HTTPException(status_code=503, detail="Leaderboard is not set up yet.")

    @api_router.get("/games/leaderboard")
    def leaderboard(game: str = Query(...), authorization: Optional[str] = Header(None)):
        if game not in GAMES:
            raise HTTPException(status_code=400, detail="Unknown game")
        try:
            rows = supabase.table("game_scores").select("auth_id,name,score").eq("game", game).order("score", desc=True).limit(20).execute().data or []
        except Exception:  # noqa: BLE001
            return {"top": [], "me": None}
        me_id = None
        try:
            me_id = _current_auth_id(authorization) if authorization else None
        except HTTPException:
            me_id = None
        top = [{"rank": i + 1, "name": r.get("name") or "Player", "score": r.get("score") or 0, "me": bool(me_id and r.get("auth_id") == me_id)} for i, r in enumerate(rows)]
        me = next((t for t in top if t["me"]), None)
        if me_id and not me:
            try:
                mine = supabase.table("game_scores").select("score").eq("auth_id", me_id).eq("game", game).limit(1).execute().data
                if mine:
                    ahead = supabase.table("game_scores").select("auth_id", count="exact").eq("game", game).gt("score", mine[0]["score"]).execute()
                    me = {"rank": (ahead.count or 0) + 1, "name": "You", "score": mine[0]["score"], "me": True}
            except Exception:  # noqa: BLE001
                pass
        return {"top": top, "me": me}
