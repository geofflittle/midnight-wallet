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

import { DustLocalState, Event as LedgerEvent, type DustSecretKey } from '@midnight-ntwrk/ledger-v8';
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

/**
 * Shape of a self-custody (zero-trust) fast-sync snapshot. The server
 * does not learn the user's secret key.
 *
 * Server side: `GET /v1/fast-sync?kind=full-snapshot&owner=<pk>` returns
 * a shared `no_collapse` `DustLocalState` (built server-side via
 * `replayEventsNoCollapse`), plus owner-filtered `events`
 * (genesis..snapshot_block) and `tailEvents` ((snapshot_block, head]).
 *
 * Client applies `state.replayPerWalletOnly(sk, events).replayEvents(sk,
 * tail)` to specialize the shared state into a per-user view entirely
 * locally. The server never sees `sk`.
 */
export type FastSyncGlobalSnapshot = {
  /** tagged_serialize bytes of the shared no_collapse DustLocalState. */
  readonly globalDustLocalState: Uint8Array;
  /** tagged_serialize bytes of owner-filtered Events through snapshot_block. */
  readonly events: readonly Uint8Array[];
  /** tagged_serialize bytes of owner-filtered Events past snapshot_block. */
  readonly tailEvents: readonly Uint8Array[];
  /** Highest event_id applied after tail replay. Resume cursor. */
  readonly appliedIndex: bigint;
  /** Protocol version under which the snapshot was built. */
  readonly protocolVersion: bigint;
};

/**
 * Rehydrate a CoreWallet from a self-custody fast-sync snapshot.
 *
 * Pure function. The secret key is used only on the client — never
 * transmitted. Applies the genesis-range events via
 * `replayPerWalletOnly` (fast-path: pre-built merkle evidence is
 * already in the shared tree) then tail events via `replayEvents`.
 */
export const loadCoreWalletFromGlobalSnapshot = (
  secretKey: DustSecretKey,
  snapshot: FastSyncGlobalSnapshot,
  networkId: NetworkId,
): CoreWallet => {
  const globalState = DustLocalState.deserialize(snapshot.globalDustLocalState);
  const preTailEvents = snapshot.events.map((b) => LedgerEvent.deserialize(b));
  const tailEvents = snapshot.tailEvents.map((b) => LedgerEvent.deserialize(b));
  const specialized = globalState.replayPerWalletOnly(secretKey, preTailEvents);
  const finalState = specialized.replayEvents(secretKey, tailEvents);
  const publicKey = PublicKey.fromSecretKey(secretKey);
  return CoreWallet.restore(
    finalState,
    publicKey,
    /* pendingTokens */ [],
    {
      appliedIndex: snapshot.appliedIndex,
      highestRelevantWalletIndex: snapshot.appliedIndex,
      highestIndex: snapshot.appliedIndex,
      highestRelevantIndex: snapshot.appliedIndex,
    },
    snapshot.protocolVersion,
    networkId,
  );
};
