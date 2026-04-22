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

// End-to-end smoke for `DustWallet.startWithFastSyncSelfCustody` (Option B:
// zero-trust). Fetches `kind=full-snapshot` — the server never sees the
// user's secret key. Client specializes the shared no_collapse state via
// `replayPerWalletOnly(sk, events).replayEvents(sk, tail)`.
//
// Requires a patched `@midnight-ntwrk/ledger-v8` that exposes
// `replayPerWalletOnly` + `replayEventsNoCollapse`. Use the portal
// override in root package.json `resolutions`.
//
// Skipped unless FAST_SYNC_API_URL, DUST_SK_HEX, OWNER_HEX are present.

import { DustSecretKey } from '@midnight-ntwrk/ledger-v8';
import { describe, expect, it } from 'vitest';
import { DustWallet } from '../src/DustWallet.js';
import type { FastSyncGlobalSnapshot } from '../src/v1/FastSync.js';
import type { DefaultV1Configuration } from '../src/v1/V1Builder.js';
import type { DefaultSyncConfiguration } from '../src/v1/Sync.js';
import {
  InMemoryTransactionHistoryStorage,
  type NetworkId as AbstractionsNetworkId,
} from '@midnight-ntwrk/wallet-sdk-abstractions';
import { WalletEntrySchema, mergeWalletEntries } from '@midnight-ntwrk/wallet-sdk-facade';

const {
  FAST_SYNC_API_URL,
  DUST_SK_HEX,
  OWNER_HEX,
  INDEXER_HTTP_URL = 'https://indexer.preview.midnight.network/api/v3/graphql',
  INDEXER_WS_URL = 'wss://indexer.preview.midnight.network/api/v3/graphql/ws',
  NETWORK_ID = 'preview',
} = process.env;

const envReady = !!(FAST_SYNC_API_URL && DUST_SK_HEX && OWNER_HEX);
const d = envReady ? describe : describe.skip;

const hexToBytes = (hex: string): Uint8Array =>
  Uint8Array.from(Buffer.from(hex.startsWith('0x') ? hex.slice(2) : hex, 'hex'));

const b64ToBytes = (b64: string): Uint8Array => Uint8Array.from(Buffer.from(b64, 'base64'));

type ApiEvent = {
  event_id: number;
  block_height: number;
  event_index: number;
  variant: string;
  bytes_hex: string;
};

type ApiResponse = {
  snapshot_block: number;
  chain_head: number;
  snapshot_hash_hex: string;
  snapshot_bytes_b64: string;
  applied_index: number;
  protocol_version: number;
  events: ApiEvent[];
  tail_events: ApiEvent[];
};

d('FastSync self-custody integration — DustWallet vs oracle', () => {
  it('startWithFastSyncSelfCustody reaches synced state and returns non-zero balance', async () => {
    const url = `${FAST_SYNC_API_URL!.replace(/\/$/, '')}/v1/fast-sync?kind=full-snapshot&owner=${OWNER_HEX!}`;
    const resp = await fetch(url);
    expect(resp.status).toBe(200);
    const body = (await resp.json()) as ApiResponse;

    // Self-custody flow requires event bytes for local replay.
    expect(Array.isArray(body.events)).toBe(true);
    expect(Array.isArray(body.tail_events)).toBe(true);

    const tailMaxId = body.tail_events.reduce((m, e) => Math.max(m, e.event_id), 0);
    const appliedIndex = BigInt(Math.max(body.applied_index, tailMaxId));

    const snapshot: FastSyncGlobalSnapshot = {
      globalDustLocalState: b64ToBytes(body.snapshot_bytes_b64),
      events: body.events.map((e) => hexToBytes(e.bytes_hex)),
      tailEvents: body.tail_events.map((e) => hexToBytes(e.bytes_hex)),
      appliedIndex,
      protocolVersion: BigInt(body.protocol_version),
    };

    const secretKey = DustSecretKey.fromSeed(hexToBytes(DUST_SK_HEX!));

    const config: DefaultV1Configuration & DefaultSyncConfiguration = {
      networkId: NETWORK_ID as AbstractionsNetworkId.NetworkId,
      costParameters: { feeBlocksMargin: 5 },
      indexerClientConnection: {
        indexerHttpUrl: INDEXER_HTTP_URL,
        indexerWsUrl: INDEXER_WS_URL,
      },
      txHistoryStorage: new InMemoryTransactionHistoryStorage(WalletEntrySchema, mergeWalletEntries),
    };

    const t0 = Date.now();
    const wallet = DustWallet(config).startWithFastSyncSelfCustody(secretKey, snapshot);
    const tCtor = Date.now() - t0;
    await wallet.start(secretKey);
    try {
      const synced = await wallet.waitForSyncedState(5n);
      const balance = synced.balance(new Date());
      const available = synced.availableCoins;

      expect(balance).toBeGreaterThan(0n);
      expect(available.length).toBeGreaterThan(0);

      // eslint-disable-next-line no-console
      console.log(
        `self-custody sync: ctor=${tCtor}ms applied=${snapshot.appliedIndex} head=${body.chain_head} ` +
          `balance=${balance} utxos=${available.length} ` +
          `snap=${body.snapshot_bytes_b64.length}B events=${body.events.length} tail=${body.tail_events.length}`,
      );
    } finally {
      await wallet.stop();
    }
  }, 120_000);
});
