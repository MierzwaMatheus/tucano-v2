import { auth } from "./auth";
import { mcp } from "./mcp";
import router from "./router";

const http = router;

auth.addHttpRoutes(http);
mcp.registerRoutes(http);

export default http;
