// The stand-in's routes for the Duskreader pc-features branch, kept out of server.mjs, which calls these functions
// from a few lines marked "Duskreader pc-features". Made-up data only.
//
// Copyright (C) Contributors to the Duskreader project
//
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

import * as similar from './similar-routes.mjs'; // feature 8
import * as tracking from './tracking-routes.mjs'; // feature 12: before opinion, whose library it shares
import * as opinion from './opinion-routes.mjs'; // feature 9

/**
 * Each feature module may export install(helpers), KEYS (more made-up keys the stand-in accepts),
 * standin(path, res, helpers) for /__standin/ switches and route(req, res, ctx, helpers) for API requests. Each
 * returns true when it answered.
 */
const FEATURES = [similar, tracking, opinion]; // feature 12: tracking

let helpers;

// The mode "rejected" answers every API request with 401, as if the saved key had been deleted on the website. It is
// kept here beside server.mjs's own modes, so server.mjs doesn't change; switching to another mode ends it.
let rejectAll = process.env.STANDIN_MODE === 'rejected';

/** Called once by server.mjs with { SERIES, send, sendApi, sendError, pageParams, pagination }. */
export function installPcFeatures(serverHelpers) {
  helpers = serverHelpers;
  for (const feature of FEATURES) feature.install?.(helpers);
}

/** Whether an API request with this key is accepted: the stand-in's own key or a feature's made-up key. */
export function pcFeatureKeyOk(key, mainKey) {
  if (rejectAll || !key) return false;
  return key === mainKey || FEATURES.some((feature) => Object.hasOwn(feature.KEYS ?? {}, key));
}

/** /__standin/ switches of the features, and /__standin/mode/rejected. Returns true when it answered. */
export function pcFeatureStandinRoute(path, res) {
  const modeMatch = path.match(/^\/__standin\/mode\/(\w+)$/);
  if (modeMatch) {
    rejectAll = modeMatch[1] === 'rejected';
    if (rejectAll) {
      helpers.send(res, 200, { mode: 'rejected' });
      return true;
    }
    return false; // server.mjs switches to its own mode
  }
  return FEATURES.some((feature) => feature.standin?.(path, res, helpers) === true);
}

/**
 * The features' API routes, after server.mjs checked the key, the offline and rate limit modes and counted the request.
 * ctx is { url, path, origin, requestId, limits, invalid, notFound }. Returns true when it answered.
 */
export function pcFeatureApiRoute(req, res, ctx) {
  return FEATURES.some((feature) => feature.route?.(req, res, ctx, helpers) === true);
}
