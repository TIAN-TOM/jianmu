import { DAILY_FEATURES, RELEASE_FEATURES } from "../src/shared/features.ts";
import { defineFeatureGlobals } from "../scripts/lib/feature-globals.mjs";

export const release = process.argv.includes("--release");
defineFeatureGlobals(release ? RELEASE_FEATURES : DAILY_FEATURES, { skipDefined: true });
