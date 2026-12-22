"""Signal survey storage: who walked where, with which board and gateway.

Internal only. The public backend checks the caller's organization and role
before it calls any of these routes, and always passes the organization id.
Radio data is not copied here: it is read from the `receptions` table.
"""
from flask import Blueprint, jsonify, request

MAX_BATCH = 500
MAX_TRACK = 20000
MAX_RECEPTIONS = 5000

SURVEY_COLS = ("id,org_id,dev_eui,gateway_id,name,created_by,interval_s,"
               "started_at,stopped_at,start_cursor")


def init_surveys(c):
    c.execute("""CREATE TABLE IF NOT EXISTS surveys(
        id TEXT PRIMARY KEY,
        org_id TEXT NOT NULL,
        dev_eui TEXT NOT NULL,
        gateway_id TEXT NOT NULL,
        name TEXT NOT NULL,
        created_by TEXT NOT NULL,
        interval_s INTEGER NOT NULL,
        started_at TEXT NOT NULL,
        stopped_at TEXT,
        start_cursor INTEGER NOT NULL)""")
    c.execute("CREATE INDEX IF NOT EXISTS idx_surveys_org ON surveys(org_id, started_at)")
    # t is milliseconds since the epoch. The key makes a repeated upload harmless.
    c.execute("""CREATE TABLE IF NOT EXISTS survey_track(
        survey_id TEXT NOT NULL,
        t INTEGER NOT NULL,
        lat REAL NOT NULL,
        lng REAL NOT NULL,
        accuracy REAL NOT NULL,
        PRIMARY KEY(survey_id, t)) WITHOUT ROWID""")


def survey_dict(r):
    return {"id": r[0], "orgId": r[1], "devEui": r[2], "gatewayId": r[3], "name": r[4],
            "createdBy": r[5], "intervalSeconds": r[6], "startedAt": r[7], "stoppedAt": r[8],
            "startCursor": str(r[9])}


def surveys_blueprint(db):
    bp = Blueprint("surveys", __name__)

    def owned(c, sid):
        org = (request.args.get("org") or "").strip()
        return c.execute(f"SELECT {SURVEY_COLS} FROM surveys WHERE id=? AND org_id=?", (sid, org)).fetchone()

    @bp.post("/surveys")
    def create():
        b = request.get_json(silent=True) or {}
        need = ("id", "orgId", "devEui", "gatewayId", "name", "createdBy", "intervalSeconds", "startedAt")
        if any(not b.get(k) for k in need):
            return jsonify({"error": "missing survey fields"}), 400
        dev, gw = b["devEui"].lower(), b["gatewayId"].lower()
        c = db()
        try:
            # Taken here, in the same database as the receptions, so nothing
            # heard before Start can count towards the walk.
            cursor = c.execute("SELECT COALESCE(MAX(id),0) FROM receptions").fetchone()[0]
            c.execute(f"INSERT INTO surveys({SURVEY_COLS}) VALUES(?,?,?,?,?,?,?,?,NULL,?)",
                      (b["id"], b["orgId"], dev, gw, b["name"], b["createdBy"],
                       int(b["intervalSeconds"]), b["startedAt"], cursor))
            c.commit()
            row = c.execute(f"SELECT {SURVEY_COLS} FROM surveys WHERE id=?", (b["id"],)).fetchone()
            return jsonify(survey_dict(row)), 201
        finally:
            c.close()

    @bp.get("/surveys")
    def listing():
        org = (request.args.get("org") or "").strip()
        if not org:
            return jsonify({"error": "org required"}), 400
        c = db()
        try:
            rows = c.execute(f"SELECT {SURVEY_COLS} FROM surveys WHERE org_id=? ORDER BY started_at DESC LIMIT 200",
                             (org,)).fetchall()
            return jsonify([survey_dict(r) for r in rows])
        finally:
            c.close()

    @bp.get("/surveys/<sid>")
    def one(sid):
        c = db()
        try:
            row = owned(c, sid)
            if not row:
                return jsonify({"error": "not found"}), 404
            s = survey_dict(row)
            track = c.execute("SELECT t,lat,lng,accuracy FROM survey_track WHERE survey_id=? ORDER BY t", (sid,)).fetchall()
            # A message cannot arrive before it was sent: if the gateway's time is
            # later than ours, its clock was ahead, so the earlier one is right.
            rx = c.execute("""SELECT id,COALESCE(MIN(ts,received_at),ts,received_at),rssi,snr,f_cnt,spreading_factor,frequency FROM receptions
                              WHERE dev_eui=? AND gateway_id=? AND id>? ORDER BY id LIMIT ?""",
                           (row[2], row[3], row[9], MAX_RECEPTIONS)).fetchall()
            return jsonify({"survey": s,
                            "track": [{"t": r[0], "lat": r[1], "lng": r[2], "accuracy": r[3]} for r in track],
                            "receptions": [{"id": str(r[0]), "time": r[1], "rssi": r[2], "snr": r[3], "fCnt": r[4],
                                            "spreadingFactor": r[5], "frequency": r[6]} for r in rx]})
        finally:
            c.close()

    @bp.post("/surveys/<sid>/track")
    def add_track(sid):
        pts = (request.get_json(silent=True) or {}).get("points")
        if not isinstance(pts, list) or not pts or len(pts) > MAX_BATCH:
            return jsonify({"error": f"send 1 to {MAX_BATCH} points"}), 400
        c = db()
        try:
            if not owned(c, sid):
                return jsonify({"error": "not found"}), 404
            have = c.execute("SELECT COUNT(*) FROM survey_track WHERE survey_id=?", (sid,)).fetchone()[0]
            if have + len(pts) > MAX_TRACK:
                return jsonify({"error": "this walk is full"}), 409
            c.executemany("INSERT OR IGNORE INTO survey_track(survey_id,t,lat,lng,accuracy) VALUES(?,?,?,?,?)",
                          [(sid, int(p["t"]), float(p["lat"]), float(p["lng"]), float(p["accuracy"])) for p in pts])
            c.commit()
            return jsonify({"ok": True})
        except (KeyError, TypeError, ValueError):
            return jsonify({"error": "bad point"}), 400
        finally:
            c.close()

    @bp.patch("/surveys/<sid>")
    def change(sid):
        b = request.get_json(silent=True) or {}
        c = db()
        try:
            if not owned(c, sid):
                return jsonify({"error": "not found"}), 404
            if b.get("name"):
                c.execute("UPDATE surveys SET name=? WHERE id=?", (b["name"], sid))
            if b.get("stoppedAt"):
                # The first Stop wins, so a retried request cannot stretch a walk.
                c.execute("UPDATE surveys SET stopped_at=COALESCE(stopped_at,?) WHERE id=?", (b["stoppedAt"], sid))
            c.commit()
            return jsonify(survey_dict(owned(c, sid)))
        finally:
            c.close()

    @bp.delete("/surveys/<sid>")
    def remove(sid):
        c = db()
        try:
            if not owned(c, sid):
                return jsonify({"error": "not found"}), 404
            c.execute("DELETE FROM survey_track WHERE survey_id=?", (sid,))
            c.execute("DELETE FROM surveys WHERE id=?", (sid,))
            c.commit()
            return jsonify({"ok": True})
        finally:
            c.close()

    return bp
