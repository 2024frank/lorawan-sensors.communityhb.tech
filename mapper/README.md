# Signal Mapper

Carry a LoRaWAN sensor and a phone, and see on a map how well your gateway hears the sensor at every spot.

- The phone's browser gives the location. The sensor needs no GPS and never talks to the phone.
- The gateway's signal strength comes from the datastore's `receptions` table. The backend matches the two by time (`backend/src/survey-match.ts`).
- Gaps in the sensor's message counter become "Not heard" dots. Their position and time are estimates.
- Positions queue on the phone (IndexedDB) while it is offline.
- The heat map averages nearby dots and never reaches further than 45 m from one.

It measures the way up only: whether the gateway hears the sensor. Location works only while the page is open on screen, and only over HTTPS or on localhost.

```
cp .env.example .env.local   # set NEXT_PUBLIC_API_BASE
npm install && npm run dev   # http://localhost:3200
```

For made-up data, see `../backend/dev/README.md`. The backend's `CORS_ORIGINS` must include this site's address.
