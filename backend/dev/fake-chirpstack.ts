// Local development only: just enough of ChirpStack for the backend to run
// with one organization, one gateway and two boards. Holds no real data.
import http from "node:http";
const TENANT = "00000000-0000-0000-0000-00000000000a", APP = "app-demo", now = () => new Date().toISOString();
const gateway = { tenantId: TENANT, gatewayId: "24e124fffefe2354", name: "AJLC roof ND67", location: { latitude: 41.29066, longitude: -82.22189 } };
const boards = [["7c0c5ffffe8eac38", "Heltec WiFi LoRa 32 V4"], ["44bd8dfffeebe8f8", "W10 LoRa AIoT Dev Kit"]]
  .map(([devEui, name]) => ({ devEui, name, applicationId: APP, deviceProfileId: "p1", deviceProfileName: "Demo board", isDisabled: false, lastSeenAt: now() }));
http.createServer((req, res) => {
  const path = req.url!.split("?")[0];
  if (path === "/api.InternalService/Login") {
    const jwt = Buffer.from("demo"), msg = Buffer.concat([Buffer.from([0x0a, jwt.length]), jwt]), head = Buffer.alloc(5);
    head.writeUInt32BE(msg.length, 1);
    return res.end(Buffer.concat([head, msg]).toString("base64"));
  }
  const send = (d: unknown, s = 200) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(d)); };
  if (path === "/api/tenants") return send({ result: [{ id: TENANT, name: "Demo College", createdAt: "2026-01-01" }] });
  if (path.startsWith("/api/tenants/")) return send({ tenant: { id: TENANT, name: "Demo College" } });
  if (path === "/api/applications") return send({ result: [{ id: APP }] });
  if (path === "/api/gateways") return send({ result: [{ ...gateway, lastSeenAt: now() }] });
  if (path.startsWith("/api/gateways/")) return send({ gateway, lastSeenAt: now() });
  if (path === "/api/devices") return send({ result: boards });
  if (path.startsWith("/api/device-profiles/")) return send({ deviceProfile: { name: "Demo board", uplinkInterval: 20 } });
  const d = boards.find(b => path === `/api/devices/${b.devEui}`);
  return d ? send({ device: d }) : send({ error: "not found" }, 404);
}).listen(9090, "127.0.0.1", () => console.log("fake ChirpStack on 9090"));
