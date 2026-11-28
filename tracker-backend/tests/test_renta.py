import json
from datetime import datetime, timedelta, timezone

import ai_parser
import renta
from renta import backfill_renta, new_movement_fields, renta_fields, run_backfill
from tests.memory_firestore import MemoryFirestore

OWNER = "owner-1"


def test_valid_flag_becomes_a_suggestion_and_bad_ones_add_nothing():
    assert renta_fields({"renta_tipo": "intereses"}) == {"renta_sugerida": "intereses"}
    for value in ["ninguno", "inventado", None, 3, {"id": "intereses"}]:
        assert renta_fields({"renta_tipo": value}) == {}


def test_new_movements_are_reviewed_only_when_gemini_answered():
    assert new_movement_fields({"renta_tipo": "donativo"}) == {"renta_revisada": True, "renta_sugerida": "donativo"}
    assert new_movement_fields({"renta_tipo": "ninguno"}) == {"renta_revisada": True}
    # The regex fallback knows nothing about the Renta: leave it for the backfill.
    assert new_movement_fields({"tipo": "gasto"}) == {}


def test_prompt_and_schema_ask_for_an_optional_renta_flag():
    prompt, schema = ai_parser.load_prompt_configuration()
    prop = schema["items"]["properties"]["renta_tipo"]
    assert "ninguno" in prop["enum"] and "intereses" in prop["enum"]
    assert "renta_tipo" not in schema["items"]["required"]
    assert schema["items"]["propertyOrdering"][-1] == "renta_tipo"
    assert "RENTA" in prompt and "When in doubt, use ninguno" in prompt


def test_built_in_fallback_also_gets_the_flag(tmp_path, monkeypatch):
    monkeypatch.setattr(ai_parser, "__file__", str(tmp_path / "ai_parser.py"))
    _, schema = ai_parser.load_prompt_configuration()
    assert schema["items"]["propertyOrdering"].count("renta_tipo") == 1


class FakeResponse:
    def __init__(self, text):
        self.text = text


class FakeClient:
    """Answers with a fixed flag per concept and records what it was sent."""

    def __init__(self, flags, fail=False):
        self.flags, self.fail, self.calls = flags, fail, []
        self.models = self

    def generate_content(self, model, contents, config):
        self.calls.append(contents)
        if self.fail:
            raise RuntimeError("quota")
        lines = [json.loads(line) for line in contents.splitlines() if line.startswith("{")]
        return FakeResponse(json.dumps([
            {"id": row["id"], "renta_tipo": self.flags.get(row["concepto"], "ninguno")} for row in lines
        ]))


def movement(concepto, fecha=datetime(2026, 3, 1, tzinfo=timezone.utc), **extra):
    return {"id_propietario": OWNER, "tipo": "ingreso", "importe": 4.2, "concepto": concepto, "fecha_operacion": fecha, **extra}


def test_backfill_flags_this_and_last_year_and_never_touches_the_users_mark():
    db = MemoryFirestore()
    db.put("movimientos", "interest", movement("Intereses Trade Republic"))
    db.put("movimientos", "coffee", movement("Cafetería"))
    db.put("movimientos", "manual", movement("Intereses Revolut", renta="no"))
    db.put("movimientos", "done", movement("Donación Cruz Roja", renta_revisada=True))
    db.put("movimientos", "internal", movement("Traspaso", es_interno=True))
    db.put("movimientos", "old", movement("Intereses viejos", fecha=datetime(2024, 12, 1, tzinfo=timezone.utc)))
    db.put("movimientos", "other-owner", {**movement("Intereses"), "id_propietario": "someone"})
    client = FakeClient({"Intereses Trade Republic": "intereses"})

    reviewed, left = backfill_renta(db, OWNER, client, "model", today=datetime(2026, 11, 28).date())

    assert (reviewed, left) == (2, 0)
    sent = "".join(client.calls)
    assert "Revolut" not in sent and "Cruz Roja" not in sent and "viejos" not in sent and "Traspaso" not in sent
    assert db.doc("movimientos", "interest")["renta_sugerida"] == "intereses"
    assert db.doc("movimientos", "coffee")["renta_revisada"] is True
    assert "renta_sugerida" not in db.doc("movimientos", "coffee")
    assert db.doc("movimientos", "manual") == movement("Intereses Revolut", renta="no")


def test_a_gemini_failure_leaves_movements_for_the_next_run():
    db = MemoryFirestore()
    db.put("movimientos", "a", movement("Intereses"))
    reviewed, left = backfill_renta(db, OWNER, FakeClient({}, fail=True), "model", today=datetime(2026, 11, 28).date())
    assert (reviewed, left) == (0, 1)
    assert "renta_revisada" not in db.doc("movimientos", "a")


def test_run_backfill_waits_a_day_once_everything_is_reviewed(monkeypatch):
    db = MemoryFirestore()
    db.put("movimientos", "a", movement("Intereses"))
    client = FakeClient({})
    now = datetime(2026, 11, 28, 10, tzinfo=timezone.utc)
    assert run_backfill(db, OWNER, client, "model", now=now) == 1
    db.put("movimientos", "b", movement("Más intereses"))
    assert run_backfill(db, OWNER, client, "model", now=now + timedelta(hours=2)) == 0
    assert run_backfill(db, OWNER, client, "model", now=now + timedelta(hours=21)) == 1


def test_run_backfill_keeps_going_while_movements_remain(monkeypatch):
    monkeypatch.setattr(renta, "BACKFILL_MAX_PER_RUN", 1)
    db = MemoryFirestore()
    db.put("movimientos", "a", movement("Uno"))
    db.put("movimientos", "b", movement("Dos"))
    client = FakeClient({})
    now = datetime(2026, 11, 28, 10, tzinfo=timezone.utc)
    assert run_backfill(db, OWNER, client, "model", now=now) == 1
    assert run_backfill(db, OWNER, client, "model", now=now + timedelta(minutes=30)) == 1


def test_run_backfill_without_gemini_does_nothing():
    assert run_backfill(MemoryFirestore(), OWNER, client=False) == 0
