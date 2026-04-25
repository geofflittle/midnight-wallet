// This file is part of MIDNIGHT-WALLET-SDK.
// Copyright (C) Midnight Foundation
// SPDX-License-Identifier: Apache-2.0
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
// http://www.apache.org/licenses/LICENSE-2.0
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

// GraphQL client adapter for fast-sync delegated snapshot rehydration.
//
// Two layers, intentionally split:
//
//   * `toFastSyncSnapshot` — pure projection from the GraphQL response shape
//     to the [`FastSyncSnapshot`] consumed by `loadCoreWalletFromSnapshot`.
//     No IO, no Effect; trivially unit-testable. This is the contract the
//     wallet relies on; if the indexer schema changes, this is the single
//     place that needs updating.
//
//   * `fetchDelegatedFastSyncSnapshot` — Effect-wrapped fetch that yields
//     the typed `DelegatedDustLocalStateSnapshot` query against the indexer
//     `QueryClient`, returning `null` when no snapshot exists yet for the
//     owner (register-from-empty case). All IO and error mapping live here
//     so `FastSync.ts` stays a pure-transformer module.
//
// The pure projection is exported separately so callers that already have
// the GraphQL response (e.g. tests, alternate transports) can convert
// without spinning up an Effect runtime.

import { Effect, Scope } from 'effect';
import { DelegatedDustLocalStateSnapshot } from '@midnight-ntwrk/wallet-sdk-indexer-client';
import { QueryClient } from '@midnight-ntwrk/wallet-sdk-indexer-client/effect';
import { OtherWalletError, WalletError } from './WalletError.js';
import type { FastSyncSnapshot } from './FastSync.js';

/**
 * Inner shape of a non-null `delegatedDustLocalStateSnapshot` GraphQL response. Mirrors the generated
 * `DelegatedDustLocalStateSnapshotQuery` payload; restated locally so this module does not depend on the generated
 * types' surface (which would couple the dust-wallet build to indexer-client codegen output paths).
 */
export type DelegatedSnapshotResponse = {
  readonly kind: string;
  readonly blockHeight: number;
  readonly appliedLedgerEventId: number;
  readonly protocolVersion: number;
  readonly ledgerVersion: string;
  readonly schemaVersion: number;
  readonly bytes: string;
  readonly byteHash: string;
  readonly createdAt: number;
};

/**
 * Pure projection: GraphQL response → [`FastSyncSnapshot`].
 *
 * Decodes hex-encoded `bytes`. Drops every field the wallet does not need (`kind`, `byteHash`, `createdAt`,
 * `blockHeight`, `ledgerVersion`, `schemaVersion`) — they are server-side observability or already verified
 * server-side. If a future field becomes load-bearing for the wallet, add it here, not at the call site.
 */
export const toFastSyncSnapshot = (response: DelegatedSnapshotResponse): FastSyncSnapshot => ({
  dustLocalState: hexToBytes(response.bytes),
  appliedIndex: BigInt(response.appliedLedgerEventId),
  protocolVersion: BigInt(response.protocolVersion),
});

/**
 * Fetch the latest delegated snapshot for `ownerPublicKey` and project to [`FastSyncSnapshot`].
 *
 * Returns `null` when no snapshot has been written yet — the caller must fall back to register-from-empty in that case
 * (this is the normal wallet bootstrap path on a freshly-indexed chain).
 *
 * Errors are wrapped in `OtherWalletError` so the caller does not need to know about indexer-client error types; if a
 * caller needs finer discrimination, the source chain preserves the original.
 */
export const fetchDelegatedFastSyncSnapshot = (
  ownerPublicKey: string,
): Effect.Effect<FastSyncSnapshot | null, WalletError, QueryClient | Scope.Scope> =>
  Effect.gen(function* () {
    const query = yield* DelegatedDustLocalStateSnapshot;
    const result = yield* query({ ownerPublicKey });
    return result.delegatedDustLocalStateSnapshot ? toFastSyncSnapshot(result.delegatedDustLocalStateSnapshot) : null;
  }).pipe(
    Effect.catchAll((err: unknown) =>
      Effect.fail(
        new OtherWalletError({
          message: `Failed to fetch delegated fast-sync snapshot: ${errorMessage(err)}`,
          cause: err,
        }),
      ),
    ),
  );

const hexToBytes = (hex: string): Uint8Array =>
  Uint8Array.from(Buffer.from(hex.startsWith('0x') ? hex.slice(2) : hex, 'hex'));

const errorMessage = (err: unknown): string =>
  err instanceof Error ? err.message : typeof err === 'string' ? err : JSON.stringify(err);
