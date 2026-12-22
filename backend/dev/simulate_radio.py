"""Local development only: writes made-up receptions into a local datastore.

  python simulate_radio.py DB history   one finished walk with dots and misses
  python simulate_radio.py DB live      a message every 10 s until stopped
"""
import math, random, sqlite3, sys, time
from datetime import datetime, timezone
DB, MODE = sys.argv[1], sys.argv[2]
DEV, GW, ORG = "7c0c5ffffe8eac38", "24e124fffefe2354", "00000000-0000-0000-0000-00000000000a"
iso = lambda t: datetime.fromtimestamp(t, timezone.utc).isoformat()
c = sqlite3.connect(DB, timeout=10)
def hear(t, fcnt, dist):
    snr = 9 - dist / 22 + random.uniform(-2, 2)
    if snr < -15: return
    c.execute("""INSERT INTO receptions(dev_eui,ts,f_cnt,gateway_id,rssi,snr,frequency,bandwidth,spreading_factor,code_rate)
                 VALUES(?,?,?,?,?,?,904300000,125000,10,'CR_4_5')""", (DEV, iso(t), fcnt, GW, int(-62 - dist / 12), round(snr, 1)))
random.seed(4)
if MODE == "history":
    end = time.time() - 3600; start = end - 1500; lat0, lng0 = 41.29066, -82.22189
    cur = c.execute("SELECT COALESCE(MAX(id),0) FROM receptions").fetchone()[0]
    c.execute("INSERT INTO surveys VALUES('demo-history',?,?,?,'Around the AJLC','demo',20,?,?,?)", (ORG, DEV, GW, iso(start), iso(end), cur))
    def at(s):
        f = s / 1500; r = 40 + 560 * math.sin(math.pi * f); a = 5.2 * f
        return r, lat0 + r * math.cos(a) / 111320, lng0 + r * math.sin(a) / (111320 * math.cos(math.radians(lat0)))
    for s in range(0, 1500, 4):
        _, la, ln = at(s); c.execute("INSERT INTO survey_track VALUES('demo-history',?,?,?,6)", (int((start + s) * 1000), la, ln))
    for i, s in enumerate(range(6, 1500, 20)): hear(start + s, i, at(s)[0])
    c.commit()
else:
    n = 0
    while True:
        if n % 6 != 4: hear(time.time(), n, 150 + 40 * (n % 5)); c.commit()
        n += 1; time.sleep(10)
