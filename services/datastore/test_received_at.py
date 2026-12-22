"""Run: DB_PATH is set below, so just `python -m unittest test_received_at` in this folder."""
import json, os, sqlite3, tempfile, unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

os.environ["DB_PATH"] = os.path.join(tempfile.mkdtemp(), "t.db")
# A database from before the column existed.
_c = sqlite3.connect(os.environ["DB_PATH"])
_c.execute("""CREATE TABLE receptions(id INTEGER PRIMARY KEY AUTOINCREMENT, reading_id INTEGER, dev_eui TEXT NOT NULL,
  ts TEXT, f_cnt INTEGER, gateway_id TEXT NOT NULL, rssi INTEGER, snr REAL, frequency INTEGER, bandwidth INTEGER,
  spreading_factor INTEGER, code_rate TEXT)""")
_c.commit(); _c.close()
import app

DEV, GW = "aa" * 8, "bb" * 8

def iso(seconds):
    return (datetime.now(timezone.utc) + timedelta(seconds=seconds)).isoformat(timespec="milliseconds")

def uplink(f_cnt, ts):
    app.on_message(None, None, SimpleNamespace(topic=f"application/x/device/{DEV}/event/up", payload=json.dumps({
        "time": ts, "fCnt": f_cnt, "deviceInfo": {"devEui": DEV, "deviceName": "t"},
        "rxInfo": [{"gatewayId": GW, "rssi": -90, "snr": 5}]}).encode()))

class ReceivedAt(unittest.TestCase):
    def test_times(self):
        app.init_db(); app.init_db()   # the migration can run twice
        web = app.app.test_client()
        made = web.post("/surveys", json={"id": "s1", "orgId": "o", "devEui": DEV, "gatewayId": GW, "name": "n",
                                          "createdBy": "u", "intervalSeconds": 30, "startedAt": iso(-900)})
        self.assertEqual(made.status_code, 201, made.data)
        normal, ahead, late = iso(-0.2), iso(111), iso(-600)
        uplink(1, normal); uplink(2, ahead); uplink(3, late)
        c = app.db(); c.execute("INSERT INTO receptions(dev_eui,ts,f_cnt,gateway_id) VALUES(?,?,?,?)", (DEV, normal, 4, GW)); c.commit(); c.close()
        rx = {r["fCnt"]: r["time"] for r in web.get("/surveys/s1?org=o").get_json()["receptions"]}
        self.assertEqual(rx[1], normal)
        self.assertLess(abs((datetime.fromisoformat(rx[2]) - datetime.now(timezone.utc)).total_seconds()), 5)
        self.assertEqual(rx[3], late)
        self.assertEqual(rx[4], normal)

    def test_saved_times(self):
        app.init_db()
        web = app.app.test_client()
        now = datetime.now(timezone.utc)
        wrap = app.COUNTER_WRAP_S
        self.assertEqual(app.true_time(iso(-0.25)[:-6] + "Z", now)[-1], "Z")   # normal: left alone
        for good in (iso(-0.25), iso(-55), iso(-wrap + 60), iso(-wrap - 60)):
            self.assertEqual(app.true_time(good, now), good)
        for bad in (iso(134.2), iso(268.4), iso(-wrap - 0.25), None, "", "junk", "2026-12-22T08:00:00"):
            self.assertEqual(app.true_time(bad, now), now.isoformat(timespec="milliseconds"))

        # Every table gets the corrected time, and the gateway's own is kept.
        dev, sent = "cc" * 8, iso(134.2)
        before = datetime.now(timezone.utc)
        app.on_message(None, None, SimpleNamespace(topic=f"application/x/device/{dev}/event/up", payload=json.dumps({
            "time": sent, "fCnt": 1, "deviceInfo": {"devEui": dev, "deviceName": "t"}, "object": {"t": 1},
            "rxInfo": [{"gatewayId": GW, "rssi": -90, "snr": 5}]}).encode()))
        app.on_message(None, None, SimpleNamespace(topic=f"application/x/device/{dev}/event/join", payload=json.dumps({
            "time": sent, "deviceInfo": {"devEui": dev}}).encode()))
        c = app.db()
        saved = [c.execute(f"SELECT ts FROM {t} WHERE dev_eui=?", (dev,)).fetchone()[0]
                 for t in ("readings", "latest", "receptions", "events")]
        raw = c.execute("SELECT gateway_ts FROM receptions WHERE dev_eui=?", (dev,)).fetchone()[0]
        c.close()
        for ts in saved:
            self.assertLess(abs((datetime.fromisoformat(ts) - before).total_seconds()), 5)
        self.assertEqual(raw, sent)

if __name__ == "__main__":
    unittest.main()
