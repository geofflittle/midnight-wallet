// This file is part of MIDNIGHT-WALLET-SDK.
// Copyright (C) Midnight Foundation
// SPDX-License-Identifier: Apache-2.0
// Licensed under the Apache License, Version 2.0 (the "License");
// You may not use this file except in compliance with the License.
// You may obtain a copy of the License at
// http://www.apache.org/licenses/LICENSE-2.0
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

// Fast-sync integration (Option D: delegated snapshot).
//
// Additive module. Does not alter any existing init path. Produces a pre-loaded
// CoreWallet from a delegated snapshot bytes + resume cursor, which the normal
// sync loop will extend with live events starting at `appliedIndex + 1`.
//
// Server side: `GET /v1/fast-sync?kind=delegated-snapshot&owner=<pk>` returns
// a `DustLocalState` built by the indexer via `replay_events(user_sk, …)`, so
// the returned state is already owner-specific and up to `snapshot_block`.
// The wallet's subscription picks up `tail_events` past that block on its own
// via `state.progress.appliedIndex`.

import { DustLocalState, type DustSecretKey } from '@midnight-ntwrk/ledger-v8';
import { CoreWallet, PublicKey } from './CoreWallet.js';
import type { NetworkId } from './types/ledger.js';

/**
 * Shape of a delegated fast-sync snapshot. Bytes are produced by
 * `DustLocalState.serialize()` (tagged_serialize) on the indexer side.
 */
export type FastSyncSnapshot = {
  /** tagged_serialize bytes of a DustLocalState specific to `secretKey`. */
  readonly dustLocalState: Uint8Array;
  /** Highest event id already applied into `dustLocalState`. Resume cursor. */
  readonly appliedIndex: bigint;
  /** Protocol version under which the snapshot was built. */
  readonly protocolVersion: bigint;
};

/**
 * Rehydrate a CoreWallet from a delegated fast-sync snapshot.
 *
 * Pure function. Does not touch any shared state. Caller is responsible for
 * passing the bytes into the matching secret key (server enforces owner
 * matching, but a mis-keyed snapshot would simply yield an empty wallet —
 * fail-safe, not fail-loud).
 */
export const loadCoreWalletFromSnapshot = (
  secretKey: DustSecretKey,
  snapshot: FastSyncSnapshot,
  networkId: NetworkId,
): CoreWallet => {
  const dustLocalState = DustLocalState.deserialize(snapshot.dustLocalState);
  const publicKey = PublicKey.fromSecretKey(secretKey);
  return CoreWallet.restore(
    dustLocalState,
    publicKey,
    /* pendingTokens */ [],
    {
      appliedIndex: snapshot.appliedIndex,
      // Seed the other cursors with `appliedIndex` so `isCompleteWithin(0n)`
      // doesn't immediately fire with stale zero values. Sync loop will
      // overwrite as it observes the live head.
      highestRelevantWalletIndex: snapshot.appliedIndex,
      highestIndex: snapshot.appliedIndex,
      highestRelevantIndex: snapshot.appliedIndex,
    },
    snapshot.protocolVersion,
    networkId,
  );
};
