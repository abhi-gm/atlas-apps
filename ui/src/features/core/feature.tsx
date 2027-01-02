import { lazy } from "react";
import type { Feature } from "../../hud/types";

export default { id: "core", Scene: lazy(() => import("./Scene")) } satisfies Feature;
