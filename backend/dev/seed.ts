// Local development only. Creates demo accounts in DATA_PATH. Refuses to touch an existing file.
import fs from "node:fs";
import { hashPassword } from "../src/store.js";
const file = process.env.DATA_PATH, password = process.env.DEMO_PASSWORD;
if (!file || !password) throw new Error("Set DATA_PATH and DEMO_PASSWORD");
if (fs.existsSync(file)) throw new Error(`${file} already exists`);
const user = (id: string, role: string) => ({ id, email: `${id}@demo.test`, name: `Demo ${id}`, role, passwordHash: hashPassword(password), mustChangePassword: false, source: "app", createdAt: new Date().toISOString() });
fs.writeFileSync(file, JSON.stringify({ users: [user("admin", "admin"), user("walker", "manager"), user("viewer", "viewer")], tokens: [], integrations: [] }));
