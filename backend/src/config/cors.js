// Vite dev server and Vite preview
const LOCAL_ORIGINS = ["http://localhost:5173", "http://localhost:5174", "http://localhost:4173"];

// CORS_ORIGINS is a comma-separated list that replaces the local defaults.
// Only exact http(s) origins are kept, so "*", "null" and paths are ignored.
export function parseOrigins(value) {
  if (value === undefined || value.trim() === "") return LOCAL_ORIGINS;

  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => /^https?:\/\/[^/*\s]+$/.test(item));
}

// Credentials stay disabled: the frontend sends a Bearer token, not cookies.
export const corsOptions = {
  origin: parseOrigins(process.env.CORS_ORIGINS),
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
  allowedHeaders: ["Authorization", "Content-Type"]
};
