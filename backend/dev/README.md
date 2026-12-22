# Local demo network

Runs the real backend and datastore against a fake ChirpStack with made-up data.
Nothing here talks to the live server.

```
pip install flask paho-mqtt==1.6.1          # in a virtual environment
export DEMO_PASSWORD=<anything> DEMO_DIR=$(mktemp -d)
npx tsx dev/fake-chirpstack.ts
DB_PATH=$DEMO_DIR/readings.db MQTT_HOST=127.0.0.1 python ../services/datastore/app.py
DATA_PATH=$DEMO_DIR/users.json npx tsx dev/seed.ts
DATA_PATH=$DEMO_DIR/users.json CHIRPSTACK_GRPC=http://127.0.0.1:9090 CHIRPSTACK_REST=http://127.0.0.1:9090 \
  READINGS_URL=http://127.0.0.1:8000/readings CORS_ORIGINS=http://localhost:3200 npm start
python dev/simulate_radio.py $DEMO_DIR/readings.db history   # one finished walk
python dev/simulate_radio.py $DEMO_DIR/readings.db live      # messages while you record
```

Accounts: `admin@demo.test`, `walker@demo.test`, `viewer@demo.test`, all with `DEMO_PASSWORD`.
