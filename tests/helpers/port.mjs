// A port for a server that has to be told one. node --test runs the test files side by side, so a port worked out from the
// process id can be taken already, and a test then talks to another test's server.
import { createServer } from "node:net";

/** Asks the system for a free port and hands it back for the server to take. */
export const freePort = () => new Promise((resolve, reject) => {
  const probe = createServer();
  probe.once("error", reject);
  probe.listen(0, "127.0.0.1", () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});
