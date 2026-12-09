// Vercel function for every /api request (see vercel.json). The same Express app runs locally
// with `npm start`; on Vercel it switches to Postgres, Blob storage and Supabase broadcast.
import app from "../server.mjs";

// Never true at run time: it only shows Vercel's file tracing that the Postgres worker
// thread (server/pg-worker.mjs) needs the pg package.
if (process.env.INCHAT_TRACE_DEPENDENCIES === "never") await import("pg");

export default app;
