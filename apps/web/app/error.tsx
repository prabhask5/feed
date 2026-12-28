"use client";

import { lazy } from "react";

/** The app itself has broken. What says so is fetched: it is hardly ever seen (spec 23). */
export default lazy(() => import("@/components/edition/app-broke"));
