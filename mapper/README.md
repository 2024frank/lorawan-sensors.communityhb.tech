# Signal Mapper

Carry a LoRaWAN sensor and a phone, and see on a map how well your gateway hears the sensor at every spot.

- The phone's browser gives the location. The sensor needs no GPS and never talks to the phone.
- The gateway's signal strength comes from the datastore's `receptions` table. The backend matches the two by time (`backend/src/survey-match.ts`).
- Gaps in the sensor's message counter become "Not heard" dots. Their position and time are estimates.
- Positions queue on the phone (IndexedDB) while it is offline.
- The map between the dots is an estimate (`lib/estimate.ts`): a Gaussian process, the same family as kriging, worked out in the browser. Messages that were not heard count as "below what the gateway can read" instead of being left out. Nothing is drawn further than 60 m from a dot.
- The home map combines every walk that matches the filters, so repeating a loop improves it. It needs a single gateway.
- The site hides each spot in turn to test the estimate, and says so when it is no better than a flat average.
- If the phone's position jumps impossibly fast in the first two minutes, everything before the jump is ignored.

It measures the way up only: whether the gateway hears the sensor. Location works only while the page is open on screen, and only over HTTPS or on localhost.

```
cp .env.example .env.local   # set NEXT_PUBLIC_API_BASE
npm install && npm run dev   # http://localhost:3200
```

For made-up data, see `../backend/dev/README.md`. The backend's `CORS_ORIGINS` must include this site's address.
